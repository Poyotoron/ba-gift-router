// 推しの優先度ティアと並び順の操作（純粋関数）
//
// グローバルランクはティア順（top → high → mid → low）、同じティアの中では配列の順とする。
// 同じ生徒 ID は全体で 1 回しか登録できない。

export const TIERS = ['top', 'high', 'mid', 'low'] as const;
export type Tier = (typeof TIERS)[number];
export type Tiers = Record<Tier, number[]>;

export const TIER_LABELS: Record<Tier, string> = {
  top: '最優先',
  high: '高',
  mid: '中',
  low: '低',
};

/** 推しを追加するときの既定のティア */
export const DEFAULT_ADD_TIER: Tier = 'mid';

export function emptyTiers(): Tiers {
  return { top: [], high: [], mid: [], low: [] };
}

export function isTier(value: unknown): value is Tier {
  return typeof value === 'string' && (TIERS as readonly string[]).includes(value);
}

export interface Position {
  tier: Tier;
  index: number;
}

export function findStudent(tiers: Tiers, id: number): Position | null {
  for (const tier of TIERS) {
    const index = tiers[tier].indexOf(id);
    if (index >= 0) return { tier, index };
  }
  return null;
}

export function hasStudent(tiers: Tiers, id: number): boolean {
  return findStudent(tiers, id) !== null;
}

/** ティア順に並べた全推しの ID */
export function orderedIds(tiers: Tiers): number[] {
  return TIERS.flatMap((tier) => tiers[tier]);
}

/** 生徒 ID → グローバルランク（0 が最も優先） */
export function globalRanks(tiers: Tiers): Map<number, number> {
  const ranks = new Map<number, number>();
  orderedIds(tiers).forEach((id, rank) => {
    if (!ranks.has(id)) ranks.set(id, rank);
  });
  return ranks;
}

function clone(tiers: Tiers): Tiers {
  return { top: [...tiers.top], high: [...tiers.high], mid: [...tiers.mid], low: [...tiers.low] };
}

function removeFrom(tiers: Tiers, id: number): Tiers {
  const next = clone(tiers);
  for (const tier of TIERS) next[tier] = next[tier].filter((x) => x !== id);
  return next;
}

/** 推しを追加する。すでに登録済みなら何もしない */
export function addStudent(tiers: Tiers, id: number, tier: Tier = DEFAULT_ADD_TIER): Tiers {
  if (hasStudent(tiers, id)) return tiers;
  const next = clone(tiers);
  next[tier].push(id);
  return next;
}

export function removeStudent(tiers: Tiers, id: number): Tiers {
  if (!hasStudent(tiers, id)) return tiers;
  return removeFrom(tiers, id);
}

/** 指定したティアの index の位置へ移動する（index はその生徒を取り除いたあとの位置） */
export function moveStudent(tiers: Tiers, id: number, toTier: Tier, toIndex: number): Tiers {
  if (!hasStudent(tiers, id)) return tiers;
  const next = removeFrom(tiers, id);
  const list = next[toTier];
  const index = Math.max(0, Math.min(toIndex, list.length));
  list.splice(index, 0, id);
  return next;
}

/** 別のティアの末尾へ移す（同じティアなら何もしない） */
export function setTier(tiers: Tiers, id: number, tier: Tier): Tiers {
  const pos = findStudent(tiers, id);
  if (!pos || pos.tier === tier) return tiers;
  return moveStudent(tiers, id, tier, tiers[tier].length);
}

/**
 * 全体の順位で 1 つ上へ移す。ティアの先頭にいる場合は、1 つ上のティアの末尾へ移る。
 */
export function moveUp(tiers: Tiers, id: number): Tiers {
  const pos = findStudent(tiers, id);
  if (!pos) return tiers;
  if (pos.index > 0) return moveStudent(tiers, id, pos.tier, pos.index - 1);
  const tierIndex = TIERS.indexOf(pos.tier);
  if (tierIndex === 0) return tiers;
  const upper = TIERS[tierIndex - 1]!;
  return moveStudent(tiers, id, upper, tiers[upper].length);
}

/**
 * 全体の順位で 1 つ下へ移す。ティアの末尾にいる場合は、1 つ下のティアの先頭へ移る。
 */
export function moveDown(tiers: Tiers, id: number): Tiers {
  const pos = findStudent(tiers, id);
  if (!pos) return tiers;
  if (pos.index < tiers[pos.tier].length - 1) return moveStudent(tiers, id, pos.tier, pos.index + 1);
  const tierIndex = TIERS.indexOf(pos.tier);
  if (tierIndex === TIERS.length - 1) return tiers;
  return moveStudent(tiers, id, TIERS[tierIndex + 1]!, 0);
}

export function canMoveUp(tiers: Tiers, id: number): boolean {
  const pos = findStudent(tiers, id);
  return pos !== null && (pos.index > 0 || pos.tier !== TIERS[0]);
}

export function canMoveDown(tiers: Tiers, id: number): boolean {
  const pos = findStudent(tiers, id);
  return pos !== null && (pos.index < tiers[pos.tier].length - 1 || pos.tier !== TIERS[TIERS.length - 1]);
}

/** 重複を取り除く（先に出現したほうを残す） */
export function dedupeTiers(tiers: Tiers): Tiers {
  const seen = new Set<number>();
  const next = emptyTiers();
  for (const tier of TIERS) {
    for (const id of tiers[tier]) {
      if (seen.has(id)) continue;
      seen.add(id);
      next[tier].push(id);
    }
  }
  return next;
}

export interface ResolvedOshi<S> {
  id: number;
  tier: Tier;
  index: number;
  rank: number;
  /** データセットにない ID は null（「不明な生徒」として表示し、計算では使わない） */
  student: S | null;
}

/** 保存された ID をデータセットの生徒に対応付ける。見つからない ID も消さずに残す */
export function resolveOshi<S extends { id: number }>(tiers: Tiers, students: ReadonlyMap<number, S>): ResolvedOshi<S>[] {
  const result: ResolvedOshi<S>[] = [];
  let rank = 0;
  for (const tier of TIERS) {
    tiers[tier].forEach((id, index) => {
      result.push({ id, tier, index, rank, student: students.get(id) ?? null });
      rank += 1;
    });
  }
  return result;
}
