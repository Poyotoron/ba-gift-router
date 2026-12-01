// SchaleDB の URL とキャッシュ上のパスをまとめた定数

export const SCHALEDB_ORIGIN = 'https://schaledb.com';

/** 取得する JSON の相対パス（キャッシュとマニフェストのキーにもそのまま使う） */
export const DATA_FILES = {
  students: 'data/jp/students.min.json',
  items: 'data/jp/items.min.json',
  config: 'data/config.min.json',
} as const;

export type DataFileKey = keyof typeof DATA_FILES;

export const USER_AGENT = 'ba-gift-router-sync';

export function studentIconPath(id: number): string {
  return `images/student/icon/${id}.webp`;
}

export function itemIconPath(icon: string): string {
  return `images/item/icon/${icon}.webp`;
}

export function toSchaleUrl(relativePath: string): string {
  return `${SCHALEDB_ORIGIN}/${relativePath}`;
}

/** 共通タグが config から取れなかったときの予備値（2026-12-02 時点の値） */
export const FALLBACK_COMMON_FAVOR_TAGS = ['BC', 'Bc', 'ew'];
