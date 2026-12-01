import { describe, expect, it } from 'vitest';
import { fixtureDataset } from '../domain/testFixtures.ts';
import { DatasetLoadError, loadDataset, validateDataset } from './loadDataset.ts';

function fakeFetch(routes: Record<string, () => Response>): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const url = String(input);
    const key = Object.keys(routes).find((k) => url.includes(k));
    if (!key) return new Response('not found', { status: 404 });
    return routes[key]!();
  }) as typeof fetch;
}

const version = { contentHash: 'sha256:abcdef0123456789', datasetHash: 'sha256:x', imagesFailed: 0 };

describe('validateDataset', () => {
  it('正しいデータセットを受け付ける', () => {
    expect(validateDataset(fixtureDataset)).toBeNull();
  });

  it.each([
    ['null', null],
    ['students が配列でない', { ...fixtureDataset, students: {} }],
    ['生徒の要素が不正', { ...fixtureDataset, students: [{ id: '1', name: 'x' }] }],
    ['贈り物の rarity が不正', { ...fixtureDataset, gifts: [{ ...fixtureDataset.gifts[0], rarity: 'UR' }] }],
    ['tags が文字列の配列でない', { ...fixtureDataset, gifts: [{ ...fixtureDataset.gifts[0], tags: [1] }] }],
    ['commonFavorTags が不正', { ...fixtureDataset, commonFavorTags: 'BC' }],
    ['generatedAt が不正', { ...fixtureDataset, generatedAt: 0 }],
    ['students が空', { ...fixtureDataset, students: [] }],
    ['gifts が空', { ...fixtureDataset, gifts: [] }],
  ])('%s なら理由を返す', (_label, value) => {
    expect(validateDataset(value)).not.toBeNull();
  });
});

describe('loadDataset', () => {
  it('contentHash の先頭をクエリに付けて読み込む', async () => {
    const requested: string[] = [];
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const url = String(input);
      requested.push(url);
      if (url.includes('version.json')) return new Response(JSON.stringify(version));
      return new Response(JSON.stringify(fixtureDataset));
    }) as typeof fetch;
    const result = await loadDataset(fetchImpl);
    expect(result.contentHash).toBe(version.contentHash);
    expect(requested[1]).toContain('dataset.json?v=abcdef012345');
  });

  it('形が不正なデータセットは DatasetLoadError を投げ、エラー表示に回す', async () => {
    const fetchImpl = fakeFetch({
      'version.json': () => new Response(JSON.stringify(version)),
      'dataset.json': () => new Response(JSON.stringify({ ...fixtureDataset, gifts: [{ id: 1 }] })),
    });
    await expect(loadDataset(fetchImpl)).rejects.toBeInstanceOf(DatasetLoadError);
  });

  it('version.json の contentHash が不正なら、クエリなしで読み込む', async () => {
    const requested: string[] = [];
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const url = String(input);
      requested.push(url);
      if (url.includes('version.json')) return new Response(JSON.stringify({ contentHash: 123 }));
      return new Response(JSON.stringify(fixtureDataset));
    }) as typeof fetch;
    const result = await loadDataset(fetchImpl);
    expect(result.contentHash).toBeNull();
    expect(requested[1]!.endsWith('dataset.json')).toBe(true);
  });

  it.each([
    ['students', { ...fixtureDataset, students: [] }],
    ['gifts', { ...fixtureDataset, gifts: [] }],
  ])('%s が空のデータセットは DatasetLoadError を投げる', async (_label, value) => {
    const fetchImpl = fakeFetch({
      'version.json': () => new Response(JSON.stringify(version)),
      'dataset.json': () => new Response(JSON.stringify(value)),
    });
    await expect(loadDataset(fetchImpl)).rejects.toMatchObject({ name: 'DatasetLoadError', missing: false });
  });

  it('dataset.json がなければ missing として扱う', async () => {
    const fetchImpl = fakeFetch({});
    await expect(loadDataset(fetchImpl)).rejects.toMatchObject({ missing: true });
  });
});
