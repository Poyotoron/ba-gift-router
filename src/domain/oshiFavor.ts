// 推しごとの好感度の計算と、しきい値の定義（配布とテイラーメイド仕分けで共通）

import type { Gift, Student } from '../data/types.ts';
import { favorFromTagSet, studentTagSet, type FavorLevel } from './favor.ts';
import type { Tier } from './priority.ts';

/** キープ（配布）するしきい値（mid: 効果中以上、large: 効果大以上、xl: 効果特大のみ） */
export type KeepThreshold = 'mid' | 'large' | 'xl';

export const THRESHOLD_LEVEL: Record<KeepThreshold, FavorLevel> = {
  mid: 1,
  large: 2,
  xl: 3,
};

export const THRESHOLD_LABELS: Record<KeepThreshold, string> = {
  mid: '効果中以上',
  large: '効果大以上',
  xl: '効果特大のみ',
};

/** ランク順に並んだ推し（データセットに存在する生徒だけ） */
export interface RankedOshi {
  student: Student;
  rank: number;
  tier: Tier;
}

export interface OshiFavor {
  studentId: number;
  rank: number;
  tier: Tier;
  favor: number;
  level: FavorLevel;
  /** 基準値（ExpValue）との差 */
  bonus: number;
}

/** 推し全員の好感度を計算し、好感度の降順（同率ならランクの昇順）で返す */
export function evaluateOshi(gift: Gift, oshi: readonly RankedOshi[], commonTags: readonly string[]): OshiFavor[] {
  return oshi
    .map(({ student, rank, tier }) => {
      const { favor, level } = favorFromTagSet(gift, studentTagSet(student, commonTags));
      return { studentId: student.id, rank, tier, favor, level, bonus: favor - gift.expValue };
    })
    .sort(compareFavorFirst);
}

export function compareFavorFirst(a: OshiFavor, b: OshiFavor): number {
  return b.favor - a.favor || a.rank - b.rank;
}

export function comparePriorityFirst(a: OshiFavor, b: OshiFavor): number {
  return a.rank - b.rank;
}
