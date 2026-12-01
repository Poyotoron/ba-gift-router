// 条件付き GET、リトライとバックオフ、同時実行数の制限

import { USER_AGENT } from './endpoints.ts';

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface HttpOptions {
  fetchImpl?: FetchLike;
  /** 429 / 5xx / 通信エラー時の最大リトライ回数 */
  retries?: number;
  /** 指数バックオフの基準時間（ミリ秒） */
  baseDelayMs?: number;
  /** Retry-After が極端に長いときの上限（ミリ秒） */
  maxDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

export interface Validators {
  etag?: string;
  lastModified?: string;
}

export type ConditionalResult =
  | { status: 304 }
  | {
      status: 200;
      body: Buffer;
      etag?: string;
      lastModified?: string;
      contentType?: string;
    };

export class HttpError extends Error {
  readonly status: number;
  constructor(url: string, status: number) {
    super(`HTTP ${status} for ${url}`);
    this.name = 'HttpError';
    this.status = status;
  }
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function isRetryableStatus(status: number): boolean {
  return status === 429 || (status >= 500 && status <= 599);
}

/** 使わない応答本文を読み捨てて接続を解放する。完了は待たない */
export function discardBody(response: Response): void {
  response.body?.cancel().catch(() => undefined);
}

/** Retry-After ヘッダ（秒数または HTTP 日付）をミリ秒に変換する */
export function parseRetryAfter(value: string | null, now: number = Date.now()): number | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) return Number(trimmed) * 1000;
  const date = Date.parse(trimmed);
  if (Number.isNaN(date)) return null;
  return Math.max(0, date - now);
}

/**
 * 429 と 5xx、通信エラーのときに最大 retries 回までリトライする。
 * Retry-After があればその待ち時間に従い、なければ指数バックオフで待つ。
 */
export async function fetchWithRetry(
  url: string,
  init: RequestInit,
  options: HttpOptions = {},
): Promise<Response> {
  const fetchImpl = options.fetchImpl ?? (globalThis.fetch as FetchLike);
  const retries = options.retries ?? 3;
  const baseDelayMs = options.baseDelayMs ?? 1000;
  const maxDelayMs = options.maxDelayMs ?? 60_000;
  const sleep = options.sleep ?? defaultSleep;

  const headers = new Headers(init.headers);
  headers.set('User-Agent', USER_AGENT);

  let attempt = 0;
  for (;;) {
    let response: Response | undefined;
    let error: unknown;
    try {
      response = await fetchImpl(url, { ...init, headers });
    } catch (e) {
      error = e;
    }
    if (response && !isRetryableStatus(response.status)) return response;
    if (attempt >= retries) {
      if (response) return response;
      throw error;
    }
    const retryAfter = response ? parseRetryAfter(response.headers.get('Retry-After')) : null;
    const delay = Math.min(maxDelayMs, retryAfter ?? baseDelayMs * 2 ** attempt);
    if (response) discardBody(response);
    attempt += 1;
    await sleep(delay);
  }
}

/** If-None-Match / If-Modified-Since を付けた GET。200 と 304 以外は HttpError を投げる */
export async function conditionalGet(
  url: string,
  validators: Validators | undefined,
  options: HttpOptions = {},
): Promise<ConditionalResult> {
  const headers: Record<string, string> = {};
  if (validators?.etag) headers['If-None-Match'] = validators.etag;
  if (validators?.lastModified) headers['If-Modified-Since'] = validators.lastModified;
  const response = await fetchWithRetry(url, { headers }, options);
  if (response.status === 304) {
    discardBody(response);
    return { status: 304 };
  }
  if (response.status !== 200) {
    discardBody(response);
    throw new HttpError(url, response.status);
  }
  const body = Buffer.from(await response.arrayBuffer());
  return {
    status: 200,
    body,
    etag: response.headers.get('ETag') ?? undefined,
    lastModified: response.headers.get('Last-Modified') ?? undefined,
    contentType: response.headers.get('Content-Type') ?? undefined,
  };
}

/** 同時実行数を limit 件に抑えて非同期処理を実行する */
export function createLimiter(limit: number) {
  let active = 0;
  const queue: Array<() => void> = [];
  const next = () => {
    if (active >= limit) return;
    const run = queue.shift();
    if (run) run();
  };
  return function limitRun<T>(task: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      queue.push(() => {
        active += 1;
        task()
          .then(resolve, reject)
          .finally(() => {
            active -= 1;
            next();
          });
      });
      next();
    });
  };
}
