// データセットが更新されても、ユーザーが編集するまで保存値が変わらないことを確かめる
import { describe, expect, it, vi } from 'vitest';
import type { Dataset } from '../data/types.ts';
import { resolveOshi } from '../domain/priority.ts';
import type { RankedOshi } from '../domain/oshiFavor.ts';
import { routeGifts } from '../domain/routing.ts';
import { classifyRoutes } from '../domain/tailorMade.ts';
import { fixtureDataset, student } from '../domain/testFixtures.ts';
import { createMemoryStorage, loadState, saveState, STORAGE_KEY } from './persistence.ts';

const saved = JSON.stringify({
  app: 'ba-gift-router',
  schemaVersion: 2,
  savedAt: '2026-01-01T00:00:00.000Z',
  tiers: { top: [1, 2], high: [3], mid: [], low: [4] },
  settings: {
    sr: { strategy: 'favorFirst', tierSplitBoundary: 'high', keepThreshold: 'mid' },
    ssr: { strategy: 'tierSplit', tierSplitBoundary: 'top', keepThreshold: 'mid', policy: 'classify' },
    giftSort: 'id',
    studentSort: 'defaultOrder',
    activeTab: 'routing',
  },
});

/** アプリの描画で行う処理（読み込み → 対応付け → 計算）をまとめて実行する */
function renderCycle(storage: ReturnType<typeof createMemoryStorage>, dataset: Dataset) {
  const loaded = loadState(storage);
  const byId = new Map(dataset.students.map((s) => [s.id, s]));
  const resolved = resolveOshi(loaded.state.tiers, byId);
  const oshi: RankedOshi[] = resolved.filter((r) => r.student).map((r) => ({ student: r.student!, rank: r.rank, tier: r.tier }));
  const { sr, ssr } = loaded.state.settings;
  const routes = routeGifts(dataset.gifts, oshi, dataset.commonFavorTags, { sr, ssr });
  classifyRoutes(routes, ssr.policy);
  return { loaded, resolved, routes };
}

describe('データセット更新に対する保存値の耐性', () => {
  const v1 = fixtureDataset;
  // v2: 生徒を追加、生徒 1 のタグを変更、生徒 2 が一時的に消失
  const v2: Dataset = {
    ...v1,
    students: [
      { ...v1.students[0]!, favorTags: ['b1'] },
      ...v1.students.slice(2),
      student(5, ['a1']),
    ],
  };
  // v3: 生徒 2 が復帰
  const v3: Dataset = { ...v2, students: [...v2.students, v1.students[1]!] };

  it('v1 → v2（追加・タグ変更・ID 消失）→ v3（ID 復帰）で保存値がバイト単位で変わらず、位置も戻る', () => {
    const storage = createMemoryStorage();
    storage.setItem(STORAGE_KEY, saved);
    const setItem = vi.spyOn(storage, 'setItem');

    const r1 = renderCycle(storage, v1);
    expect(r1.resolved.every((r) => r.student !== null)).toBe(true);

    const r2 = renderCycle(storage, v2);
    const missing = r2.resolved.find((r) => r.id === 2)!;
    // 消失した ID は「不明な生徒」として同じ位置に残り、計算からは除かれる
    expect(missing).toMatchObject({ tier: 'top', index: 1, student: null });
    expect(r2.routes.every((route) => route.assignee?.studentId !== 2)).toBe(true);
    expect(r2.loaded.state.tiers).toEqual({ top: [1, 2], high: [3], mid: [], low: [4] });

    const r3 = renderCycle(storage, v3);
    const restored = r3.resolved.find((r) => r.id === 2)!;
    expect(restored).toMatchObject({ tier: 'top', index: 1, rank: 1 });
    expect(restored.student?.id).toBe(2);

    expect(setItem).not.toHaveBeenCalled();
    expect(storage.getItem(STORAGE_KEY)).toBe(saved);
  });

  it('ユーザーが編集して保存したときは、消失中の ID も含めて書き戻す', () => {
    const storage = createMemoryStorage();
    storage.setItem(STORAGE_KEY, saved);
    const { loaded } = renderCycle(storage, v2);
    const settings = loaded.state.settings;
    const edited = { ...loaded.state, settings: { ...settings, sr: { ...settings.sr, keepThreshold: 'xl' as const } } };
    saveState(storage, edited, loaded.preserved);
    const written = JSON.parse(storage.getItem(STORAGE_KEY)!);
    expect(written.tiers).toEqual({ top: [1, 2], high: [3], mid: [], low: [4] });
    expect(written.settings.sr.keepThreshold).toBe('xl');
    expect(written.settings.ssr.keepThreshold).toBe('mid');
  });
});
