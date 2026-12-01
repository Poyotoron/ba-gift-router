// 好感度と反応段階の計算（SchaleDB の表示ロジックと同じ規則）
//
// 計算規則
//   生徒のタグ集合 = FavorItemTags ∪ FavorItemUniqueTags ∪ 共通タグ（config の CommonFavorItemTags）
//   一致数 = 贈り物のタグのうち、生徒のタグ集合に含まれるものの数（重みはすべて同じ）
//   反応段階 = min(一致数, 3)
//   好感度 = ExpValue × (反応段階 + 1)
// 通常の SSR 贈り物には共通タグ（BC）が付いているため、どの生徒でも反応段階は 1 以上になる。

import type { Gift, Student } from '../data/types.ts';

export const MAX_FAVOR_LEVEL = 3;

export type FavorLevel = 0 | 1 | 2 | 3;

export const LEVEL_LABELS: Record<FavorLevel, string> = {
  0: '普通',
  1: '効果中',
  2: '効果大',
  3: '効果特大',
};

export interface FavorResult {
  /** 獲得できる好感度（絆ポイント） */
  favor: number;
  /** 反応段階（0: 普通 〜 3: 効果特大） */
  level: FavorLevel;
}

type TagSource = Pick<Student, 'favorTags' | 'favorUniqueTags'>;

export function studentTagSet(student: TagSource, commonTags: readonly string[]): Set<string> {
  return new Set([...student.favorTags, ...student.favorUniqueTags, ...commonTags]);
}

function clampLevel(matches: number): FavorLevel {
  return Math.min(matches, MAX_FAVOR_LEVEL) as FavorLevel;
}

function countMatches(gift: Pick<Gift, 'tags'>, tags: ReadonlySet<string>): number {
  let count = 0;
  for (const tag of new Set(gift.tags)) if (tags.has(tag)) count += 1;
  return count;
}

/** あらかじめ作ったタグ集合で計算する（多数の組み合わせを計算するとき用） */
export function favorFromTagSet(gift: Pick<Gift, 'tags' | 'expValue'>, tags: ReadonlySet<string>): FavorResult {
  const level = clampLevel(countMatches(gift, tags));
  return { favor: gift.expValue * (level + 1), level };
}

export function computeFavor(
  student: TagSource,
  gift: Pick<Gift, 'tags' | 'expValue'>,
  commonTags: readonly string[],
): FavorResult {
  return favorFromTagSet(gift, studentTagSet(student, commonTags));
}

/** 共通タグだけで決まる、その贈り物の最低の反応段階（どの生徒に渡しても得られる段階） */
export function baselineLevel(gift: Pick<Gift, 'tags'>, commonTags: readonly string[]): FavorLevel {
  return clampLevel(countMatches(gift, new Set(commonTags)));
}

/** 好感度から反応段階を求める（level = favor / ExpValue - 1） */
export function levelFromFavor(favor: number, expValue: number): FavorLevel {
  return clampLevel(Math.max(0, Math.round(favor / expValue) - 1));
}
