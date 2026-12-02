// dataset.json の読み込み。version.json の contentHash をクエリに付けてキャッシュを無効化する

import { schaleAssetUrl } from '../assetUrl.ts';
import { toKanaKey } from './kana.ts';
import type { Dataset, Gift, Student } from './types.ts';

export class DatasetLoadError extends Error {
  readonly missing: boolean;
  constructor(message: string, missing: boolean) {
    super(message);
    this.name = 'DatasetLoadError';
    this.missing = missing;
  }
}

type Obj = Record<string, unknown>;

function isObject(value: unknown): value is Obj {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((v) => typeof v === 'string');
}

function isId(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function isStudent(value: unknown): value is Student {
  if (!isObject(value)) return false;
  return (
    isId(value.id) &&
    typeof value.name === 'string' &&
    typeof value.pathName === 'string' &&
    typeof value.school === 'string' &&
    typeof value.club === 'string' &&
    typeof value.starGrade === 'number' &&
    typeof value.released === 'boolean' &&
    isStringArray(value.favorTags) &&
    isStringArray(value.favorUniqueTags) &&
    isStringArray(value.searchKeys) &&
    typeof value.icon === 'string' &&
    // 古いデータセットにはないため省略を許すが、あるなら型を確かめる
    (value.defaultOrder === undefined || (typeof value.defaultOrder === 'number' && Number.isFinite(value.defaultOrder))) &&
    (value.sortKey === undefined || typeof value.sortKey === 'string')
  );
}

/** 古いデータセットで欠けている並べ替え用のフィールドを補う */
export function fillStudentDefaults(dataset: Dataset): Dataset {
  if (dataset.students.every((s) => s.defaultOrder !== undefined && s.sortKey !== undefined)) return dataset;
  return {
    ...dataset,
    students: dataset.students.map((s) => ({
      ...s,
      defaultOrder: s.defaultOrder ?? s.id,
      sortKey: s.sortKey ?? toKanaKey(s.name),
    })),
  };
}

function isGift(value: unknown): value is Gift {
  if (!isObject(value)) return false;
  return (
    isId(value.id) &&
    typeof value.name === 'string' &&
    typeof value.desc === 'string' &&
    (value.rarity === 'SR' || value.rarity === 'SSR') &&
    typeof value.quality === 'number' &&
    typeof value.expValue === 'number' &&
    value.expValue > 0 &&
    isStringArray(value.tags) &&
    typeof value.icon === 'string' &&
    typeof value.craftable === 'boolean'
  );
}

/** データセットの形を確かめる。問題があれば理由を返し、正しければ null */
export function validateDataset(value: unknown): string | null {
  if (!isObject(value)) return 'データセットがオブジェクトではありません';
  if (value.schemaVersion !== 1) return 'データセットの schemaVersion が想定と異なります';
  if (!isStringArray(value.commonFavorTags)) return 'commonFavorTags が文字列の配列ではありません';
  if (typeof value.generatedAt !== 'string') return 'generatedAt が文字列ではありません';
  if (!Array.isArray(value.students) || !value.students.every(isStudent)) return '生徒データの形が不正です';
  if (!Array.isArray(value.gifts) || !value.gifts.every(isGift)) return '贈り物データの形が不正です';
  // 空のデータセットでは何も表示できないため、読み込み失敗として扱う
  if (value.students.length === 0) return '生徒データが空です';
  if (value.gifts.length === 0) return '贈り物データが空です';
  return null;
}

/** version.json から contentHash だけを取り出す。形が違えば null */
function readContentHash(value: unknown): string | null {
  if (!isObject(value)) return null;
  return typeof value.contentHash === 'string' && /^sha256:[0-9a-f]+$/.test(value.contentHash) ? value.contentHash : null;
}

export async function loadDataset(fetchImpl: typeof fetch = fetch): Promise<{ dataset: Dataset; contentHash: string | null }> {
  let contentHash: string | null = null;
  try {
    const res = await fetchImpl(schaleAssetUrl('version.json'), { cache: 'no-cache' });
    if (res.ok) contentHash = readContentHash(await res.json());
  } catch {
    // version.json が読めなくても dataset.json の読み込みは試みる
  }
  const short = contentHash?.replace('sha256:', '').slice(0, 12);
  const url = schaleAssetUrl(short ? `dataset.json?v=${short}` : 'dataset.json');
  let res: Response;
  try {
    res = await fetchImpl(url);
  } catch (error) {
    throw new DatasetLoadError(`データセットを取得できませんでした: ${String(error)}`, false);
  }
  if (!res.ok) {
    throw new DatasetLoadError(`データセットを取得できませんでした (HTTP ${res.status})`, res.status === 404);
  }
  let json: unknown;
  try {
    json = await res.json();
  } catch {
    // 開発サーバーでは存在しないファイルに index.html が返るため、JSON でなければ未同期とみなす
    throw new DatasetLoadError('データセットが JSON ではありません', true);
  }
  const problem = validateDataset(json);
  if (problem) throw new DatasetLoadError(problem, false);
  return { dataset: fillStudentDefaults(json as Dataset), contentHash };
}
