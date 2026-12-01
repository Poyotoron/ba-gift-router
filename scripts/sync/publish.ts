// public/schaledb/ への dataset.json・version.json・画像の書き出し
//
// 書き出しはキャッシュ側の一時ディレクトリで組み立ててから、public/schaledb/ と入れ替える。
// - 組み立ての途中で失敗した場合、public/schaledb/ には手を付けない
// - 入れ替えの移動に失敗した場合は、退避しておいた元のディレクトリを戻す
// - 元に戻す操作も OS のエラーで失敗した場合は、元の内容が退避先に残る（そのパスをエラーメッセージに含める）

import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import type { Dataset, VersionInfo } from '../../src/data/types.ts';
import { computeContentHash, computeDatasetHash, computeImagesHash, type ImageDigest } from './fingerprint.ts';
import { renameWithRetry, resolveInside, sha256Hex } from './fsutil.ts';

export interface PublishInput {
  /** 生データのキャッシュ（.cache/schaledb/raw） */
  rawDir: string;
  /** 書き出し先（public/schaledb） */
  outDir: string;
  /** 組み立て用の一時ディレクトリを置く場所。outDir と同じドライブで、Git の管理外にする（.cache/schaledb） */
  workDir: string;
  dataset: Omit<Dataset, 'generatedAt'>;
  /** 書き出せる画像（キャッシュにあり、内容を確かめたもの） */
  images: ImageDigest[];
  /** 必要なのに用意できなかった画像の相対パス */
  failedImages: string[];
  generatedAt: string;
}

/** 書き出す内容の指紋だけを計算する（ファイルには触れない） */
export function buildVersionInfo(input: Omit<PublishInput, 'rawDir' | 'outDir' | 'workDir'>): VersionInfo {
  const datasetHash = computeDatasetHash(input.dataset);
  const imagesHash = computeImagesHash(input.images);
  const failedImages = [...new Set(input.failedImages)].sort();
  return {
    schemaVersion: 1,
    contentHash: computeContentHash({ datasetHash, imagesHash, imagesFailed: failedImages.length }),
    datasetHash,
    imagesHash,
    imageCount: input.images.length,
    imagesFailed: failedImages.length,
    failedImages,
    generatedAt: input.generatedAt,
  };
}

/** 画像ごとの SHA-256 の一覧（images-index.json）。ブラウザは読み込まず、公開中の内容との比較にだけ使う */
export interface ImagesIndex {
  schemaVersion: 1;
  images: Record<string, string>;
}

export function buildImagesIndex(images: ImageDigest[]): ImagesIndex {
  const sorted: Record<string, string> = {};
  for (const image of [...images].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))) {
    sorted[image.path] = image.sha256;
  }
  return { schemaVersion: 1, images: sorted };
}

/** 差し替え可能なファイル操作（テストで失敗を注入するため） */
export interface PublishDeps {
  rename: (from: string, to: string) => Promise<void>;
}

const defaultDeps: PublishDeps = { rename: (from, to) => renameWithRetry(from, to) };

let stagingCounter = 0;

/**
 * staging を outDir に入れ替える。失敗したら元のディレクトリを戻す。
 * 元に戻すことにも失敗した場合は、元の内容を残した退避先のパスをエラーに含める。
 */
async function swapDirectory(staging: string, outDir: string, old: string, deps: PublishDeps): Promise<void> {
  let movedAside = false;
  try {
    await deps.rename(outDir, old);
    movedAside = true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  try {
    await deps.rename(staging, outDir);
  } catch (error) {
    if (movedAside) {
      try {
        await deps.rename(old, outDir);
      } catch (rollbackError) {
        throw new Error(
          `${outDir} の入れ替えと復元の両方に失敗しました。元の内容は ${old} に残っています` +
            `（入れ替え: ${describe(error)}、復元: ${describe(rollbackError)}）`,
        );
      }
    }
    throw error;
  }
  if (movedAside) await rm(old, { recursive: true, force: true }).catch(() => undefined);
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function publish(input: PublishInput, deps: PublishDeps = defaultDeps): Promise<VersionInfo> {
  const version = buildVersionInfo(input);
  const outDir = resolve(input.outDir);
  stagingCounter += 1;
  const suffix = `${process.pid}-${Date.now()}-${stagingCounter}`;
  const staging = join(input.workDir, `publish-staging-${suffix}`);
  const old = join(input.workDir, `publish-old-${suffix}`);

  try {
    await mkdir(staging, { recursive: true });
    for (const image of input.images) {
      const source = resolveInside(input.rawDir, image.path);
      const target = resolveInside(staging, image.path);
      const bytes = await readFile(source);
      // 指紋と公開するバイト列が必ず一致するよう、コピーする内容をもう一度確かめる
      if (sha256Hex(bytes) !== image.sha256) {
        throw new Error(`キャッシュの画像が変化しています: ${image.path}`);
      }
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, bytes);
    }
    const dataset: Dataset = { ...input.dataset, generatedAt: input.generatedAt };
    await writeFile(join(staging, 'dataset.json'), JSON.stringify(dataset));
    await writeFile(join(staging, 'version.json'), `${JSON.stringify(version, null, 2)}
`);
    await writeFile(join(staging, 'images-index.json'), `${JSON.stringify(buildImagesIndex(input.images), null, 2)}
`);
    await mkdir(dirname(outDir), { recursive: true });
    await swapDirectory(staging, outDir, old, deps);
  } catch (error) {
    await rm(staging, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  }
  return version;
}
