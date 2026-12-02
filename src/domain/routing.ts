// 贈り物ごとの配布先の決定（純粋関数）
//
// 配布しきい値はキープしきい値と常に同じ値を使う。これにより
// 「キープされる贈り物 ⇔ 配布先が決まる贈り物」が成り立つ。
// SR と SSR はそれぞれのルール（しきい値・配布方針）で計算する。

import type { Gift } from '../data/types.ts';
import { baselineLevel } from './favor.ts';
import {
  compareFavorFirst,
  comparePriorityFirst,
  evaluateOshi,
  THRESHOLD_LABELS,
  THRESHOLD_LEVEL,
  type KeepThreshold,
  type OshiFavor,
  type RankedOshi,
} from './oshiFavor.ts';
import { TIERS, type Tier } from './priority.ts';

/**
 * favorFirst: 好感度の大きい順
 * priorityFirst: 推しの優先度順
 * tierSplit: 境界のティアまでは好感度の大きい順、それより下のティアは優先度順（上のティアを常に優先）
 */
export type Strategy = 'favorFirst' | 'priorityFirst' | 'tierSplit';

export const STRATEGY_LABELS: Record<Strategy, string> = {
  favorFirst: '好感度重視',
  priorityFirst: '推し重視',
  tierSplit: 'ティア別',
};

/** ティア別で好感度重視にする最も下のティア */
export type TierSplitBoundary = Exclude<Tier, 'low'>;

export const TIER_SPLIT_BOUNDARIES: readonly TierSplitBoundary[] = ['top', 'high', 'mid'];

export const TIER_SPLIT_LABELS: Record<TierSplitBoundary, string> = {
  top: '最優先のみ',
  high: '最優先〜高',
  mid: '最優先〜中',
};

/** 要約で使う短い表記 */
const TIER_SPLIT_SHORT: Record<TierSplitBoundary, string> = {
  top: '最優先のみ',
  high: '高まで',
  mid: '中まで',
};

export interface RarityRule {
  strategy: Strategy;
  tierSplitBoundary: TierSplitBoundary;
  keepThreshold: KeepThreshold;
}

export interface RoutingRules {
  sr: RarityRule;
  ssr: RarityRule;
}

/** 「好感度重視」「ティア別（高まで）」のような方針の表記 */
export function strategyText(rule: Pick<RarityRule, 'strategy' | 'tierSplitBoundary'>): string {
  const label = STRATEGY_LABELS[rule.strategy];
  return rule.strategy === 'tierSplit' ? `${label}（${TIER_SPLIT_SHORT[rule.tierSplitBoundary]}）` : label;
}

/** 「効果大以上・好感度重視」のようなルールの要約 */
export function ruleText(rule: RarityRule): string {
  return `${THRESHOLD_LABELS[rule.keepThreshold]}・${strategyText(rule)}`;
}

export const MAX_RUNNERS_UP = 3;

/**
 * assigned: 配布先が決まった
 * toTailor: SR でしきい値以上の推しがいない（テイラーメイドへ）
 * anyone: SSR で推し全員が最低段階（誰に渡しても同じ）
 * noneQualified: SSR で最低段階を上回る推しはいるが、しきい値には届かない
 * noOshi: SSR で推しが選ばれていない（SR は推しがいなければ toTailor）
 */
export type RouteStatus = 'assigned' | 'toTailor' | 'anyone' | 'noneQualified' | 'noOshi';

export interface RouteResult {
  gift: Gift;
  status: RouteStatus;
  assignee: OshiFavor | null;
  runnersUp: OshiFavor[];
  /** しきい値以上の推し全員（配布方針の順。先頭が assignee） */
  candidates: OshiFavor[];
  /** 推し全員（好感度の降順） */
  all: OshiFavor[];
  /** 配布先がないときに参考として示す、推しの中で最大の好感度の推し */
  reference: OshiFavor | null;
}

/** しきい値以上の候補を配布方針の順に並べる */
export function orderCandidates(qualified: readonly OshiFavor[], rule: Pick<RarityRule, 'strategy' | 'tierSplitBoundary'>): OshiFavor[] {
  switch (rule.strategy) {
    case 'favorFirst':
      return [...qualified].sort(compareFavorFirst);
    case 'priorityFirst':
      return [...qualified].sort(comparePriorityFirst);
    case 'tierSplit': {
      const boundary = TIERS.indexOf(rule.tierSplitBoundary);
      const upper = qualified.filter((o) => TIERS.indexOf(o.tier) <= boundary).sort(compareFavorFirst);
      const lower = qualified.filter((o) => TIERS.indexOf(o.tier) > boundary).sort(comparePriorityFirst);
      return [...upper, ...lower];
    }
  }
}

export function ruleFor(gift: Gift, rules: RoutingRules): RarityRule {
  return gift.rarity === 'SR' ? rules.sr : rules.ssr;
}

export function routeGift(gift: Gift, oshi: readonly RankedOshi[], commonTags: readonly string[], rule: RarityRule): RouteResult {
  if (oshi.length === 0) {
    // 推しがいなければ SR はすべてテイラーメイドへ回せる。SSR は推しの選択を促す
    const status: RouteStatus = gift.rarity === 'SR' ? 'toTailor' : 'noOshi';
    return { gift, status, assignee: null, runnersUp: [], candidates: [], all: [], reference: null };
  }
  const minLevel = THRESHOLD_LEVEL[rule.keepThreshold];
  const all = evaluateOshi(gift, oshi, commonTags);
  const reference = all[0] ?? null;
  const candidates = orderCandidates(
    all.filter((o) => o.level >= minLevel),
    rule,
  );

  if (candidates.length > 0) {
    return {
      gift,
      status: 'assigned',
      assignee: candidates[0]!,
      runnersUp: candidates.slice(1, 1 + MAX_RUNNERS_UP),
      candidates,
      all,
      reference,
    };
  }
  let status: RouteStatus;
  if (gift.rarity === 'SR') {
    status = 'toTailor';
  } else {
    const base = baselineLevel(gift, commonTags);
    status = all.every((o) => o.level <= base) ? 'anyone' : 'noneQualified';
  }
  return { gift, status, assignee: null, runnersUp: [], candidates, all, reference };
}

export function routeGifts(
  gifts: readonly Gift[],
  oshi: readonly RankedOshi[],
  commonTags: readonly string[],
  rules: RoutingRules,
): RouteResult[] {
  return gifts.map((gift) => routeGift(gift, oshi, commonTags, ruleFor(gift, rules)));
}

export interface StudentAssignment {
  studentId: number;
  rank: number;
  gifts: Array<{ gift: Gift; favor: number; level: OshiFavor['level']; bonus: number }>;
}

/** 生徒基準の表示用に、配布先ごとに贈り物をまとめる（推しのランク順） */
export function groupByAssignee(results: readonly RouteResult[]): StudentAssignment[] {
  const map = new Map<number, StudentAssignment>();
  for (const r of results) {
    if (!r.assignee) continue;
    const { studentId, rank, favor, level, bonus } = r.assignee;
    let entry = map.get(studentId);
    if (!entry) {
      entry = { studentId, rank, gifts: [] };
      map.set(studentId, entry);
    }
    entry.gifts.push({ gift: r.gift, favor, level, bonus });
  }
  return [...map.values()].sort((a, b) => a.rank - b.rank);
}
