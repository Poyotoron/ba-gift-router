// 生の SchaleDB JSON をアプリ用データセットに変換する純粋関数

import { isKanaKey, toKanaKey } from '../../src/data/kana.ts';
import type { Dataset, Gift, Rarity, Student } from '../../src/data/types.ts';
import { FALLBACK_COMMON_FAVOR_TAGS, SCHALEDB_ORIGIN, itemIconPath, studentIconPath } from './endpoints.ts';

export interface RawSources {
  students: unknown;
  items: unknown;
  config: unknown;
}

export interface NormalizeResult {
  /** generatedAt を除いたデータセット（指紋の計算はこちらで行う） */
  dataset: Omit<Dataset, 'generatedAt'>;
  warnings: string[];
}

type RawRecord = Record<string, unknown>;

function isRecord(value: unknown): value is RawRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** ID をキーにしたオブジェクト形式と、旧来の配列形式の両方を受け付ける */
export function toRecordList(raw: unknown): RawRecord[] {
  if (Array.isArray(raw)) return raw.filter(isRecord);
  if (isRecord(raw)) return Object.values(raw).filter(isRecord);
  throw new Error('SchaleDB のデータがオブジェクトでも配列でもありません');
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function own(raw: RawRecord, key: string): unknown {
  return Object.hasOwn(raw, key) ? raw[key] : undefined;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

/** Regions の要素として読めるか（Name を持つオブジェクト、または空でない文字列） */
function isRegion(value: unknown): boolean {
  return isRecord(value) ? isNonEmptyString(own(value, 'Name')) : isNonEmptyString(value);
}

/**
 * 取得した JSON がエンドポイントごとに期待する形かを確かめる。
 * 生徒とアイテムは実際に正規化し、生徒または贈り物が 1 件以上得られるときだけ正しいとみなす。
 * 形が違う（エラー応答のオブジェクトや null など）ときは理由を返し、正しければ null を返す。
 */
export function validateRawPayload(kind: 'students' | 'items' | 'config', raw: unknown): string | null {
  switch (kind) {
    case 'students': {
      if (!Array.isArray(raw) && !isRecord(raw)) return '生徒データがオブジェクトでも配列でもありません';
      return normalizeStudents(raw).students.length > 0 ? null : '生徒データから生徒を 1 件も読み取れません';
    }
    case 'items': {
      if (!Array.isArray(raw) && !isRecord(raw)) return 'アイテムデータがオブジェクトでも配列でもありません';
      return normalizeGifts(raw).gifts.length > 0 ? null : 'アイテムデータから日本版で実装済みの贈り物を 1 件も読み取れません';
    }
    case 'config': {
      if (!isRecord(raw)) return '設定データがオブジェクトではありません';
      const regions = own(raw, 'Regions');
      if (!Array.isArray(regions) || regions.length === 0 || !regions.every(isRegion)) {
        return '設定データの Regions が、Name を持つ要素の空でない配列ではありません';
      }
      const common = own(raw, 'CommonFavorItemTags');
      if (common !== undefined && !(Array.isArray(common) && common.every(isNonEmptyString))) {
        return '設定データの CommonFavorItemTags が、空でない文字列の配列ではありません';
      }
      return null;
    }
  }
}

/** IsReleased は [日本版, グローバル版, 中国版] の配列。古い形式の真偽値にも対応する */
export function isReleasedInJp(value: unknown): boolean {
  if (Array.isArray(value)) return value[0] === true;
  return value === true;
}

function firstBoolean(value: unknown): boolean {
  if (Array.isArray(value)) return value[0] === true;
  return value === true;
}

function uniqueSorted(values: Iterable<string>): string[] {
  return [...new Set(values)].filter((v) => v.length > 0);
}

export function readCommonFavorTags(config: unknown): { tags: string[]; fromConfig: boolean } {
  if (isRecord(config) && Array.isArray(config.CommonFavorItemTags)) {
    return { tags: stringArray(config.CommonFavorItemTags), fromConfig: true };
  }
  return { tags: [...FALLBACK_COMMON_FAVOR_TAGS], fromConfig: false };
}

function hasReleaseFlag(raw: RawRecord): boolean {
  const released = own(raw, 'IsReleased');
  return Array.isArray(released) || typeof released === 'boolean';
}

/**
 * 名前順のキーを作る。
 * - 表示名が「姓＋名」なら姓の読み＋名の読み（例: 御坂美琴 → みさかみこと）
 * - 表示名が名で始まるなら名の読み（例: ホシノ（水着） → ほしの、シロコ＊テラー → しろこ）
 * - どちらでもなければ表示名そのもの
 * 名の読みが空のときは名をそのまま読みとして使う（多くの生徒は名がカタカナ）
 */
export function studentSortKey(raw: RawRecord): string {
  const base = str(own(raw, 'Name'))
    .replace(/（[^）]*）$/, '')
    .trim();
  const family = str(own(raw, 'FamilyName')).trim();
  const personal = str(own(raw, 'PersonalName')).trim();
  const familyRuby = str(own(raw, 'FamilyNameRuby')).trim();
  const personalRuby = str(own(raw, 'PersonalNameRuby')).trim();
  const personalReading = personalRuby || personal;
  if (family && personal && base === family + personal) return toKanaKey((familyRuby || family) + personalReading);
  if (personal && base.startsWith(personal)) return toKanaKey(personalReading);
  return toKanaKey(base);
}

function normalizeStudent(raw: RawRecord, warnings: string[]): Student | null {
  const id = own(raw, 'Id');
  const name = own(raw, 'Name');
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0 || !isNonEmptyString(name)) return null;
  if (!hasReleaseFlag(raw)) return null;
  if (!Array.isArray(own(raw, 'FavorItemTags')) && !Array.isArray(own(raw, 'FavorItemUniqueTags'))) return null;
  const rawOrder = own(raw, 'DefaultOrder');
  let defaultOrder = Number.MAX_SAFE_INTEGER;
  if (typeof rawOrder === 'number' && Number.isSafeInteger(rawOrder)) {
    defaultOrder = rawOrder;
  } else {
    warnings.push(`生徒の DefaultOrder を読み取れないため、末尾に並べます: Id=${id}`);
  }
  const sortKey = studentSortKey(raw);
  if (!isKanaKey(sortKey)) {
    warnings.push(`名前順のキーにかな以外の文字が含まれます: Id=${id} (${sortKey})`);
  }
  const searchKeys = uniqueSorted([
    name,
    str(raw.FamilyName),
    str(raw.PersonalName),
    str(raw.FamilyNameRuby),
    str(raw.PersonalNameRuby),
    str(raw.PathName),
    ...stringArray(raw.SearchTags),
  ]);
  return {
    id,
    name,
    pathName: str(raw.PathName),
    school: str(raw.School),
    club: str(raw.Club),
    starGrade: typeof raw.StarGrade === 'number' ? raw.StarGrade : 0,
    released: isReleasedInJp(raw.IsReleased),
    favorTags: stringArray(raw.FavorItemTags),
    favorUniqueTags: stringArray(raw.FavorItemUniqueTags),
    searchKeys,
    icon: studentIconPath(id),
    defaultOrder,
    sortKey,
  };
}

/**
 * アイコン名が 1 つの安全なファイル名かを確かめる。
 * パス区切りや ".." を含む値はキャッシュの外へ書き込むおそれがあるため受け付けない。
 */
export function isSafeIconName(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9._-]+$/.test(value) && value !== '.' && !value.includes('..');
}

function normalizeGift(raw: RawRecord): Gift | null {
  const id = own(raw, 'Id');
  const name = own(raw, 'Name');
  const rarity = own(raw, 'Rarity');
  const expValue = own(raw, 'ExpValue');
  const icon = own(raw, 'Icon');
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) return null;
  if (!isNonEmptyString(name) || !isSafeIconName(icon)) return null;
  if (rarity !== 'SR' && rarity !== 'SSR') return null;
  if (typeof expValue !== 'number' || !Number.isFinite(expValue) || expValue <= 0) return null;
  return {
    id,
    name,
    desc: str(raw.Desc),
    rarity: rarity as Rarity,
    quality: typeof raw.Quality === 'number' ? raw.Quality : 0,
    expValue,
    tags: uniqueSorted(stringArray(raw.Tags)),
    icon: itemIconPath(icon),
    craftable: firstBoolean(raw.Craftable),
  };
}

/** 生徒データを正規化する（別スタイルは除き、ID 順に並べる） */
export function normalizeStudents(raw: unknown): { students: Student[]; warnings: string[] } {
  const students: Student[] = [];
  const warnings: string[] = [];
  for (const record of toRecordList(raw)) {
    // StyleId が 1 以上のものは同じ生徒の別スタイル（武器形態違いなど）なので除く
    const styleId = own(record, 'StyleId');
    if (typeof styleId === 'number' && styleId > 0) continue;
    const student = normalizeStudent(record, warnings);
    if (student) students.push(student);
    else warnings.push(`生徒データを読み取れませんでした: Id=${String(own(record, 'Id'))}`);
  }
  students.sort((a, b) => a.id - b.id);
  return { students, warnings };
}

/** アイテムデータから、日本版で実装済みの贈り物（Favor）だけを正規化する */
export function normalizeGifts(raw: unknown): { gifts: Gift[]; warnings: string[] } {
  const gifts: Gift[] = [];
  const warnings: string[] = [];
  for (const record of toRecordList(raw)) {
    if (own(record, 'Category') !== 'Favor') continue;
    if (!hasReleaseFlag(record)) {
      warnings.push(`贈り物データに IsReleased がありません: Id=${String(own(record, 'Id'))}`);
      continue;
    }
    // 日本版で未実装の贈り物はデータセットに含めない
    if (!isReleasedInJp(own(record, 'IsReleased'))) continue;
    const gift = normalizeGift(record);
    if (gift) gifts.push(gift);
    else warnings.push(`贈り物データを読み取れませんでした: Id=${String(own(record, 'Id'))}`);
  }
  gifts.sort((a, b) => a.id - b.id);
  return { gifts, warnings };
}

export function normalizeDataset(sources: RawSources): NormalizeResult {
  const warnings: string[] = [];
  const common = readCommonFavorTags(sources.config);
  if (!common.fromConfig) {
    warnings.push('config に CommonFavorItemTags がないため、既定の共通タグを使います');
  }
  const { students, warnings: studentWarnings } = normalizeStudents(sources.students);
  const { gifts, warnings: giftWarnings } = normalizeGifts(sources.items);
  warnings.push(...studentWarnings, ...giftWarnings);

  return {
    dataset: {
      schemaVersion: 1,
      source: { name: 'SchaleDB', url: SCHALEDB_ORIGIN, region: 'jp' },
      commonFavorTags: uniqueSorted(common.tags),
      students,
      gifts,
    },
    warnings,
  };
}

/** データセットが参照する画像（全生徒と全贈り物のアイコン）の相対パス一覧 */
export function requiredImagePaths(dataset: Pick<Dataset, 'students' | 'gifts'>): string[] {
  const paths = new Set<string>();
  for (const s of dataset.students) paths.add(s.icon);
  for (const g of dataset.gifts) paths.add(g.icon);
  return [...paths].sort();
}
