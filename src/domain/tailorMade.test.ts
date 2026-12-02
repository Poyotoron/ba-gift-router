import { describe, expect, it } from 'vitest';
import type { KeepThreshold } from './oshiFavor.ts';
import { routeGifts, type Strategy } from './routing.ts';
import { classifyRoutes, ssrRuleText, type SsrPolicy } from './tailorMade.ts';
import { COMMON_TAGS, fixtureGifts, ranked, studentA, studentB, studentC, studentD } from './testFixtures.ts';

const oshi = ranked(studentA, studentB, studentC, studentD);

function classify(threshold: KeepThreshold, ssrPolicy: SsrPolicy = 'keepAll', strategy: Strategy = 'favorFirst', list = oshi) {
  const rule = { keepThreshold: threshold, strategy, tierSplitBoundary: 'high' } as const;
  return classifyRoutes(routeGifts(fixtureGifts, list, COMMON_TAGS, { sr: rule, ssr: rule }), ssrPolicy);
}

function verdicts(threshold: KeepThreshold, ssrPolicy: SsrPolicy = 'keepAll') {
  const result = classify(threshold, ssrPolicy);
  return {
    result,
    sr: Object.fromEntries(result.sr.map((i) => [i.gift.id, i.verdict])),
    ssr: Object.fromEntries(result.ssr.map((i) => [i.gift.id, i.verdict])),
  };
}

describe('classifyRoutes（SR）', () => {
  it('mid: 効果中以上ならキープ', () => {
    expect(verdicts('mid').sr).toEqual({ 101: 'keep', 102: 'keep', 103: 'keep', 104: 'keep', 105: 'tailorOk', 106: 'keep' });
  });

  it('large: 効果大以上ならキープ（既定値）', () => {
    expect(verdicts('large').sr).toEqual({ 101: 'keep', 102: 'keep', 103: 'keep', 104: 'tailorOk', 105: 'tailorOk', 106: 'keep' });
  });

  it('xl: 効果特大のみキープ', () => {
    expect(verdicts('xl').sr).toEqual({ 101: 'keep', 102: 'tailorOk', 103: 'tailorOk', 104: 'tailorOk', 105: 'tailorOk', 106: 'tailorOk' });
  });

  it('配布先・しきい値以上の人数・全推しの好感度を配布の計算結果から返す', () => {
    const item = classify('mid').sr.find((i) => i.gift.id === 103)!;
    expect(item.route.assignee).toMatchObject({ studentId: studentC.id, favor: 60, level: 2, bonus: 40 });
    expect(item.route.candidates).toHaveLength(3);
    expect(item.route.all.map((o) => o.studentId)).toEqual([3, 1, 2, 4]);
  });

  it('配布方針に沿った配布先を示し、判定は変えない', () => {
    // 103: C が最大（+60）だが、推し重視ではランクが上の A に配る
    const favor = classify('mid', 'keepAll', 'favorFirst').sr.find((i) => i.gift.id === 103)!;
    const priority = classify('mid', 'keepAll', 'priorityFirst').sr.find((i) => i.gift.id === 103)!;
    expect(favor.route.assignee!.studentId).toBe(studentC.id);
    expect(priority.route.assignee!.studentId).toBe(studentA.id);
    expect(priority.verdict).toBe(favor.verdict);
  });

  it('テイラーメイド OK でも参考として推しの最大値を返す', () => {
    const item = classify('xl').sr.find((i) => i.gift.id === 102)!;
    expect(item.verdict).toBe('tailorOk');
    expect(item.route.assignee).toBeNull();
    expect(item.route.reference).toMatchObject({ studentId: studentA.id, favor: 60 });
  });

  it('推しがいなければすべてテイラーメイド OK', () => {
    const result = classify('mid', 'classify', 'favorFirst', []);
    expect(result.noOshi).toBe(true);
    expect(result.sr.every((i) => i.verdict === 'tailorOk' && i.route.reference === null)).toBe(true);
    expect(result.ssr.every((i) => i.verdict === 'tailorOk')).toBe(true);
  });
});

describe('classifyRoutes（SSR）', () => {
  it('keepAll では仕分けせず一覧表示のみ（配布先は配布の計算結果を使う）', () => {
    const { result, ssr } = verdicts('large', 'keepAll');
    expect(ssr).toEqual({ 201: 'listed', 202: 'listed', 203: 'listed', 204: 'listed' });
    expect(result.ssr.find((i) => i.gift.id === 201)!.route.assignee).toMatchObject({ studentId: studentA.id, favor: 240 });
    // 203 は全員が最低段階のため配布先なし
    expect(result.ssr.find((i) => i.gift.id === 203)!.route.status).toBe('anyone');
    expect(result.summary.listed).toBe(4);
    expect(result.noOshi).toBe(false);
  });

  it('classify では SR と同じ段階のしきい値で仕分ける（+120 / +180 / +240）', () => {
    expect(verdicts('mid', 'classify').ssr).toEqual({ 201: 'keep', 202: 'keep', 203: 'keep', 204: 'keep' });
    expect(verdicts('large', 'classify').ssr).toEqual({ 201: 'keep', 202: 'keep', 203: 'tailorOk', 204: 'keep' });
    expect(verdicts('xl', 'classify').ssr).toEqual({ 201: 'keep', 202: 'tailorOk', 203: 'tailorOk', 204: 'keep' });
  });

  it('サマリーの件数が一致する', () => {
    expect(verdicts('large', 'classify').result.summary).toEqual({ keep: 7, tailorOk: 3, listed: 0 });
  });

  it('SSR のルールの要約', () => {
    expect(ssrRuleText({ policy: 'keepAll', keepThreshold: 'large', strategy: 'tierSplit', tierSplitBoundary: 'high' })).toBe(
      'すべてキープ・効果大以上・ティア別（高まで）',
    );
  });
});
