// datasetHash / imagesHash / contentHash / cacheKeyHash の算出

import type { Dataset } from '../../src/data/types.ts';
import type { Manifest } from './manifest.ts';
import { sha256Hex } from './fsutil.ts';

const PREFIX = 'sha256:';

/** キーを再帰的にソートした正規 JSON 文字列 */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortKeys(value));
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      out[key] = sortKeys((value as Record<string, unknown>)[key]);
    }
    return out;
  }
  return value;
}

/** generatedAt などのタイムスタンプを除いた正規 JSON の SHA-256 */
export function computeDatasetHash(dataset: Omit<Dataset, 'generatedAt'> | Dataset): string {
  const { generatedAt: _ignored, ...rest } = dataset as Dataset;
  return PREFIX + sha256Hex(canonicalJson(rest));
}

export interface ImageDigest {
  path: string;
  sha256: string;
}

/** "<相対パス>\t<SHA-256>" を行単位でソートして連結した文字列の SHA-256 */
export function computeImagesHash(images: ImageDigest[]): string {
  const lines = images.map((img) => `${img.path}\t${img.sha256}`).sort();
  return PREFIX + sha256Hex(lines.join('\n'));
}

/** データセット、画像、画像取得失敗数をまとめた指紋 */
export function computeContentHash(input: {
  datasetHash: string;
  imagesHash: string;
  imagesFailed: number;
}): string {
  return PREFIX + sha256Hex(`${input.datasetHash}\n${input.imagesHash}\n${input.imagesFailed}`);
}

/** キャッシュの中身を表すキー。取得日時や ETag のような変動値は含めない */
export function computeCacheKeyHash(manifest: Manifest): string {
  const lines = Object.entries(manifest.entries)
    .filter(([, entry]) => entry.status === 'ok' && entry.sha256)
    .map(([path, entry]) => `${path}\t${entry.sha256}`)
    .sort();
  return PREFIX + sha256Hex(lines.join('\n'));
}

/** dataset.json?v=... に使う短縮値 */
export function shortHash(hash: string, length = 12): string {
  return hash.replace(PREFIX, '').slice(0, length);
}
