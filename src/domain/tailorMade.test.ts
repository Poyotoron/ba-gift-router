import { describe, expect, it } from 'vitest';
import { classifyGifts, type KeepThreshold } from './tailorMade.ts';
import { COMMON_TAGS, fixtureGifts, ranked, studentA, studentB, studentC, studentD } from './testFixtures.ts';

const oshi = ranked(studentA, studentB, studentC, studentD);

function verdicts(threshold: KeepThreshold, ssrPolicy: 'keepAll' | 'classify' = 'keepAll') {
  const result = classifyGifts(fixtureGifts, oshi, COMMON_TAGS, { keepThreshold: threshold, ssrPolicy });
  return {
    result,
    sr: Object.fromEntries(result.sr.map((i) => [i.gift.id, i.verdict])),
    ssr: Object.fromEntries(result.ssr.map((i) => [i.gift.id, i.verdict])),
  };
}

describe('classifyGifts（SR）', () => {
  it('mid: 効果中以上ならキープ', () => {
    expect(verdicts('mid').sr).toEqual({ 101: 'keep', 102: 'keep', 103: 'keep', 104: 'keep', 105: 'tailorOk', 106: 'keep' });
  });

  it('large: 効果大以上ならキープ（既定値）', () => {
    expect(verdicts('large').sr).toEqual({ 101: 'keep', 102: 'keep', 103: 'keep', 104: 'tailorOk', 105: 'tailorOk', 106: 'keep' });
  });

  it('xl: 効果特大のみキープ', () => {
    expect(verdicts('xl').sr).toEqual({ 101: 'keep', 102: 'tailorOk', 103: 'tailorOk', 104: 'tailorOk', 105: 'tailorOk', 106: 'tailorOk' });
  });

  it('最良の推し・好感度・段階・しきい値以上の人数を返す', () => {
    const { result } = verdicts('mid');
    const item = result.sr.find((i) => i.gift.id === 103)!;
    expect(item.best).toMatchObject({ studentId: studentC.id, favor: 60, level: 2, bonus: 40 });
    expect(item.qualifiedCount).toBe(3);
    expect(item.all.map((o) => o.studentId)).toEqual([3, 1, 2, 4]);
  });

  it('テイラーメイド OK でも参考として推しの最大値を返す', () => {
    const { result } = verdicts('xl');
    const item = result.sr.find((i) => i.gift.id === 102)!;
    expect(item.verdict).toBe('tailorOk');
    expect(item.best).toMatchObject({ studentId: studentA.id, favor: 60 });
  });

  it('推しがいなければすべてテイラーメイド OK', () => {
    const result = classifyGifts(fixtureGifts, [], COMMON_TAGS, { keepThreshold: 'mid', ssrPolicy: 'classify' });
    expect(result.noOshi).toBe(true);
    expect(result.sr.every((i) => i.verdict === 'tailorOk' && i.best === null)).toBe(true);
    expect(result.ssr.every((i) => i.verdict === 'tailorOk')).toBe(true);
  });
});

describe('classifyGifts（SSR）', () => {
  it('keepAll では仕分けせず一覧表示のみ（最も相性のよい推しは示す）', () => {
    const { result, ssr } = verdicts('large', 'keepAll');
    expect(ssr).toEqual({ 201: 'listed', 202: 'listed', 203: 'listed', 204: 'listed' });
    expect(result.ssr.find((i) => i.gift.id === 201)!.best).toMatchObject({ studentId: studentA.id, favor: 240 });
    expect(result.summary.listed).toBe(4);
  });

  it('classify では SR と同じ段階のしきい値で仕分ける（+120 / +180 / +240）', () => {
    expect(verdicts('mid', 'classify').ssr).toEqual({ 201: 'keep', 202: 'keep', 203: 'keep', 204: 'keep' });
    expect(verdicts('large', 'classify').ssr).toEqual({ 201: 'keep', 202: 'keep', 203: 'tailorOk', 204: 'keep' });
    expect(verdicts('xl', 'classify').ssr).toEqual({ 201: 'keep', 202: 'tailorOk', 203: 'tailorOk', 204: 'keep' });
  });

  it('サマリーの件数が一致する', () => {
    const { result } = verdicts('large', 'classify');
    expect(result.summary).toEqual({ keep: 7, tailorOk: 3, listed: 0 });
  });
});
