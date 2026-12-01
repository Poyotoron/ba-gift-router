import { describe, expect, it } from 'vitest';
import {
  addStudent,
  canMoveDown,
  canMoveUp,
  dedupeTiers,
  emptyTiers,
  globalRanks,
  moveDown,
  moveStudent,
  moveUp,
  orderedIds,
  removeStudent,
  resolveOshi,
  setTier,
  type Tiers,
} from './priority.ts';

const base = (): Tiers => ({ top: [1, 2], high: [3], mid: [], low: [4, 5] });

describe('priority', () => {
  it('追加: 指定したティアの末尾に入り、重複は登録しない', () => {
    let t = addStudent(emptyTiers(), 10, 'top');
    t = addStudent(t, 11);
    expect(t).toEqual({ top: [10], high: [], mid: [11], low: [] });
    expect(addStudent(t, 10, 'low')).toBe(t);
  });

  it('削除', () => {
    expect(removeStudent(base(), 3)).toEqual({ top: [1, 2], high: [], mid: [], low: [4, 5] });
    const t = base();
    expect(removeStudent(t, 99)).toBe(t);
  });

  it('移動: ティア内の並び替えとティア間の移動', () => {
    expect(moveStudent(base(), 2, 'top', 0).top).toEqual([2, 1]);
    expect(moveStudent(base(), 1, 'low', 1)).toEqual({ top: [2], high: [3], mid: [], low: [4, 1, 5] });
    expect(moveStudent(base(), 5, 'mid', 99).mid).toEqual([5]);
  });

  it('ティアの変更は移動先の末尾に入る', () => {
    expect(setTier(base(), 1, 'high')).toEqual({ top: [2], high: [3, 1], mid: [], low: [4, 5] });
  });

  it('上下移動はティアの境界をまたぐ', () => {
    expect(moveUp(base(), 3)).toEqual({ top: [1, 2, 3], high: [], mid: [], low: [4, 5] });
    expect(moveDown(base(), 3)).toEqual({ top: [1, 2], high: [], mid: [3], low: [4, 5] });
    expect(moveDown({ top: [], high: [], mid: [3], low: [4] }, 3)).toEqual({ top: [], high: [], mid: [], low: [3, 4] });
    expect(moveUp(base(), 2).top).toEqual([2, 1]);
    const t = base();
    expect(moveUp(t, 1)).toBe(t);
    expect(moveDown(t, 5)).toBe(t);
    expect(canMoveUp(t, 1)).toBe(false);
    expect(canMoveDown(t, 5)).toBe(false);
    expect(canMoveUp(t, 3)).toBe(true);
  });

  it('グローバルランクはティア順、同じティア内は配列順', () => {
    expect(orderedIds(base())).toEqual([1, 2, 3, 4, 5]);
    expect([...globalRanks(base()).entries()]).toEqual([
      [1, 0],
      [2, 1],
      [3, 2],
      [4, 3],
      [5, 4],
    ]);
  });

  it('重複除去は先に出現したほうを残す', () => {
    expect(dedupeTiers({ top: [1, 1], high: [2, 1], mid: [], low: [2, 3] })).toEqual({ top: [1], high: [2], mid: [], low: [3] });
  });

  it('データセットにない ID も位置を保ったまま残す', () => {
    const students = new Map([
      [1, { id: 1 }],
      [4, { id: 4 }],
    ]);
    const resolved = resolveOshi(base(), students);
    expect(resolved.map((r) => [r.id, r.tier, r.index, r.rank, r.student !== null])).toEqual([
      [1, 'top', 0, 0, true],
      [2, 'top', 1, 1, false],
      [3, 'high', 0, 2, false],
      [4, 'low', 0, 3, true],
      [5, 'low', 1, 4, false],
    ]);
  });
});
