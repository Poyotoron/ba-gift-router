import { describe, expect, it } from 'vitest';
import { parseManifest } from './manifest.ts';

describe('parseManifest', () => {
  it('壊れた JSON や未知のバージョンは空のマニフェストとして扱う', () => {
    expect(parseManifest('{').entries).toEqual({});
    expect(parseManifest('{"version":2,"entries":{}}').entries).toEqual({});
  });

  it('不正なエントリだけを捨てる', () => {
    const manifest = parseManifest(
      JSON.stringify({
        version: 1,
        updatedAt: '2026-01-01T00:00:00Z',
        entries: {
          good: { url: 'u', sha256: 'abc', size: 3, fetchedAt: 't', status: 'ok', etag: '"e"' },
          failed: { url: 'u', fetchedAt: 't', status: 'failed' },
          noHash: { url: 'u', fetchedAt: 't', status: 'ok' },
          broken: 'x',
        },
      }),
    );
    expect(Object.keys(manifest.entries).sort()).toEqual(['failed', 'good']);
    expect(manifest.entries.good!.etag).toBe('"e"');
  });
});
