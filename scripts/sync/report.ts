// 公開中の version.json との比較、レポート、GITHUB_OUTPUT への書き出し

import { appendFile } from 'node:fs/promises';
import type { VersionInfo } from '../../src/data/types.ts';
import { discardBody, fetchWithRetry, type HttpOptions } from './http.ts';

export type ChangeReason =
  | 'content-differs'
  | 'no-baseline'
  | 'baseline-unreachable'
  | 'unchanged'
  | 'images-degraded';

/** 比較に使う version.json の項目。failedImages は古い version.json にはない */
export type ComparableVersion = Pick<VersionInfo, 'contentHash' | 'datasetHash' | 'imagesFailed'> & {
  failedImages?: string[];
};

export type Baseline =
  | { kind: 'ok'; version: ComparableVersion }
  | { kind: 'none' }
  | { kind: 'not-found' }
  | { kind: 'unreachable'; detail: string }
  | { kind: 'invalid'; detail: string };

export interface SyncCounts {
  jsonNotModified: number;
  jsonUpdated: number;
  /** 取得に失敗し、キャッシュで代用した JSON の数 */
  jsonFailed: number;
  imagesDownloaded: number;
  imagesSkipped: number;
  imagesFailed: number;
}

export interface SyncReport {
  changed: boolean;
  changeReason: ChangeReason;
  contentHash: string;
  baselineHash: string | null;
  cacheKeyHash: string;
  coldCache: boolean;
  counts: SyncCounts;
}

function readBaselineVersion(value: unknown): ComparableVersion | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (typeof v.contentHash !== 'string' || typeof v.datasetHash !== 'string' || typeof v.imagesFailed !== 'number') {
    return null;
  }
  const version: ComparableVersion = { contentHash: v.contentHash, datasetHash: v.datasetHash, imagesFailed: v.imagesFailed };
  if (Array.isArray(v.failedImages) && v.failedImages.every((p) => typeof p === 'string')) {
    version.failedImages = v.failedImages as string[];
  }
  return version;
}

/** 公開中の version.json を取得する。キャッシュを避けるためクエリを付ける */
export async function fetchBaseline(url: string | undefined, options: HttpOptions = {}): Promise<Baseline> {
  if (!url) return { kind: 'none' };
  let response: Response;
  try {
    const target = `${url}${url.includes('?') ? '&' : '?'}t=${Date.now()}`;
    response = await fetchWithRetry(target, { headers: { 'Cache-Control': 'no-cache' } }, options);
  } catch (error) {
    return { kind: 'unreachable', detail: error instanceof Error ? error.message : String(error) };
  }
  if (response.status === 404) {
    discardBody(response);
    return { kind: 'not-found' };
  }
  if (!response.ok) {
    discardBody(response);
    return { kind: 'unreachable', detail: `HTTP ${response.status}` };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(await response.text());
  } catch {
    return { kind: 'invalid', detail: 'JSON として読めません' };
  }
  const version = readBaselineVersion(parsed);
  if (!version) return { kind: 'invalid', detail: '必要なフィールドがありません' };
  return { kind: 'ok', version };
}

/** 画像の相対パス → SHA-256 */
export type ImageHashes = Record<string, string>;

/** データセットが同じで、画像の取得失敗の数だけが増えているか（画像ごとの比較が必要な状況か） */
export function isDegradationCandidate(current: ComparableVersion, baseline: Baseline): boolean {
  if (baseline.kind !== 'ok') return false;
  const base = baseline.version;
  return (
    base.contentHash !== current.contentHash &&
    base.datasetHash === current.datasetHash &&
    current.imagesFailed > base.imagesFailed
  );
}

/** 公開中の version.json の URL から、隣にある images-index.json の URL を作る */
export function imagesIndexUrl(baselineUrl: string): string | null {
  const url = baselineUrl.replace(/version\.json(\?.*)?$/, 'images-index.json');
  return url === baselineUrl ? null : url;
}

/** 公開中の images-index.json を取得する。ない・読めない・形が違う場合は null */
export async function fetchImagesIndex(url: string, options: HttpOptions = {}): Promise<ImageHashes | null> {
  let response: Response;
  try {
    response = await fetchWithRetry(`${url}?t=${Date.now()}`, { headers: { 'Cache-Control': 'no-cache' } }, options);
  } catch {
    return null;
  }
  if (!response.ok) {
    discardBody(response);
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(await response.text());
  } catch {
    return null;
  }
  return parseImagesIndex(parsed);
}

/** publish が書き出す SHA-256 の形式（小文字の 16 進数 64 桁） */
const SHA256_HEX = /^[0-9a-f]{64}$/;

/**
 * images-index.json の内容を検証して取り出す。
 * 1 つでも形式の違う値（SHA-256 ではない文字列など）があれば、一覧全体を信用せず null を返す。
 */
export function parseImagesIndex(parsed: unknown): ImageHashes | null {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const record = parsed as Record<string, unknown>;
  const schemaVersion = Object.hasOwn(record, 'schemaVersion') ? record.schemaVersion : undefined;
  const images = Object.hasOwn(record, 'images') ? record.images : undefined;
  if (schemaVersion !== 1 || !images || typeof images !== 'object' || Array.isArray(images)) return null;
  const result: ImageHashes = Object.create(null) as ImageHashes;
  for (const [path, hash] of Object.entries(images as Record<string, unknown>)) {
    if (typeof hash !== 'string' || !SHA256_HEX.test(hash)) return null;
    result[path] = hash;
  }
  return result;
}

/**
 * 画像の取得失敗が増えただけかを、画像ごとの SHA-256 で厳密に判定する。
 * 今回公開する画像がすべて、公開中の images-index.json に同じ SHA-256 で載っているときだけ true。
 * 内容が変わった画像や、以前は失敗していて今回取得できた画像が 1 つでもあれば false。
 * 公開中の一覧がない（一覧を持たない以前の公開内容や取得失敗）ときも false とし、本当の更新を見逃さない。
 */
export function isImagesDegradedOnly(currentImages: ImageHashes, baselineImages: ImageHashes | null): boolean {
  if (!baselineImages) return false;
  return Object.entries(currentImages).every(
    ([path, hash]) => Object.hasOwn(baselineImages, path) && baselineImages[path] === hash,
  );
}

/**
 * デプロイが必要かを、ローカルキャッシュではなく公開中の version.json と比べて決める。
 * データセットが同じで画像の取得失敗だけが増えた場合は、一時的な失敗でサイトを劣化させないよう changed=false とする。
 */
export function decideChange(
  current: ComparableVersion,
  baseline: Baseline,
  images?: { current: ImageHashes; baseline: ImageHashes | null },
): { changed: boolean; changeReason: ChangeReason; baselineHash: string | null } {
  switch (baseline.kind) {
    case 'none':
    case 'not-found':
      return { changed: true, changeReason: 'no-baseline', baselineHash: null };
    case 'unreachable':
    case 'invalid':
      return { changed: true, changeReason: 'baseline-unreachable', baselineHash: null };
    case 'ok': {
      const base = baseline.version;
      if (base.contentHash === current.contentHash) {
        return { changed: false, changeReason: 'unchanged', baselineHash: base.contentHash };
      }
      if (isDegradationCandidate(current, baseline) && images && isImagesDegradedOnly(images.current, images.baseline)) {
        return { changed: false, changeReason: 'images-degraded', baselineHash: base.contentHash };
      }
      return { changed: true, changeReason: 'content-differs', baselineHash: base.contentHash };
    }
  }
}

/** GITHUB_OUTPUT が設定されているときだけ key=value を追記する */
export async function writeGithubOutput(
  report: SyncReport,
  env: NodeJS.ProcessEnv = process.env,
): Promise<boolean> {
  const target = env.GITHUB_OUTPUT;
  if (!target) return false;
  const lines = [
    `changed=${report.changed}`,
    `content_hash=${report.contentHash}`,
    `cache_key_hash=${report.cacheKeyHash}`,
    `cold_cache=${report.coldCache}`,
    `change_reason=${report.changeReason}`,
  ];
  await appendFile(target, `${lines.join('\n')}\n`);
  return true;
}
