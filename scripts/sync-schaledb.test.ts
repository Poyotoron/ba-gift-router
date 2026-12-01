import { describe, expect, it } from 'vitest';
import { parseArgs } from './sync-schaledb.ts';

describe('parseArgs', () => {
  it('各フラグを読み取る', () => {
    expect(
      parseArgs(['--offline', '--revalidate-images', '--prune', '--baseline-url', 'https://x/v.json', '--report=r.json', '--github-output'], {}),
    ).toEqual({
      offline: true,
      revalidateImages: true,
      prune: true,
      baselineUrl: 'https://x/v.json',
      reportPath: 'r.json',
      githubOutput: true,
    });
  });

  it('--baseline-url がなければ環境変数 BASELINE_URL を使う', () => {
    expect(parseArgs([], { BASELINE_URL: 'https://env/v.json' }).baselineUrl).toBe('https://env/v.json');
    expect(parseArgs(['--baseline-url', 'https://arg'], { BASELINE_URL: 'https://env' }).baselineUrl).toBe('https://arg');
  });

  it('不明なオプションと値の欠落はエラーにする', () => {
    expect(() => parseArgs(['--unknown'], {})).toThrow();
    expect(() => parseArgs(['--report'], {})).toThrow();
  });
});
