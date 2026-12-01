// 贈り物ごとの配布先の決定（純粋関数）
//
// 配布しきい値はキープしきい値と常に同じ値を使う。これにより
// 「キープされる贈り物 ⇔ 配布先が決まる贈り物」が成り立つ。

import type { Gift } from '../data/types.ts';
import { baselineLevel } from './favor.ts';
import { compareFavorFirst, evaluateOshi, THRESHOLD_LEVEL, type KeepThreshold, type OshiFavor, type RankedOshi } from './tailorMade.ts';

/** favorFirst: 好感度の大きい順、priorityFirst: 推しの優先度順 */
export type Strategy = 'favorFirst' | 'priorityFirst';

export const STRATEGY_LABELS: Record<Strategy, string> = {
  favorFirst: '好感度優先',
  priorityFirst: '推し優先度優先',
};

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
  /** 配布先がないときに参考として示す、推しの中で最大の好感度の推し */
  reference: OshiFavor | null;
}

export interface RoutingSettings {
  keepThreshold: KeepThreshold;
  strategy: Strategy;
}

function comparePriorityFirst(a: OshiFavor, b: OshiFavor): number {
  return a.rank - b.rank;
}

export function routeGift(
  gift: Gift,
  oshi: readonly RankedOshi[],
  commonTags: readonly string[],
  settings: RoutingSettings,
): RouteResult {
  if (oshi.length === 0) {
    // 推しがいなければ SR はすべてテイラーメイドへ回せる。SSR は推しの選択を促す
    const status: RouteStatus = gift.rarity === 'SR' ? 'toTailor' : 'noOshi';
    return { gift, status, assignee: null, runnersUp: [], reference: null };
  }
  const minLevel = THRESHOLD_LEVEL[settings.keepThreshold];
  const all = evaluateOshi(gift, oshi, commonTags);
  const reference = all[0] ?? null;
  const candidates = all
    .filter((o) => o.level >= minLevel)
    .sort(settings.strategy === 'favorFirst' ? compareFavorFirst : comparePriorityFirst);

  if (candidates.length > 0) {
    return {
      gift,
      status: 'assigned',
      assignee: candidates[0]!,
      runnersUp: candidates.slice(1, 1 + MAX_RUNNERS_UP),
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
  return { gift, status, assignee: null, runnersUp: [], reference };
}

export function routeGifts(
  gifts: readonly Gift[],
  oshi: readonly RankedOshi[],
  commonTags: readonly string[],
  settings: RoutingSettings,
): RouteResult[] {
  return gifts.map((gift) => routeGift(gift, oshi, commonTags, settings));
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
