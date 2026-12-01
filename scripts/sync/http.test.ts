import { describe, expect, it, vi } from 'vitest';
import { conditionalGet, createLimiter, fetchWithRetry, HttpError, parseRetryAfter, type FetchLike } from './http.ts';

function sequence(responses: Array<Response | Error>): FetchLike & { calls: Array<{ url: string; init?: RequestInit }> } {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fn = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const next = responses.shift();
    if (!next) throw new Error('no more responses');
    if (next instanceof Error) throw next;
    return next;
  }) as FetchLike & { calls: typeof calls };
  fn.calls = calls;
  return fn;
}

describe('fetchWithRetry', () => {
  it('429 では Retry-After の秒数だけ待ってリトライする', async () => {
    const fetchImpl = sequence([
      new Response('', { status: 429, headers: { 'Retry-After': '7' } }),
      new Response('ok', { status: 200 }),
    ]);
    const sleep = vi.fn(async () => undefined);
    const res = await fetchWithRetry('https://example.test/a', {}, { fetchImpl, sleep });
    expect(res.status).toBe(200);
    expect(sleep).toHaveBeenCalledWith(7000);
  });

  it('5xx では指数バックオフで最大 3 回までリトライする', async () => {
    const fetchImpl = sequence([
      new Response('', { status: 500 }),
      new Response('', { status: 502 }),
      new Response('', { status: 503 }),
      new Response('', { status: 504 }),
    ]);
    const sleep = vi.fn(async () => undefined);
    const res = await fetchWithRetry('https://example.test/a', {}, { fetchImpl, sleep, baseDelayMs: 100 });
    expect(res.status).toBe(504);
    expect(fetchImpl.calls).toHaveLength(4);
    expect(sleep.mock.calls.map((c) => (c as unknown[])[0])).toEqual([100, 200, 400]);
  });

  it('404 などはリトライしない', async () => {
    const fetchImpl = sequence([new Response('', { status: 404 })]);
    const sleep = vi.fn(async () => undefined);
    const res = await fetchWithRetry('https://example.test/a', {}, { fetchImpl, sleep });
    expect(res.status).toBe(404);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('通信エラーもリトライし、使い切ったら例外を投げる', async () => {
    const fetchImpl = sequence([new TypeError('x'), new TypeError('x'), new TypeError('x'), new TypeError('last')]);
    await expect(fetchWithRetry('https://example.test/a', {}, { fetchImpl, sleep: async () => undefined })).rejects.toThrow(
      'last',
    );
    expect(fetchImpl.calls).toHaveLength(4);
  });

  it('個人情報を含まない User-Agent を送る', async () => {
    const fetchImpl = sequence([new Response('ok')]);
    await fetchWithRetry('https://example.test/a', {}, { fetchImpl });
    expect(new Headers(fetchImpl.calls[0]!.init?.headers).get('User-Agent')).toBe('ba-gift-router-sync');
  });
});

describe('parseRetryAfter', () => {
  it('秒数と HTTP 日付の両方を解釈する', () => {
    expect(parseRetryAfter('3')).toBe(3000);
    const now = Date.parse('2026-01-01T00:00:00Z');
    expect(parseRetryAfter('Thu, 01 Jan 2026 00:00:05 GMT', now)).toBe(5000);
    expect(parseRetryAfter('nonsense')).toBeNull();
    expect(parseRetryAfter(null)).toBeNull();
  });
});

describe('conditionalGet', () => {
  it('ETag と Last-Modified を条件ヘッダとして送り、304 を返す', async () => {
    const fetchImpl = sequence([new Response(null, { status: 304 })]);
    const result = await conditionalGet('https://example.test/a', { etag: '"e"', lastModified: 'Mon' }, { fetchImpl });
    expect(result.status).toBe(304);
    const headers = new Headers(fetchImpl.calls[0]!.init?.headers);
    expect(headers.get('If-None-Match')).toBe('"e"');
    expect(headers.get('If-Modified-Since')).toBe('Mon');
  });

  it('200 では本文とヘッダを返し、それ以外は HttpError', async () => {
    const fetchImpl = sequence([
      new Response('body', { status: 200, headers: { ETag: '"x"', 'Content-Type': 'image/webp' } }),
      new Response('', { status: 404 }),
    ]);
    const ok = await conditionalGet('https://example.test/a', undefined, { fetchImpl });
    expect(ok).toMatchObject({ status: 200, etag: '"x"', contentType: 'image/webp' });
    if (ok.status === 200) expect(ok.body.toString()).toBe('body');
    await expect(conditionalGet('https://example.test/b', undefined, { fetchImpl })).rejects.toBeInstanceOf(HttpError);
  });
});

describe('createLimiter', () => {
  it('同時実行数を上限以下に保つ', async () => {
    const limit = createLimiter(4);
    let active = 0;
    let peak = 0;
    const tasks = Array.from({ length: 20 }, (_, i) =>
      limit(async () => {
        active += 1;
        peak = Math.max(peak, active);
        await new Promise((r) => setTimeout(r, 2));
        active -= 1;
        return i;
      }),
    );
    expect(await Promise.all(tasks)).toEqual(Array.from({ length: 20 }, (_, i) => i));
    expect(peak).toBe(4);
  });
});
