// テイラーメイド仕分けの判定（純粋関数）

import type { Gift, Student } from '../data/types.ts';
import { favorFromTagSet, studentTagSet, type FavorLevel } from './favor.ts';

/** キープするしきい値（mid: 効果中以上、large: 効果大以上、xl: 効果特大のみ） */
export type KeepThreshold = 'mid' | 'large' | 'xl';
/** SSR の扱い（keepAll: 一覧表示のみ、classify: SR と同じしきい値で仕分け） */
export type SsrPolicy = 'keepAll' | 'classify';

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
}

export interface OshiFavor {
  studentId: number;
  rank: number;
  favor: number;
  level: FavorLevel;
  /** 基準値（ExpValue）との差 */
  bonus: number;
}

/** 推し全員の好感度を計算し、好感度の降順（同率ならランクの昇順）で返す */
export function evaluateOshi(gift: Gift, oshi: readonly RankedOshi[], commonTags: readonly string[]): OshiFavor[] {
  return oshi
    .map(({ student, rank }) => {
      const { favor, level } = favorFromTagSet(gift, studentTagSet(student, commonTags));
      return { studentId: student.id, rank, favor, level, bonus: favor - gift.expValue };
    })
    .sort(compareFavorFirst);
}

export function compareFavorFirst(a: OshiFavor, b: OshiFavor): number {
  return b.favor - a.favor || a.rank - b.rank;
}

export type TailorVerdict = 'keep' | 'tailorOk' | 'listed';

export interface TailorItem {
  gift: Gift;
  verdict: TailorVerdict;
  /** 推しの中で最大の好感度を得られる推し（推しがいなければ null） */
  best: OshiFavor | null;
  /** しきい値以上の推しの人数 */
  qualifiedCount: number;
  /** 全推しの好感度（好感度の降順） */
  all: OshiFavor[];
}

export interface TailorSettings {
  keepThreshold: KeepThreshold;
  ssrPolicy: SsrPolicy;
}

export interface TailorResult {
  sr: TailorItem[];
  ssr: TailorItem[];
  summary: { keep: number; tailorOk: number; listed: number };
  noOshi: boolean;
}

function judge(gift: Gift, oshi: readonly RankedOshi[], commonTags: readonly string[], minLevel: FavorLevel, listOnly: boolean): TailorItem {
  const all = evaluateOshi(gift, oshi, commonTags);
  const best = all[0] ?? null;
  const qualifiedCount = all.filter((o) => o.level >= minLevel).length;
  let verdict: TailorVerdict;
  if (listOnly) verdict = 'listed';
  else verdict = best !== null && best.level >= minLevel ? 'keep' : 'tailorOk';
  return { gift, verdict, best, qualifiedCount, all };
}

/**
 * 各贈り物を「キープ」か「テイラーメイド OK」に仕分ける。
 * 推しの中で最大の反応段階がしきい値以上ならキープ、未満ならテイラーメイド OK。
 * SSR は ssrPolicy が keepAll なら一覧表示のみ（listed）とする。
 */
export function classifyGifts(
  gifts: readonly Gift[],
  oshi: readonly RankedOshi[],
  commonTags: readonly string[],
  settings: TailorSettings,
): TailorResult {
  const minLevel = THRESHOLD_LEVEL[settings.keepThreshold];
  const sr: TailorItem[] = [];
  const ssr: TailorItem[] = [];
  for (const gift of gifts) {
    if (gift.rarity === 'SR') sr.push(judge(gift, oshi, commonTags, minLevel, false));
    else ssr.push(judge(gift, oshi, commonTags, minLevel, settings.ssrPolicy === 'keepAll'));
  }
  const summary = { keep: 0, tailorOk: 0, listed: 0 };
  for (const item of [...sr, ...ssr]) summary[item.verdict] += 1;
  return { sr, ssr, summary, noOshi: oshi.length === 0 };
}
