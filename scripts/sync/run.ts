// 差分同期の本体。CLI から呼ばれ、テストでは fetch を差し替えて使う

import { readFile, readdir, rm } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import type { VersionInfo } from '../../src/data/types.ts';
import { DATA_FILES, type DataFileKey, toSchaleUrl } from './endpoints.ts';
import { computeCacheKeyHash, type ImageDigest } from './fingerprint.ts';
import { fileExists, fileSha256, resolveInside, sha256Hex, writeFileAtomic } from './fsutil.ts';
import { conditionalGet, createLimiter, type HttpOptions } from './http.ts';
import { readManifest, writeManifest, type Manifest } from './manifest.ts';
import { normalizeDataset, requiredImagePaths, validateRawPayload } from './normalize.ts';
import { buildImagesIndex, publish } from './publish.ts';
import {
  decideChange,
  fetchBaseline,
  fetchImagesIndex,
  imagesIndexUrl,
  isDegradationCandidate,
  type ImageHashes,
  type SyncCounts,
  type SyncReport,
} from './report.ts';

export interface Logger {
  info(message: string): void;
  warn(message: string): void;
}

export interface SyncOptions {
  /** プロジェクトのルート。.cache/schaledb と public/schaledb はこの下に作る */
  root: string;
  offline?: boolean;
  revalidateImages?: boolean;
  prune?: boolean;
  baselineUrl?: string;
  http?: HttpOptions;
  /** 画像の同時ダウンロード数 */
  concurrency?: number;
  logger?: Logger;
  now?: () => Date;
}

export interface SyncResult {
  report: SyncReport;
  version: VersionInfo;
  warnings: string[];
}

export class FatalSyncError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FatalSyncError';
  }
}

export function cachePaths(root: string) {
  const cacheDir = join(root, '.cache', 'schaledb');
  return {
    cacheDir,
    rawDir: join(cacheDir, 'raw'),
    manifestPath: join(cacheDir, 'manifest.json'),
    outDir: join(root, 'public', 'schaledb'),
  };
}

const consoleLogger: Logger = {
  info: (m) => console.log(m),
  warn: (m) => console.warn(`warning: ${m}`),
};

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function runSync(options: SyncOptions): Promise<SyncResult> {
  const logger = options.logger ?? consoleLogger;
  const now = options.now ?? (() => new Date());
  const { cacheDir, rawDir, manifestPath, outDir } = cachePaths(options.root);
  const offline = options.offline === true;
  const warnings: string[] = [];
  const warn = (message: string) => {
    warnings.push(message);
    logger.warn(message);
  };

  const manifest: Manifest = await readManifest(manifestPath);
  const coldCache = Object.keys(manifest.entries).length === 0;
  let manifestDirty = false;
  const counts: SyncCounts = {
    jsonNotModified: 0,
    jsonUpdated: 0,
    jsonFailed: 0,
    imagesDownloaded: 0,
    imagesSkipped: 0,
    imagesFailed: 0,
  };

  // --- JSON の取得 ---
  const parsed = {} as Record<DataFileKey, unknown>;
  for (const key of Object.keys(DATA_FILES) as DataFileKey[]) {
    const relPath = DATA_FILES[key];
    const cachePath = resolveInside(rawDir, relPath);
    const entry = manifest.entries[relPath];
    const cached = entry?.status === 'ok' && (await fileExists(cachePath));
    let fresh: unknown;
    let hasFresh = false;

    if (!offline) {
      const url = toSchaleUrl(relPath);
      try {
        const validators = cached ? { etag: entry?.etag, lastModified: entry?.lastModified } : undefined;
        const result = await conditionalGet(url, validators, options.http);
        if (result.status === 304 && cached) {
          counts.jsonNotModified += 1;
        } else if (result.status === 304) {
          throw new Error(`キャッシュがないのに 304 が返りました: ${url}`);
        } else {
          // 壊れた JSON や形の違う応答でキャッシュと ETag を上書きしないよう、先に中身を確かめる
          const value: unknown = JSON.parse(result.body.toString('utf8'));
          const problem = validateRawPayload(key, value);
          if (problem) throw new Error(`想定と異なる形の応答です: ${problem}`);
          await writeFileAtomic(cachePath, result.body);
          manifest.entries[relPath] = {
            url,
            ...(result.etag ? { etag: result.etag } : {}),
            ...(result.lastModified ? { lastModified: result.lastModified } : {}),
            sha256: sha256Hex(result.body),
            size: result.body.length,
            fetchedAt: now().toISOString(),
            status: 'ok',
          };
          manifestDirty = true;
          counts.jsonUpdated += 1;
          fresh = value;
          hasFresh = true;
        }
      } catch (error) {
        counts.jsonFailed += 1;
        if (!cached) {
          throw new FatalSyncError(`${relPath} を取得できず、キャッシュもありません: ${describeError(error)}`);
        }
        warn(`${relPath} の取得に失敗したため、キャッシュを使います: ${describeError(error)}`);
      }
    } else if (!cached) {
      throw new FatalSyncError(`オフラインモードですが ${relPath} のキャッシュがありません`);
    } else {
      counts.jsonNotModified += 1;
    }

    if (hasFresh) {
      parsed[key] = fresh;
      continue;
    }
    try {
      parsed[key] = JSON.parse(await readFile(cachePath, 'utf8'));
    } catch (error) {
      throw new FatalSyncError(`${relPath} のキャッシュを読み込めません: ${describeError(error)}`);
    }
    const problem = validateRawPayload(key, parsed[key]);
    if (problem) throw new FatalSyncError(`${relPath} のキャッシュが想定と異なる形です: ${problem}`);
  }

  // --- 正規化 ---
  let normalized;
  try {
    normalized = normalizeDataset({ students: parsed.students, items: parsed.items, config: parsed.config });
  } catch (error) {
    throw new FatalSyncError(`SchaleDB のデータを正規化できません: ${describeError(error)}`);
  }
  normalized.warnings.forEach(warn);
  const dataset = normalized.dataset;
  const required = requiredImagePaths(dataset);

  // --- 画像の取得 ---
  const limit = createLimiter(options.concurrency ?? 4);
  const available: ImageDigest[] = [];
  const failedImages: string[] = [];

  await Promise.all(
    required.map((relPath) =>
      limit(async () => {
        let cachePath: string;
        try {
          cachePath = resolveInside(rawDir, relPath);
        } catch (error) {
          warn(`${relPath} は不正なパスのため取得しません: ${describeError(error)}`);
          counts.imagesFailed += 1;
          failedImages.push(relPath);
          return;
        }
        const entry = manifest.entries[relPath];
        // キャッシュを使う前に、実際のファイルの内容がマニフェストの SHA-256 と一致するか確かめる
        let cached = false;
        if (entry?.status === 'ok' && entry.sha256 !== undefined) {
          const actual = await fileSha256(cachePath);
          cached = actual === entry.sha256;
          if (actual !== null && !cached) warn(`${relPath} のキャッシュが壊れているため使いません`);
        }
        const useCache = () => {
          available.push({ path: relPath, sha256: entry!.sha256! });
        };
        const markFailed = () => {
          counts.imagesFailed += 1;
          failedImages.push(relPath);
        };

        if (cached && (offline || !options.revalidateImages)) {
          counts.imagesSkipped += 1;
          useCache();
          return;
        }
        if (offline) {
          markFailed();
          return;
        }

        const url = toSchaleUrl(relPath);
        try {
          const validators = cached ? { etag: entry?.etag, lastModified: entry?.lastModified } : undefined;
          const result = await conditionalGet(url, validators, options.http);
          if (result.status === 304) {
            if (!cached) throw new Error('キャッシュがないのに 304 が返りました');
            counts.imagesSkipped += 1;
            useCache();
            return;
          }
          // 存在しない画像でも 200 の HTML が返ることがあるため、Content-Type を確かめる
          if (!result.contentType?.toLowerCase().startsWith('image/')) {
            throw new Error(`画像ではない応答です (Content-Type: ${result.contentType ?? 'なし'})`);
          }
          await writeFileAtomic(cachePath, result.body);
          const sha256 = sha256Hex(result.body);
          manifest.entries[relPath] = {
            url,
            ...(result.etag ? { etag: result.etag } : {}),
            ...(result.lastModified ? { lastModified: result.lastModified } : {}),
            sha256,
            size: result.body.length,
            fetchedAt: now().toISOString(),
            status: 'ok',
          };
          manifestDirty = true;
          counts.imagesDownloaded += 1;
          available.push({ path: relPath, sha256 });
        } catch (error) {
          if (cached) {
            // 再検証だけが失敗した場合は、手元のキャッシュをそのまま使う
            warn(`${relPath} の再検証に失敗したため、キャッシュを使います: ${describeError(error)}`);
            counts.imagesSkipped += 1;
            useCache();
            return;
          }
          warn(`${relPath} を取得できませんでした: ${describeError(error)}`);
          markFailed();
          manifest.entries[relPath] = {
            url,
            fetchedAt: now().toISOString(),
            status: 'failed',
            error: describeError(error),
          };
          manifestDirty = true;
        }
      }),
    ),
  );

  // --- 参照されなくなったキャッシュの削除（--prune 指定時のみ） ---
  if (options.prune && !offline) {
    const keep = new Set([...required, ...Object.values(DATA_FILES)]);
    for (const key of Object.keys(manifest.entries)) {
      if (!keep.has(key)) {
        delete manifest.entries[key];
        manifestDirty = true;
      }
    }
    const imagesDir = join(rawDir, 'images');
    const files = await readdir(imagesDir, { recursive: true, withFileTypes: true }).catch(() => []);
    let pruned = 0;
    for (const file of files) {
      if (!file.isFile()) continue;
      const full = join(file.parentPath, file.name);
      const rel = relative(rawDir, full).split(sep).join('/');
      if (!keep.has(rel)) {
        await rm(full, { force: true });
        pruned += 1;
      }
    }
    logger.info(`pruned ${pruned} unreferenced cache files`);
  }

  if (manifestDirty) {
    manifest.updatedAt = now().toISOString();
    await writeManifest(manifestPath, manifest);
  }

  // --- 書き出し ---
  const version = await publish({
    rawDir,
    outDir,
    workDir: cacheDir,
    dataset,
    images: available,
    failedImages,
    generatedAt: now().toISOString(),
  });

  logger.info(
    `data: ${counts.jsonNotModified} not modified, ${counts.jsonUpdated} downloaded, ${counts.jsonFailed} failed`,
  );
  logger.info(
    `images: ${counts.imagesSkipped} not modified, ${counts.imagesDownloaded} downloaded, ${counts.imagesFailed} failed`,
  );
  logger.info(
    `dataset: ${dataset.students.length} students, ${dataset.gifts.length} gifts -> ${relative(options.root, outDir)}`,
  );

  // --- 公開中の version.json との比較 ---
  const baseline = offline
    ? options.baselineUrl
      ? ({ kind: 'unreachable', detail: 'オフラインモード' } as const)
      : ({ kind: 'none' } as const)
    : await fetchBaseline(options.baselineUrl, options.http);
  if (!offline && (baseline.kind === 'unreachable' || baseline.kind === 'invalid')) {
    warn(`公開中の version.json を確認できません: ${baseline.detail}`);
  }
  // 画像の失敗が増えただけに見えるときは、公開中の images-index.json と画像ごとに突き合わせる
  let images: { current: ImageHashes; baseline: ImageHashes | null } | undefined;
  if (!offline && options.baselineUrl && isDegradationCandidate(version, baseline)) {
    const indexUrl = imagesIndexUrl(options.baselineUrl);
    const baselineImages = indexUrl ? await fetchImagesIndex(indexUrl, options.http) : null;
    if (!baselineImages) warn('公開中の images-index.json を確認できないため、変更ありとして扱います');
    images = { current: buildImagesIndex(available).images, baseline: baselineImages };
  }
  const decision = decideChange(version, baseline, images);
  const report: SyncReport = {
    ...decision,
    contentHash: version.contentHash,
    cacheKeyHash: computeCacheKeyHash(manifest),
    coldCache,
    counts,
  };
  logger.info(`changed: ${report.changed} (${report.changeReason}), contentHash: ${report.contentHash}`);
  return { report, version, warnings };
}
