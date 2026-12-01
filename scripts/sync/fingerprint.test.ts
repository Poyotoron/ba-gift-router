import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Dataset } from '../../src/data/types.ts';
import {
  canonicalJson,
  computeCacheKeyHash,
  computeContentHash,
  computeDatasetHash,
  computeImagesHash,
} from './fingerprint.ts';
import type { Manifest } from './manifest.ts';
import { buildVersionInfo } from './publish.ts';
import { cachePaths, runSync } from './run.ts';
import { createFakeServer, makeTempRoot, noSleep, seedSchaleDb, silentLogger } from './testHelpers.ts';

const baseDataset: Dataset = {
  schemaVersion: 1,
  source: { name: 'SchaleDB', url: 'https://schaledb.com', region: 'jp' },
  commonFavorTags: ['BC'],
  students: [],
  gifts: [],
  generatedAt: '2026-01-01T00:00:00.000Z',
};

describe('computeDatasetHash', () => {
  it('同じ内容なら常に同じハッシュになる', () => {
    expect(computeDatasetHash(baseDataset)).toBe(computeDatasetHash({ ...baseDataset }));
    expect(computeDatasetHash(baseDataset)).toMatch(/^sha256:[0-9a-f]{64}$/);
  });

  it('generatedAt は無視する', () => {
    expect(computeDatasetHash({ ...baseDataset, generatedAt: '2030-12-31T00:00:00.000Z' })).toBe(
      computeDatasetHash(baseDataset),
    );
  });

  it('キーの順序に左右されない', () => {
    const reordered = JSON.parse(canonicalJson(baseDataset)) as Dataset;
    const reversed = Object.fromEntries(Object.entries(reordered).reverse()) as unknown as Dataset;
    expect(computeDatasetHash(reversed)).toBe(computeDatasetHash(baseDataset));
  });

  it('内容が変われば変わる', () => {
    expect(computeDatasetHash({ ...baseDataset, commonFavorTags: ['Bc'] })).not.toBe(computeDatasetHash(baseDataset));
  });
});

describe('computeImagesHash / computeContentHash', () => {
  it('画像の並び順に左右されない', () => {
    const a = { path: 'images/a.webp', sha256: '1' };
    const b = { path: 'images/b.webp', sha256: '2' };
    expect(computeImagesHash([a, b])).toBe(computeImagesHash([b, a]));
    expect(computeImagesHash([a, { ...b, sha256: '3' }])).not.toBe(computeImagesHash([a, b]));
  });

  it('画像の取得失敗数も指紋に含める', () => {
    const input = { datasetHash: 'sha256:d', imagesHash: 'sha256:i', imagesFailed: 0 };
    expect(computeContentHash(input)).toBe(computeContentHash({ ...input }));
    expect(computeContentHash({ ...input, imagesFailed: 1 })).not.toBe(computeContentHash(input));
  });
});

describe('buildVersionInfo', () => {
  it('failedImages をソートして重複を除き、件数を imagesFailed と contentHash に反映する', () => {
    const input = { dataset: baseDataset, images: [], generatedAt: 'x' };
    const none = buildVersionInfo({ ...input, failedImages: [] });
    const two = buildVersionInfo({ ...input, failedImages: ['images/b.webp', 'images/a.webp', 'images/b.webp'] });
    expect(two.failedImages).toEqual(['images/a.webp', 'images/b.webp']);
    expect(two.imagesFailed).toBe(2);
    expect(two.contentHash).not.toBe(none.contentHash);
    expect(buildVersionInfo({ ...input, failedImages: ['images/a.webp', 'images/b.webp'] }).contentHash).toBe(two.contentHash);
  });
});

describe('computeCacheKeyHash', () => {
  it('fetchedAt や etag の違いは無視し、sha256 の違いだけを反映する', () => {
    const manifest = (fetchedAt: string, etag: string, sha256: string): Manifest => ({
      version: 1,
      updatedAt: fetchedAt,
      entries: {
        'data/jp/students.min.json': { url: 'u', etag, sha256, size: 1, fetchedAt, status: 'ok' },
        'images/x.webp': { url: 'u', fetchedAt, status: 'failed' },
      },
    });
    const a = computeCacheKeyHash(manifest('2026-01-01', '"a"', 'aaa'));
    expect(computeCacheKeyHash(manifest('2027-01-01', '"b"', 'aaa'))).toBe(a);
    expect(computeCacheKeyHash(manifest('2026-01-01', '"a"', 'bbb'))).not.toBe(a);
  });
});

describe('温キャッシュと空キャッシュ', () => {
  const roots: Array<() => Promise<void>> = [];
  afterEach(async () => {
    await Promise.all(roots.splice(0).map((c) => c()));
  });

  it('同じ上流データなら contentHash が一致する', async () => {
    const server = createFakeServer();
    seedSchaleDb(server);
    const http = { fetchImpl: server.fetch, sleep: noSleep };

    const warm = await makeTempRoot();
    roots.push(warm.cleanup);
    await runSync({ root: warm.root, http, logger: silentLogger(), now: () => new Date('2026-01-01T00:00:00Z') });
    const warmSecond = await runSync({
      root: warm.root,
      http,
      logger: silentLogger(),
      now: () => new Date('2026-06-01T00:00:00Z'),
    });

    const cold = await makeTempRoot();
    roots.push(cold.cleanup);
    const coldRun = await runSync({
      root: cold.root,
      http,
      logger: silentLogger(),
      now: () => new Date('2027-01-01T00:00:00Z'),
    });

    expect(warmSecond.report.coldCache).toBe(false);
    expect(coldRun.report.coldCache).toBe(true);
    expect(warmSecond.report.contentHash).toBe(coldRun.report.contentHash);
    expect(warmSecond.report.cacheKeyHash).toBe(coldRun.report.cacheKeyHash);

    const warmVersion = JSON.parse(await readFile(join(cachePaths(warm.root).outDir, 'version.json'), 'utf8'));
    const coldVersion = JSON.parse(await readFile(join(cachePaths(cold.root).outDir, 'version.json'), 'utf8'));
    expect(warmVersion.generatedAt).not.toBe(coldVersion.generatedAt);
    expect(warmVersion.contentHash).toBe(coldVersion.contentHash);
  });
});
