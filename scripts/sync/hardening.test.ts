// 不正な上流データ、壊れたキャッシュ、書き出しの失敗に対する同期スクリプトの防御
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { renameWithRetry, resolveInside, sha256Hex } from './fsutil.ts';
import { isSafeIconName, normalizeDataset, normalizeGifts, normalizeStudents, validateRawPayload } from './normalize.ts';
import { publish } from './publish.ts';
import { cachePaths, runSync, type SyncOptions } from './run.ts';
import {
  createFakeServer,
  fixtureConfig,
  fixtureItems,
  fixtureStudents,
  isImageRequest,
  makeTempRoot,
  noSleep,
  ORIGIN,
  seedSchaleDb,
  silentLogger,
  type FakeServer,
} from './testHelpers.ts';

let root: string;
let cleanup: () => Promise<void>;
let server: FakeServer;

beforeEach(async () => {
  ({ root, cleanup } = await makeTempRoot());
  server = createFakeServer();
  seedSchaleDb(server);
});

afterEach(async () => {
  await cleanup();
});

function options(extra: Partial<SyncOptions> = {}): SyncOptions {
  return { root, logger: silentLogger(), http: { fetchImpl: server.fetch, sleep: noSleep }, ...extra };
}

async function readJson(path: string): Promise<any> {
  return JSON.parse(await readFile(path, 'utf8'));
}

describe('アイコン名とパスの検証', () => {
  it.each(['../evil', 'a/b', 'a\\b', '..', '.', '', 'x..y', '/abs', 'C:evil'])('不正なアイコン名 %j を拒否する', (icon) => {
    expect(isSafeIconName(icon)).toBe(false);
  });

  it('通常のアイコン名は受け付ける', () => {
    expect(isSafeIconName('item_icon_favor_lv2_0')).toBe(true);
    expect(isSafeIconName('icon-1.v2')).toBe(true);
  });

  it('不正なアイコン名の贈り物はデータセットから除き、警告を返す', () => {
    const items = {
      ...fixtureItems,
      '6001': { ...fixtureItems['5000'], Id: 6001, Icon: '../evil' },
      '6002': { ...fixtureItems['5000'], Id: 6002, Icon: 'a/b' },
      '6003': { ...fixtureItems['5000'], Id: 6003, Icon: 'a\\b' },
    };
    const result = normalizeDataset({ students: fixtureStudents, items, config: fixtureConfig });
    expect(result.dataset.gifts.map((g) => g.id)).toEqual([5000, 5100]);
    expect(result.warnings).toHaveLength(3);
  });

  it('resolveInside はディレクトリの外を指すパスを拒否する', () => {
    expect(() => resolveInside(root, '../x')).toThrow();
    expect(() => resolveInside(root, 'images/../../x')).toThrow();
    expect(() => resolveInside(root, '')).toThrow();
    expect(() => resolveInside(root, join(root, '..', 'x'))).toThrow();
    expect(resolveInside(root, 'images/a.webp')).toBe(join(root, 'images', 'a.webp'));
  });

  it('悪意のあるアイコン名があっても、キャッシュの外にファイルを作らない', async () => {
    const items = { ...fixtureItems, '6001': { ...fixtureItems['5000'], Id: 6001, Icon: '../../../evil' } };
    seedSchaleDb(server, { items });
    await runSync(options());
    const outside = await readdir(join(root, '.cache')).catch(() => []);
    expect(outside).toEqual(['schaledb']);
    expect(server.requests.some((r) => r.url.includes('evil'))).toBe(false);
  });
});

describe('上流 JSON の形の検証', () => {
  it('エンドポイントごとの形を確かめる', () => {
    expect(validateRawPayload('students', fixtureStudents)).toBeNull();
    expect(validateRawPayload('students', Object.values(fixtureStudents))).toBeNull();
    expect(validateRawPayload('students', null)).not.toBeNull();
    expect(validateRawPayload('students', {})).not.toBeNull();
    expect(validateRawPayload('students', { error: 'rate limited' })).not.toBeNull();
    expect(validateRawPayload('students', { a: { foo: 1 } })).not.toBeNull();
    expect(validateRawPayload('items', fixtureItems)).toBeNull();
    expect(validateRawPayload('items', [])).not.toBeNull();
    expect(validateRawPayload('config', fixtureConfig)).toBeNull();
    expect(validateRawPayload('config', { message: 'error' })).not.toBeNull();
    expect(validateRawPayload('config', [])).not.toBeNull();
  });

  it('エラー応答のオブジェクトは生徒・アイテム・設定のどれとしても受け付けない', () => {
    const error = { error: { message: 'Service Unavailable' } };
    expect(validateRawPayload('students', error)).not.toBeNull();
    expect(validateRawPayload('items', error)).not.toBeNull();
    expect(validateRawPayload('config', error)).not.toBeNull();
  });

  it('生徒は Id・Name・IsReleased・好みのタグを持つ項目が必要', () => {
    const s = fixtureStudents['10000'];
    expect(validateRawPayload('students', [{ ...s, Name: '' }])).not.toBeNull();
    expect(validateRawPayload('students', [{ ...s, Id: Number.NaN }])).not.toBeNull();
    expect(validateRawPayload('students', [{ ...s, IsReleased: undefined }])).not.toBeNull();
    expect(validateRawPayload('students', [{ ...s, IsReleased: true }])).toBeNull();
    expect(validateRawPayload('students', [{ ...s, FavorItemTags: undefined, FavorItemUniqueTags: undefined }])).not.toBeNull();
  });

  it('アイテムは Favor の贈り物として読める項目が必要', () => {
    const g = fixtureItems['5000'];
    expect(validateRawPayload('items', { '1': fixtureItems['1'] })).not.toBeNull();
    expect(validateRawPayload('items', [{ ...g, Rarity: 'UR' }])).not.toBeNull();
    expect(validateRawPayload('items', [{ ...g, Icon: '../evil' }])).not.toBeNull();
    expect(validateRawPayload('items', [{ ...g, ExpValue: '20' }])).not.toBeNull();
    expect(validateRawPayload('items', [g])).toBeNull();
  });

  it('設定は Name を持つ Regions の空でない配列が必要で、CommonFavorItemTags は省略か空でない文字列の配列', () => {
    const jp = { Name: 'Jp' };
    expect(validateRawPayload('config', { Regions: null })).not.toBeNull();
    expect(validateRawPayload('config', { Regions: [] })).not.toBeNull();
    expect(validateRawPayload('config', { Regions: [null] })).not.toBeNull();
    expect(validateRawPayload('config', { Regions: [{}] })).not.toBeNull();
    expect(validateRawPayload('config', { Regions: [{ Name: '' }] })).not.toBeNull();
    expect(validateRawPayload('config', { CommonFavorItemTags: ['BC'] })).not.toBeNull();
    expect(validateRawPayload('config', { Regions: [jp], CommonFavorItemTags: 'BC' })).not.toBeNull();
    expect(validateRawPayload('config', { Regions: [jp], CommonFavorItemTags: [null] })).not.toBeNull();
    expect(validateRawPayload('config', { Regions: [jp], CommonFavorItemTags: [''] })).not.toBeNull();
    expect(validateRawPayload('config', { Regions: [null], CommonFavorItemTags: [null] })).not.toBeNull();
    expect(validateRawPayload('config', { Regions: [jp] })).toBeNull();
    expect(validateRawPayload('config', { Regions: ['Jp'], CommonFavorItemTags: ['BC'] })).toBeNull();
  });

  it('生徒の Id が小数なら正規化で除き、生徒が残らなければ受け付けない', () => {
    const s = fixtureStudents['10000'];
    expect(normalizeStudents([{ ...s, Id: 10000.5 }]).students).toEqual([]);
    expect(validateRawPayload('students', [{ ...s, Id: 10000.5 }])).not.toBeNull();
    expect(validateRawPayload('students', [{ ...s, Id: 10000.5 }, s])).toBeNull();
  });

  it('IsReleased のない贈り物は正規化で除き、贈り物が残らなければ受け付けない', () => {
    const { IsReleased: _omit, ...withoutReleased } = fixtureItems['5000'];
    const result = normalizeGifts([withoutReleased]);
    expect(result.gifts).toEqual([]);
    expect(result.warnings.some((w) => w.includes('IsReleased'))).toBe(true);
    expect(validateRawPayload('items', [withoutReleased])).not.toBeNull();
    // 日本版で未実装の贈り物しかない場合も受け付けない
    expect(validateRawPayload('items', [fixtureItems['5200']])).not.toBeNull();
    expect(validateRawPayload('items', [withoutReleased, fixtureItems['5000']])).toBeNull();
  });

  it.each([
    ['students', 'data/jp/students.min.json', JSON.stringify([{ ...fixtureStudents['10000'], Id: 1.5 }])],
    ['items', 'data/jp/items.min.json', JSON.stringify([{ ...fixtureItems['5000'], IsReleased: undefined }])],
    ['config', 'data/config.min.json', '{"Regions":[null],"CommonFavorItemTags":[null]}'],
  ])('正規化できない %s の応答ではキャッシュと ETag を書き換えない', async (_kind, path, body) => {
    await runSync(options());
    const paths = cachePaths(root);
    const before = await readFile(join(paths.rawDir, path), 'utf8');
    const entryBefore = (await readJson(paths.manifestPath)).entries[path];
    server.resources.set(ORIGIN + path, { body, etag: '"bad"' });
    const { report } = await runSync(options());
    expect(report.counts.jsonFailed).toBe(1);
    expect(await readFile(join(paths.rawDir, path), 'utf8')).toBe(before);
    expect((await readJson(paths.manifestPath)).entries[path]).toEqual(entryBefore);
  });

  it.each([
    ['items', 'data/jp/items.min.json', '{"error":{"message":"Service Unavailable"}}'],
    ['config', 'data/config.min.json', '{"Regions":null}'],
  ])('%s の形の違う応答ではキャッシュと ETag を書き換えない', async (_kind, path, body) => {
    await runSync(options());
    const paths = cachePaths(root);
    const before = await readFile(join(paths.rawDir, path), 'utf8');
    const entryBefore = (await readJson(paths.manifestPath)).entries[path];
    server.resources.set(ORIGIN + path, { body, etag: '"bad"' });
    const { report } = await runSync(options());
    expect(report.counts.jsonFailed).toBe(1);
    expect(await readFile(join(paths.rawDir, path), 'utf8')).toBe(before);
    expect((await readJson(paths.manifestPath)).entries[path]).toEqual(entryBefore);
  });

  it.each([
    ['null', 'null'],
    ['エラーのオブジェクト', '{"error":"Service Unavailable"}'],
    ['入れ子のエラーのオブジェクト', '{"error":{"message":"Service Unavailable"}}'],
    ['空の配列', '[]'],
  ])('形の違う応答（%s）ではキャッシュと ETag を書き換えず、キャッシュを使う', async (_label, body) => {
    await runSync(options());
    const paths = cachePaths(root);
    const cachedPath = join(paths.rawDir, 'data/jp/students.min.json');
    const before = await readFile(cachedPath, 'utf8');
    const manifestBefore = await readJson(paths.manifestPath);
    server.resources.set(ORIGIN + 'data/jp/students.min.json', { body, etag: '"bad"' });

    const logger = silentLogger();
    const { report } = await runSync(options({ logger }));
    expect(report.counts.jsonFailed).toBe(1);
    expect(await readFile(cachedPath, 'utf8')).toBe(before);
    const manifestAfter = await readJson(paths.manifestPath);
    expect(manifestAfter.entries['data/jp/students.min.json']).toEqual(manifestBefore.entries['data/jp/students.min.json']);
    expect(logger.warnings.some((w) => w.includes('students.min.json'))).toBe(true);
  });

  it('キャッシュがない状態で形の違う応答が来たら致命的エラー', async () => {
    server.resources.set(ORIGIN + 'data/config.min.json', { body: '{"oops":true}', etag: '"x"' });
    await expect(runSync(options())).rejects.toThrow(/config\.min\.json/);
  });
});

describe('キャッシュ済み画像の検証', () => {
  const imagePath = 'images/student/icon/10000.webp';

  it('中身がマニフェストと違えば、オンラインでは取り直す', async () => {
    await runSync(options());
    await writeFile(join(cachePaths(root).rawDir, imagePath), 'tampered');
    server.requests.length = 0;
    const { report, version } = await runSync(options());
    expect(server.requests.filter((r) => isImageRequest(r.url)).map((r) => r.url)).toEqual([ORIGIN + imagePath]);
    expect(report.counts).toMatchObject({ imagesDownloaded: 1, imagesFailed: 0 });
    const published = await readFile(join(cachePaths(root).outDir, imagePath), 'utf8');
    expect(published).toBe(`webp:${imagePath}`);
    expect(version.imagesFailed).toBe(0);
  });

  it('オフラインでは壊れた画像を失敗として扱い、公開する内容と指紋を一致させる', async () => {
    const first = await runSync(options());
    await writeFile(join(cachePaths(root).rawDir, imagePath), 'tampered');
    const { version } = await runSync(options({ offline: true }));
    expect(version.imagesFailed).toBe(1);
    expect(version.failedImages).toEqual([imagePath]);
    expect(version.contentHash).not.toBe(first.version.contentHash);
    await expect(readFile(join(cachePaths(root).outDir, imagePath))).rejects.toThrow();

    // 公開ディレクトリの画像から計算し直した指紋が version.json と一致する
    const out = cachePaths(root).outDir;
    const dataset = await readJson(join(out, 'dataset.json'));
    for (const p of [...dataset.students.map((s: any) => s.icon), ...dataset.gifts.map((g: any) => g.icon)]) {
      if (p === imagePath) continue;
      const bytes = await readFile(join(out, p));
      expect(sha256Hex(bytes)).toBe((await readJson(cachePaths(root).manifestPath)).entries[p].sha256);
    }
  });

  it('画像ファイルが消えていればオフラインでは失敗として数える', async () => {
    await runSync(options());
    await rm(join(cachePaths(root).rawDir, imagePath));
    const { version } = await runSync(options({ offline: true }));
    expect(version.failedImages).toEqual([imagePath]);
  });
});

describe('publish の入れ替え', () => {
  const dataset = normalizeDataset({ students: fixtureStudents, items: fixtureItems, config: fixtureConfig }).dataset;

  async function seedPublished(outDir: string) {
    await mkdir(outDir, { recursive: true });
    await writeFile(join(outDir, 'dataset.json'), 'previous');
    await writeFile(join(outDir, 'version.json'), 'previous-version');
  }

  it('途中で失敗したら、公開ディレクトリは前の内容のまま残り、一時ディレクトリも残らない', async () => {
    const outDir = join(root, 'public', 'schaledb');
    const workDir = join(root, '.cache', 'schaledb');
    const rawDir = join(workDir, 'raw');
    await seedPublished(outDir);
    await mkdir(rawDir, { recursive: true });

    await expect(
      publish({
        rawDir,
        outDir,
        workDir,
        dataset,
        images: [{ path: 'images/student/icon/10000.webp', sha256: 'missing' }],
        failedImages: [],
        generatedAt: '2026-01-01T00:00:00.000Z',
      }),
    ).rejects.toThrow();

    expect(await readFile(join(outDir, 'dataset.json'), 'utf8')).toBe('previous');
    expect(await readdir(workDir)).toEqual(['raw']);
  });

  it('ハッシュが一致しない画像は書き出さない', async () => {
    const outDir = join(root, 'public', 'schaledb');
    const workDir = join(root, '.cache', 'schaledb');
    const rawDir = join(workDir, 'raw');
    await seedPublished(outDir);
    await mkdir(join(rawDir, 'images/student/icon'), { recursive: true });
    await writeFile(join(rawDir, 'images/student/icon/10000.webp'), 'bytes');

    await expect(
      publish({
        rawDir,
        outDir,
        workDir,
        dataset,
        images: [{ path: 'images/student/icon/10000.webp', sha256: sha256Hex('other') }],
        failedImages: [],
        generatedAt: '2026-01-01T00:00:00.000Z',
      }),
    ).rejects.toThrow(/変化/);
    expect(await readFile(join(outDir, 'version.json'), 'utf8')).toBe('previous-version');
  });

  it('成功したら新しい内容に入れ替わり、古いディレクトリと一時ディレクトリを残さない', async () => {
    const outDir = join(root, 'public', 'schaledb');
    const workDir = join(root, '.cache', 'schaledb');
    const rawDir = join(workDir, 'raw');
    await seedPublished(outDir);
    await writeFile(join(outDir, 'stale.txt'), 'stale');
    await mkdir(join(rawDir, 'images/student/icon'), { recursive: true });
    await writeFile(join(rawDir, 'images/student/icon/10000.webp'), 'bytes');

    const version = await publish({
      rawDir,
      outDir,
      workDir,
      dataset,
      images: [{ path: 'images/student/icon/10000.webp', sha256: sha256Hex('bytes') }],
      failedImages: ['images/item/icon/b.webp', 'images/item/icon/a.webp'],
      generatedAt: '2026-01-01T00:00:00.000Z',
    });
    expect(version.failedImages).toEqual(['images/item/icon/a.webp', 'images/item/icon/b.webp']);
    expect(version.imagesFailed).toBe(2);
    expect((await readdir(outDir)).sort()).toEqual(['dataset.json', 'images', 'images-index.json', 'version.json']);
    expect(await readJson(join(outDir, 'images-index.json'))).toEqual({
      schemaVersion: 1,
      images: { 'images/student/icon/10000.webp': sha256Hex('bytes') },
    });
    expect(await readdir(workDir)).toEqual(['raw']);
    expect((await readJson(join(outDir, 'version.json'))).contentHash).toBe(version.contentHash);
  });
});

describe('publish の入れ替えの失敗', () => {
  const dataset = normalizeDataset({ students: fixtureStudents, items: fixtureItems, config: fixtureConfig }).dataset;

  async function prepare() {
    const outDir = join(root, 'public', 'schaledb');
    const workDir = join(root, '.cache', 'schaledb');
    const rawDir = join(workDir, 'raw');
    await mkdir(join(outDir, 'images'), { recursive: true });
    await writeFile(join(outDir, 'dataset.json'), 'previous');
    await writeFile(join(outDir, 'images', 'keep.webp'), 'previous-image');
    await mkdir(rawDir, { recursive: true });
    const input = {
      rawDir,
      outDir,
      workDir,
      dataset,
      images: [],
      failedImages: [],
      generatedAt: '2026-01-01T00:00:00.000Z',
    };
    return { outDir, workDir, input };
  }

  it('新しい内容を入れる rename が失敗したら、元の public/schaledb を戻す', async () => {
    const { outDir, workDir, input } = await prepare();
    const calls: Array<[string, string]> = [];
    const rename = async (from: string, to: string) => {
      calls.push([from, to]);
      if (from.includes('publish-staging-')) throw Object.assign(new Error('EPERM: injected'), { code: 'EPERM' });
      await renameWithRetry(from, to);
    };
    await expect(publish(input, { rename })).rejects.toThrow('injected');
    // 退避 → 入れ替え（失敗）→ 復元 の順に呼ばれている
    expect(calls).toHaveLength(3);
    expect(await readFile(join(outDir, 'dataset.json'), 'utf8')).toBe('previous');
    expect(await readFile(join(outDir, 'images', 'keep.webp'), 'utf8')).toBe('previous-image');
    expect(await readdir(workDir)).toEqual(['raw']);
  });

  it('復元にも失敗したら、元の内容を残した退避先のパスをエラーに含める', async () => {
    const { workDir, input } = await prepare();
    const rename = async (from: string, to: string) => {
      if (from.includes('publish-staging-') || from.includes('publish-old-')) throw new Error('injected');
      await renameWithRetry(from, to);
    };
    const error = await publish(input, { rename }).then(
      () => {
        throw new Error('失敗するはずの publish が成功しました');
      },
      (e: unknown) => e as Error,
    );
    expect(error).toBeInstanceOf(Error);
    const left = (await readdir(workDir)).filter((name) => name.startsWith('publish-old-'));
    expect(left).toHaveLength(1);
    expect(error.message).toContain(join(workDir, left[0]!));
    expect(await readFile(join(workDir, left[0]!, 'dataset.json'), 'utf8')).toBe('previous');
  });
});

describe('images-degraded の判定（同期全体）', () => {
  const baselineUrl = 'https://example.test/ba-gift-router/schaledb/version.json';
  const indexUrl = 'https://example.test/ba-gift-router/schaledb/images-index.json';

  /** 1 回目の同期結果を「公開中の内容」として配信する */
  async function publishBaseline(withIndex: boolean) {
    await runSync(options());
    const out = cachePaths(root).outDir;
    server.resources.set(baselineUrl, { body: await readFile(join(out, 'version.json'), 'utf8') });
    if (withIndex) server.resources.set(indexUrl, { body: await readFile(join(out, 'images-index.json'), 'utf8') });
  }

  async function failImage(path: string) {
    await rm(join(cachePaths(root).rawDir, path));
    server.resources.delete(ORIGIN + path);
  }

  it('残った画像がすべて同じなら changed=false（images-degraded）', async () => {
    await publishBaseline(true);
    await failImage('images/student/icon/10098.webp');
    const { report } = await runSync(options({ baselineUrl }));
    expect(report).toMatchObject({ changed: false, changeReason: 'images-degraded' });
  });

  it('劣化と同時に別の画像が更新されていたら changed=true（content-differs）', async () => {
    await publishBaseline(true);
    await failImage('images/student/icon/10098.webp');
    server.resources.set(ORIGIN + 'images/student/icon/10000.webp', {
      body: new TextEncoder().encode('updated'),
      etag: '"updated"',
      contentType: 'image/webp',
    });
    const { report } = await runSync(options({ baselineUrl, revalidateImages: true }));
    expect(report).toMatchObject({ changed: true, changeReason: 'content-differs' });
  });

  it('公開中に images-index.json がなければ（以前の公開内容で 404）changed=true（content-differs）', async () => {
    await publishBaseline(false);
    await failImage('images/student/icon/10098.webp');
    const logger = silentLogger();
    const { report } = await runSync(options({ baselineUrl, logger }));
    expect(report).toMatchObject({ changed: true, changeReason: 'content-differs' });
    expect(logger.warnings.some((w) => w.includes('images-index.json'))).toBe(true);
  });
});
