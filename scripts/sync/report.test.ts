import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FetchLike } from './http.ts';
import {
  decideChange,
  fetchBaseline,
  fetchImagesIndex,
  imagesIndexUrl,
  parseImagesIndex,
  writeGithubOutput,
  type SyncReport,
} from './report.ts';
import { makeTempRoot } from './testHelpers.ts';

const current = { contentHash: 'sha256:new', datasetHash: 'sha256:data', imagesFailed: 0 };
const noSleep = async () => undefined;
const HEX_A = 'a'.repeat(64);

function respondWith(response: Response | Error): FetchLike {
  return async () => {
    if (response instanceof Error) throw response;
    return response.clone();
  };
}

describe('decideChange', () => {
  it('ベースラインと一致すれば changed=false（unchanged）', () => {
    expect(decideChange(current, { kind: 'ok', version: { ...current } })).toEqual({
      changed: false,
      changeReason: 'unchanged',
      baselineHash: 'sha256:new',
    });
  });

  it('不一致なら changed=true（content-differs）', () => {
    const result = decideChange(current, {
      kind: 'ok',
      version: { contentHash: 'sha256:old', datasetHash: 'sha256:other', imagesFailed: 0 },
    });
    expect(result).toEqual({ changed: true, changeReason: 'content-differs', baselineHash: 'sha256:old' });
  });

  // 公開中: a が失敗、b・c は公開済み。今回: a は失敗のまま、b も失敗
  const degradedBase = {
    kind: 'ok' as const,
    version: { contentHash: 'sha256:old', datasetHash: 'sha256:data', imagesFailed: 1 },
  };
  const baselineImages = { 'images/b.webp': 'hash-b', 'images/c.webp': 'hash-c' };
  const degradedCurrent = { ...current, imagesFailed: 2 };

  it('純粋な劣化（残った画像の SHA-256 がすべて同じ）なら changed=false（images-degraded）', () => {
    const result = decideChange(degradedCurrent, degradedBase, {
      current: { 'images/c.webp': 'hash-c' },
      baseline: baselineImages,
    });
    expect(result).toEqual({ changed: false, changeReason: 'images-degraded', baselineHash: 'sha256:old' });
  });

  it('劣化と同時に別の画像が更新されていたら changed=true（content-differs）', () => {
    const result = decideChange(degradedCurrent, degradedBase, {
      current: { 'images/c.webp': 'hash-c-updated' },
      baseline: baselineImages,
    });
    expect(result).toMatchObject({ changed: true, changeReason: 'content-differs' });
  });

  it('以前失敗していた画像が復旧していたら changed=true（content-differs）', () => {
    const result = decideChange({ ...current, imagesFailed: 3 }, degradedBase, {
      current: { 'images/a.webp': 'hash-a' },
      baseline: baselineImages,
    });
    expect(result).toMatchObject({ changed: true, changeReason: 'content-differs' });
  });

  it('公開中の images-index.json がない（古い公開内容で 404 など）なら changed=true（content-differs）', () => {
    expect(
      decideChange(degradedCurrent, degradedBase, { current: { 'images/c.webp': 'hash-c' }, baseline: null }),
    ).toMatchObject({ changed: true, changeReason: 'content-differs' });
    // 画像ごとの比較ができなかった（情報を渡さない）場合も同じ
    expect(decideChange(degradedCurrent, degradedBase)).toMatchObject({ changed: true, changeReason: 'content-differs' });
  });

  it('画像の失敗が減った（復旧した）ときはデプロイする', () => {
    const result = decideChange(
      { ...current, imagesFailed: 0 },
      { kind: 'ok', version: { contentHash: 'sha256:old', datasetHash: 'sha256:data', imagesFailed: 1 } },
    );
    expect(result.changed).toBe(true);
    expect(result.changeReason).toBe('content-differs');
  });

  it('ベースラインがない・404 なら no-baseline、通信エラー・不正 JSON なら baseline-unreachable', () => {
    expect(decideChange(current, { kind: 'none' })).toMatchObject({ changed: true, changeReason: 'no-baseline' });
    expect(decideChange(current, { kind: 'not-found' })).toMatchObject({ changed: true, changeReason: 'no-baseline' });
    expect(decideChange(current, { kind: 'unreachable', detail: 'x' })).toMatchObject({
      changed: true,
      changeReason: 'baseline-unreachable',
      baselineHash: null,
    });
    expect(decideChange(current, { kind: 'invalid', detail: 'x' })).toMatchObject({
      changed: true,
      changeReason: 'baseline-unreachable',
    });
  });
});

describe('fetchBaseline', () => {
  const url = 'https://example.test/ba-gift-router/schaledb/version.json';

  it('正しい version.json を読み込む', async () => {
    const body = JSON.stringify({ contentHash: 'sha256:a', datasetHash: 'sha256:b', imagesFailed: 0 });
    const baseline = await fetchBaseline(url, { fetchImpl: respondWith(new Response(body)), sleep: noSleep });
    expect(baseline).toEqual({ kind: 'ok', version: { contentHash: 'sha256:a', datasetHash: 'sha256:b', imagesFailed: 0 } });
  });

  it('failedImages があれば読み込み、文字列の配列でなければ無視する', async () => {
    const withList = JSON.stringify({ contentHash: 'a', datasetHash: 'b', imagesFailed: 1, failedImages: ['images/x.webp'] });
    const ok = await fetchBaseline(url, { fetchImpl: respondWith(new Response(withList)), sleep: noSleep });
    expect(ok).toMatchObject({ kind: 'ok', version: { failedImages: ['images/x.webp'] } });
    const broken = JSON.stringify({ contentHash: 'a', datasetHash: 'b', imagesFailed: 1, failedImages: [1] });
    const result = await fetchBaseline(url, { fetchImpl: respondWith(new Response(broken)), sleep: noSleep });
    expect(result.kind === 'ok' && result.version.failedImages).toBe(undefined);
  });

  it('404 は not-found', async () => {
    const fetchImpl = respondWith(new Response('', { status: 404 }));
    expect(await fetchBaseline(url, { fetchImpl, sleep: noSleep })).toEqual({ kind: 'not-found' });
  });

  it('通信エラーは unreachable', async () => {
    const fetchImpl = respondWith(new TypeError('fetch failed'));
    expect((await fetchBaseline(url, { fetchImpl, sleep: noSleep })).kind).toBe('unreachable');
  });

  it('不正な JSON は invalid', async () => {
    expect((await fetchBaseline(url, { fetchImpl: respondWith(new Response('<html>')), sleep: noSleep })).kind).toBe(
      'invalid',
    );
    expect((await fetchBaseline(url, { fetchImpl: respondWith(new Response('{"a":1}')), sleep: noSleep })).kind).toBe(
      'invalid',
    );
  });

  it('URL が未指定なら none', async () => {
    expect(await fetchBaseline(undefined)).toEqual({ kind: 'none' });
  });
});

describe('images-index.json', () => {
  it('version.json の URL から隣の images-index.json の URL を作る', () => {
    expect(imagesIndexUrl('https://example.test/ba-gift-router/schaledb/version.json')).toBe(
      'https://example.test/ba-gift-router/schaledb/images-index.json',
    );
    expect(imagesIndexUrl('https://example.test/x/version.json?a=1')).toBe('https://example.test/x/images-index.json');
    expect(imagesIndexUrl('https://example.test/other.json')).toBeNull();
  });

  it('正しい一覧を読み込み、404・不正な形・通信エラーは null', async () => {
    const url = 'https://example.test/images-index.json';
    const good = JSON.stringify({ schemaVersion: 1, images: { 'images/a.webp': HEX_A } });
    expect(await fetchImagesIndex(url, { fetchImpl: respondWith(new Response(good)), sleep: noSleep })).toEqual({
      'images/a.webp': HEX_A,
    });
    expect(await fetchImagesIndex(url, { fetchImpl: respondWith(new Response('', { status: 404 })), sleep: noSleep })).toBeNull();
    const badHash = JSON.stringify({ schemaVersion: 1, images: { 'images/a.webp': 1 } });
    expect(await fetchImagesIndex(url, { fetchImpl: respondWith(new Response(badHash)), sleep: noSleep })).toBeNull();
    expect(await fetchImagesIndex(url, { fetchImpl: respondWith(new Response('{"images":{}}')), sleep: noSleep })).toBeNull();
    expect(await fetchImagesIndex(url, { fetchImpl: respondWith(new TypeError('x')), sleep: noSleep })).toBeNull();
  });

  it('SHA-256 の形式でない値が 1 つでもあれば一覧全体を拒否し、changed=true（content-differs）になる', async () => {
    const url = 'https://example.test/images-index.json';
    const body = JSON.stringify({
      schemaVersion: 1,
      images: { 'images/c.webp': HEX_A, 'images/d.webp': 'not-a-sha256' },
    });
    const baselineImages = await fetchImagesIndex(url, { fetchImpl: respondWith(new Response(body)), sleep: noSleep });
    expect(baselineImages).toBeNull();
    const result = decideChange(
      { ...current, imagesFailed: 2 },
      { kind: 'ok', version: { contentHash: 'sha256:old', datasetHash: 'sha256:data', imagesFailed: 1 } },
      { current: { 'images/c.webp': HEX_A }, baseline: baselineImages },
    );
    expect(result).toMatchObject({ changed: true, changeReason: 'content-differs' });
  });

  it('parseImagesIndex は大文字や接頭辞付き、桁数違いの値を受け付けない', () => {
    const parse = (hash: string) => parseImagesIndex({ schemaVersion: 1, images: { 'images/a.webp': hash } });
    expect(parse(HEX_A)).not.toBeNull();
    expect(parse(HEX_A.toUpperCase())).toBeNull();
    expect(parse(`sha256:${HEX_A}`)).toBeNull();
    expect(parse(HEX_A.slice(1))).toBeNull();
  });
});

describe('writeGithubOutput', () => {
  let root: string;
  let cleanup: () => Promise<void>;
  beforeEach(async () => {
    ({ root, cleanup } = await makeTempRoot());
  });
  afterEach(async () => {
    await cleanup();
  });

  const report: SyncReport = {
    changed: false,
    changeReason: 'unchanged',
    contentHash: 'sha256:c',
    baselineHash: 'sha256:c',
    cacheKeyHash: 'sha256:k',
    coldCache: true,
    counts: { jsonNotModified: 3, jsonUpdated: 0, jsonFailed: 0, imagesDownloaded: 0, imagesSkipped: 1, imagesFailed: 0 },
  };

  it('GITHUB_OUTPUT があれば key=value を追記する', async () => {
    const output = join(root, 'output.txt');
    expect(await writeGithubOutput(report, { GITHUB_OUTPUT: output })).toBe(true);
    const text = await readFile(output, 'utf8');
    expect(text).toContain('changed=false\n');
    expect(text).toContain('content_hash=sha256:c\n');
    expect(text).toContain('cache_key_hash=sha256:k\n');
    expect(text).toContain('cold_cache=true\n');
  });

  it('GITHUB_OUTPUT がなければ何もしない', async () => {
    expect(await writeGithubOutput(report, {})).toBe(false);
  });
});
