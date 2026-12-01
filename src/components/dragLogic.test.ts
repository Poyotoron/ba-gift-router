import { describe, expect, it } from 'vitest';
import { moveStudent, type Tiers } from '../domain/priority.ts';
import { decideDragEnd, itemKey, previewOnDragOver } from './dragLogic.ts';

const start: Tiers = { top: [1, 2], high: [3], mid: [], low: [4] };

describe('decideDragEnd', () => {
  it('ドロップ先がない（ボードの外で離した）ときは取り消す', () => {
    const preview = previewOnDragOver(start, itemKey(1), 'tier-low');
    expect(preview.low).toEqual([4, 1]);
    expect(decideDragEnd({ activeKey: itemKey(1), overKey: null, preview, startTiers: start, latestTiers: start })).toEqual({
      type: 'cancel',
      reason: 'no-target',
    });
  });

  it('ドラッグ中に外部で並びが変わったら取り消す', () => {
    const external = { ...start, mid: [9] };
    expect(
      decideDragEnd({ activeKey: itemKey(1), overKey: 'tier-mid', preview: start, startTiers: start, latestTiers: external }),
    ).toMatchObject({ type: 'cancel', reason: 'external-change' });
  });

  it('同じティア内の並べ替えは、生徒 ID と移動先だけを返す', () => {
    expect(
      decideDragEnd({ activeKey: itemKey(2), overKey: itemKey(1), preview: start, startTiers: start, latestTiers: start }),
    ).toEqual({ type: 'move', id: 2, tier: 'top', index: 0 });
  });

  it('別のティアへの移動（空の列へのドロップ）', () => {
    const preview = previewOnDragOver(start, itemKey(3), 'tier-mid');
    expect(
      decideDragEnd({ activeKey: itemKey(3), overKey: 'tier-mid', preview, startTiers: start, latestTiers: start }),
    ).toEqual({ type: 'move', id: 3, tier: 'mid', index: 0 });
  });

  it('元の位置に戻したときは何もしない', () => {
    expect(
      decideDragEnd({ activeKey: itemKey(1), overKey: itemKey(1), preview: start, startTiers: start, latestTiers: start }),
    ).toEqual({ type: 'none' });
  });

  it('移動先は最新の状態に対して相対的に適用できる', () => {
    const decision = decideDragEnd({
      activeKey: itemKey(4),
      overKey: itemKey(2),
      preview: previewOnDragOver(start, itemKey(4), itemKey(2)),
      startTiers: start,
      latestTiers: start,
    });
    expect(decision).toMatchObject({ type: 'move', id: 4, tier: 'top' });
    if (decision.type !== 'move') return;
    // 返すのは生徒 ID と移動先だけなので、適用先に別の生徒 5 がいても消えない
    const latest: Tiers = { ...start, low: [4, 5] };
    const applied = moveStudent(latest, decision.id, decision.tier, decision.index);
    expect(applied.top[decision.index]).toBe(4);
    expect(applied.low).toEqual([5]);
    expect(applied.high).toEqual([3]);
  });
});
