import { readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cachePaths, FatalSyncError, runSync, type SyncOptions } from './run.ts';
import {
  createFakeServer,
  fixtureItems,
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
  return {
    root,
    logger: silentLogger(),
    http: { fetchImpl: server.fetch, sleep: noSleep },
    ...extra,
  };
}

async function readJson(path: string): Promise<any> {
  return JSON.parse(await readFile(path, 'utf8'));
}

describe('runSync', () => {
  it('空キャッシュから JSON と画像を保存し、dataset.json と version.json を書き出す', async () => {
    const { report } = await runSync(options());
    const paths = cachePaths(root);

    expect(report.coldCache).toBe(true);
    expect(report.counts).toMatchObject({ jsonUpdated: 3, imagesDownloaded: 5, imagesFailed: 0 });
    const dataset = await readJson(join(paths.outDir, 'dataset.json'));
    // StyleId が 1 以上の別スタイルは除外、日本版未実装の生徒は released=false で残る
    expect(dataset.students.map((s: any) => s.id)).toEqual([10000, 10098, 20000]);
    expect(dataset.students.find((s: any) => s.id === 20000).released).toBe(false);
    // 日本版未実装の贈り物と Favor 以外のアイテムは除外
    expect(dataset.gifts.map((g: any) => g.id)).toEqual([5000, 5100]);
    const version = await readJson(join(paths.outDir, 'version.json'));
    expect(version.imageCount).toBe(5);
    expect(version.contentHash).toBe(report.contentHash);
    const copied = await readFile(join(paths.outDir, 'images/student/icon/10000.webp'), 'utf8');
    expect(copied).toBe('webp:images/student/icon/10000.webp');
  });

  it('2 回目は JSON を条件付き GET の 304 で再利用し、画像はダウンロードしない', async () => {
    await runSync(options());
    server.requests.length = 0;
    const logger = silentLogger();
    const { report } = await runSync(options({ logger }));

    expect(report.coldCache).toBe(false);
    expect(report.counts).toMatchObject({ jsonNotModified: 3, jsonUpdated: 0, imagesDownloaded: 0, imagesSkipped: 5 });
    expect(server.requests.filter((r) => isImageRequest(r.url))).toHaveLength(0);
    const jsonRequests = server.requests.filter((r) => r.url.includes('/data/'));
    expect(jsonRequests).toHaveLength(3);
    for (const r of jsonRequests) expect(r.headers.get('If-None-Match')).toMatch(/^"/);
    expect(logger.infos).toContain('images: 5 not modified, 0 downloaded, 0 failed');
  });

  it('200 が返ればキャッシュを上書きしてマニフェストを更新する', async () => {
    await runSync(options());
    const paths = cachePaths(root);
    const before = await readJson(paths.manifestPath);
    const updatedItems = { ...fixtureItems, '5000': { ...fixtureItems['5000'], Name: '新しい名前' } };
    server.resources.set(ORIGIN + 'data/jp/items.min.json', { body: JSON.stringify(updatedItems), etag: '"i2"' });

    const { report } = await runSync(options());
    const after = await readJson(paths.manifestPath);
    expect(report.counts).toMatchObject({ jsonUpdated: 1, jsonNotModified: 2 });
    expect(after.entries['data/jp/items.min.json'].etag).toBe('"i2"');
    expect(after.entries['data/jp/items.min.json'].sha256).not.toBe(before.entries['data/jp/items.min.json'].sha256);
    const cached = await readJson(join(paths.rawDir, 'data/jp/items.min.json'));
    expect(cached['5000'].Name).toBe('新しい名前');
    const dataset = await readJson(join(paths.outDir, 'dataset.json'));
    expect(dataset.gifts[0].name).toBe('新しい名前');
  });

  it('キャッシュにない画像と前回失敗した画像だけを取得する', async () => {
    server.failures.set(ORIGIN + 'images/item/icon/item_icon_favor_0.webp', [404]);
    const first = await runSync(options());
    expect(first.report.counts.imagesFailed).toBe(1);
    const manifest = await readJson(cachePaths(root).manifestPath);
    expect(manifest.entries['images/item/icon/item_icon_favor_0.webp'].status).toBe('failed');

    await rm(join(cachePaths(root).rawDir, 'images/student/icon/10000.webp'));
    server.requests.length = 0;
    const second = await runSync(options());
    const imageUrls = server.requests.filter((r) => isImageRequest(r.url)).map((r) => r.url).sort();
    expect(imageUrls).toEqual([
      ORIGIN + 'images/item/icon/item_icon_favor_0.webp',
      ORIGIN + 'images/student/icon/10000.webp',
    ]);
    expect(second.report.counts).toMatchObject({ imagesDownloaded: 2, imagesSkipped: 3, imagesFailed: 0 });
  });

  it('画像ではない応答（HTML のフォールバックなど）は失敗として記録し、ビルドは続ける', async () => {
    server.resources.set(ORIGIN + 'images/student/icon/10098.webp', {
      body: '<!doctype html>',
      contentType: 'text/html; charset=utf-8',
    });
    const logger = silentLogger();
    const { report, version } = await runSync(options({ logger }));
    expect(report.counts.imagesFailed).toBe(1);
    expect(version.imagesFailed).toBe(1);
    expect(version.imageCount).toBe(4);
    expect(logger.warnings.some((w) => w.includes('10098.webp'))).toBe(true);
  });

  it('429 と 5xx はリトライして成功させる', async () => {
    server.failures.set(ORIGIN + 'data/jp/students.min.json', [429, 503]);
    server.failures.set(ORIGIN + 'images/student/icon/10000.webp', [500, 502, 504]);
    const { report } = await runSync(options());
    expect(report.counts).toMatchObject({ jsonUpdated: 3, imagesDownloaded: 5, imagesFailed: 0 });
    const studentRequests = server.requests.filter((r) => r.url.endsWith('students.min.json'));
    expect(studentRequests).toHaveLength(3);
  });

  it('--revalidate-images ではキャッシュ済み画像にも条件付き GET を送る', async () => {
    await runSync(options());
    server.requests.length = 0;
    const { report } = await runSync(options({ revalidateImages: true }));
    const imageRequests = server.requests.filter((r) => isImageRequest(r.url));
    expect(imageRequests).toHaveLength(5);
    for (const r of imageRequests) expect(r.headers.get('If-None-Match')).not.toBeNull();
    expect(report.counts).toMatchObject({ imagesDownloaded: 0, imagesSkipped: 5 });
  });

  it('--prune を付けたときだけ参照されなくなったキャッシュを削除する', async () => {
    await runSync(options());
    const stale = join(cachePaths(root).rawDir, 'images/student/icon/99999.webp');
    await writeFile(stale, 'old');
    await runSync(options());
    expect(await readFile(stale, 'utf8')).toBe('old');
    await runSync(options({ prune: true }));
    await expect(readFile(stale, 'utf8')).rejects.toThrow();
  });

  describe('オフラインとネットワーク障害', () => {
    it('--offline ではキャッシュだけで書き出し、通信しない', async () => {
      await runSync(options());
      server.requests.length = 0;
      const { report } = await runSync(options({ offline: true }));
      expect(server.requests).toHaveLength(0);
      expect(report.counts).toMatchObject({ jsonNotModified: 3, imagesSkipped: 5, imagesFailed: 0 });
    });

    it('--offline でキャッシュがなければ致命的エラーになる', async () => {
      await expect(runSync(options({ offline: true }))).rejects.toBeInstanceOf(FatalSyncError);
      expect(server.requests).toHaveLength(0);
    });

    it('通信できなくてもキャッシュがあれば警告を出して正常終了する', async () => {
      const first = await runSync(options());
      server.offline = true;
      const logger = silentLogger();
      const { report } = await runSync(options({ logger }));
      expect(report.counts.jsonFailed).toBe(3);
      expect(report.contentHash).toBe(first.report.contentHash);
      expect(logger.warnings.length).toBeGreaterThan(0);
    });

    it('通信できずキャッシュもなければ致命的エラーになる', async () => {
      server.offline = true;
      await expect(runSync(options())).rejects.toBeInstanceOf(FatalSyncError);
    });
  });

  it('壊れた JSON が返ってもキャッシュを書き換えず、一時ファイルも残さない', async () => {
    await runSync(options());
    const paths = cachePaths(root);
    const cachedPath = join(paths.rawDir, 'data/jp/items.min.json');
    const before = await readFile(cachedPath, 'utf8');
    const manifestBefore = await readFile(paths.manifestPath, 'utf8');
    server.resources.set(ORIGIN + 'data/jp/items.min.json', { body: '{"5000": {"Id":', etag: '"broken"' });

    const logger = silentLogger();
    await runSync(options({ logger }));
    expect(await readFile(cachedPath, 'utf8')).toBe(before);
    expect(await readFile(paths.manifestPath, 'utf8')).toBe(manifestBefore);
    const files = await readdir(join(paths.rawDir, 'data/jp'));
    expect(files.filter((f) => f.endsWith('.tmp'))).toEqual([]);
    expect(logger.warnings.some((w) => w.includes('items.min.json'))).toBe(true);
  });
});
