// 優先度ボードのドラッグ＆ドロップの判定（純粋関数）

import { closestCorners, pointerWithin, type CollisionDetection, type UniqueIdentifier } from '@dnd-kit/core';
import { findStudent, moveStudent, type Tier, type Tiers } from '../domain/priority.ts';

export const ITEM_PREFIX = 'oshi-';
export const TIER_PREFIX = 'tier-';

export const itemKey = (id: number) => `${ITEM_PREFIX}${id}`;

export function parseItem(key: UniqueIdentifier): number | null {
  const s = String(key);
  if (!s.startsWith(ITEM_PREFIX)) return null;
  const id = Number(s.slice(ITEM_PREFIX.length));
  return Number.isSafeInteger(id) ? id : null;
}

export function parseTier(key: UniqueIdentifier): Tier | null {
  const s = String(key);
  return s.startsWith(TIER_PREFIX) ? (s.slice(TIER_PREFIX.length) as Tier) : null;
}

/** ドロップ先（生徒カードまたはティア列）から、ティアと挿入位置を求める */
export function resolveTarget(tiers: Tiers, overKey: UniqueIdentifier): { tier: Tier; index: number } | null {
  const tier = parseTier(overKey);
  if (tier) return { tier, index: tiers[tier].length };
  const overId = parseItem(overKey);
  if (overId === null) return null;
  return findStudent(tiers, overId);
}

/**
 * ポインター操作ではポインターの真下にあるものだけを当たりとし、ボードの外で離したときに
 * 近くの列へ吸い寄せられないようにする。キーボード操作では最も近い位置を使う。
 */
export const pointerAwareCollision: CollisionDetection = (args) => {
  if (args.pointerCoordinates) {
    const hits = pointerWithin(args);
    // 列と生徒カードの両方に重なるときは、生徒カードを優先する
    const items = hits.filter((h) => parseItem(h.id) !== null);
    return items.length > 0 ? items : hits;
  }
  return closestCorners(args);
};

export type DragDecision =
  | { type: 'cancel'; reason: 'no-target' | 'external-change' | 'unknown' }
  | { type: 'none' }
  | { type: 'move'; id: number; tier: Tier; index: number };

/**
 * ドラッグ終了時に何をするかを決める。
 * - ドロップ先がない（ボードの外で離した）ときは取り消す
 * - ドラッグ中に別タブなどで並びが変わったときも取り消す
 * - それ以外は生徒 ID と移動先（ティアと位置）だけを返し、最新の状態に対して適用させる
 */
export function decideDragEnd(params: {
  activeKey: UniqueIdentifier;
  overKey: UniqueIdentifier | null;
  preview: Tiers;
  startTiers: Tiers;
  latestTiers: Tiers;
}): DragDecision {
  const id = parseItem(params.activeKey);
  if (id === null) return { type: 'cancel', reason: 'unknown' };
  if (params.latestTiers !== params.startTiers) return { type: 'cancel', reason: 'external-change' };
  if (params.overKey === null) return { type: 'cancel', reason: 'no-target' };
  const target = resolveTarget(params.preview, params.overKey);
  const from = findStudent(params.preview, id);
  if (!target || !from) return { type: 'cancel', reason: 'no-target' };
  const next =
    from.tier !== target.tier || from.index !== target.index
      ? moveStudent(params.preview, id, target.tier, target.index)
      : params.preview;
  const finalPos = findStudent(next, id)!;
  const startPos = findStudent(params.startTiers, id);
  if (startPos && startPos.tier === finalPos.tier && startPos.index === finalPos.index) return { type: 'none' };
  return { type: 'move', id, tier: finalPos.tier, index: finalPos.index };
}

/** ドラッグ中に別のティアへ入ったときの仮の並び */
export function previewOnDragOver(preview: Tiers, activeKey: UniqueIdentifier, overKey: UniqueIdentifier | null): Tiers {
  const id = parseItem(activeKey);
  if (id === null || overKey === null) return preview;
  const from = findStudent(preview, id);
  const to = resolveTarget(preview, overKey);
  if (!from || !to || from.tier === to.tier) return preview;
  return moveStudent(preview, id, to.tier, to.index);
}
