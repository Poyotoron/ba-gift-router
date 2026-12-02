import { describe, expect, it } from 'vitest';
import type { KeepThreshold } from './oshiFavor.ts';
import { groupByAssignee, routeGift, routeGifts, type RarityRule, type Strategy, type TierSplitBoundary } from './routing.ts';
import { classifyRoutes, type SsrPolicy } from './tailorMade.ts';
import {
  COMMON_TAGS,
  fixtureDataset,
  fixtureGifts,
  gift,
  ranked,
  rankedWithTiers,
  student,
  studentA,
  studentB,
  studentC,
  studentD,
} from './testFixtures.ts';

const giftById = (id: number) => fixtureGifts.find((g) => g.id === id)!;

function rule(keepThreshold: KeepThreshold, strategy: Strategy = 'favorFirst', tierSplitBoundary: TierSplitBoundary = 'high'): RarityRule {
  return { keepThreshold, strategy, tierSplitBoundary };
}

describe('routeGift', () => {
  it('favorFirst: 好感度の降順で並べ、同率ならグローバルランクで決める', () => {
    // 103: C=+60, A=+40, B=+40, D=+20
    const r = routeGift(giftById(103), ranked(studentB, studentA, studentC, studentD), COMMON_TAGS, rule('mid'));
    expect(r.status).toBe('assigned');
    expect(r.assignee).toMatchObject({ studentId: studentC.id, favor: 60, level: 2, bonus: 40 });
    // A と B は同率 +40。ランクが上の B（rank 0）が先
    expect(r.runnersUp.map((o) => o.studentId)).toEqual([studentB.id, studentA.id]);
    expect(r.candidates.map((o) => o.studentId)).toEqual([studentC.id, studentB.id, studentA.id]);
    expect(r.all.map((o) => o.studentId)).toEqual([studentC.id, studentB.id, studentA.id, studentD.id]);
  });

  it('priorityFirst: しきい値以上の候補をランク順に並べ、好感度を併記する', () => {
    const r = routeGift(giftById(103), ranked(studentB, studentA, studentC, studentD), COMMON_TAGS, rule('mid', 'priorityFirst'));
    expect(r.assignee).toMatchObject({ studentId: studentB.id, favor: 40 });
    expect(r.runnersUp.map((o) => [o.studentId, o.favor])).toEqual([
      [studentA.id, 40],
      [studentC.id, 60],
    ]);
  });

  it('次点は最大 3 名', () => {
    const many = Array.from({ length: 6 }, (_, i) => student(50 + i, ['a1']));
    const r = routeGift(giftById(101), ranked(...many), COMMON_TAGS, rule('mid'));
    expect(r.assignee!.studentId).toBe(50);
    expect(r.runnersUp.map((o) => o.studentId)).toEqual([51, 52, 53]);
    expect(r.candidates).toHaveLength(6);
  });

  it('SR で候補がいなければテイラーメイドへ', () => {
    const r = routeGift(giftById(105), ranked(studentA, studentB), COMMON_TAGS, rule('mid'));
    expect(r.status).toBe('toTailor');
    expect(r.assignee).toBeNull();
    expect(r.reference).toMatchObject({ studentId: studentA.id, favor: 20 });
  });

  it('SSR で推し全員が最低段階なら「誰に渡しても同じ」', () => {
    const r = routeGift(giftById(203), ranked(studentA, studentB), COMMON_TAGS, rule('large'));
    expect(r.status).toBe('anyone');
    expect(r.reference).toMatchObject({ studentId: studentA.id, favor: 120 });
  });

  it('SSR で最低段階を上回る推しはいるがしきい値未満なら「しきい値以上の推しなし」', () => {
    const r = routeGift(giftById(202), ranked(studentA, studentB), COMMON_TAGS, rule('xl'));
    expect(r.status).toBe('noneQualified');
    expect(r.reference).toMatchObject({ studentId: studentB.id, favor: 180 });
  });

  it('推しがいなければ SR はテイラーメイドへ、SSR は noOshi', () => {
    expect(routeGift(giftById(101), [], COMMON_TAGS, rule('mid'))).toMatchObject({ status: 'toTailor', assignee: null, reference: null });
    expect(routeGift(giftById(201), [], COMMON_TAGS, rule('mid'))).toMatchObject({ status: 'noOshi', assignee: null });
  });
});

describe('tierSplit（ティア別）', () => {
  // P=最優先 +40、Q=高 +60、R=中 +80、S=低 +80（R と S は効果特大）
  const p = student(11, ['x1']);
  const q = student(12, ['x1', 'x2']);
  const r = student(13, ['x1', 'x2', 'x3']);
  const s = student(14, ['x1', 'x2', 'x3']);
  const oshi = rankedWithTiers([p, 'top'], [q, 'high'], [r, 'mid'], [s, 'low']);
  const target = gift(900, 'SR', ['K', 'x1', 'x2', 'x3']);
  const order = (rr: RarityRule) => routeGift(target, oshi, COMMON_TAGS, rr).candidates.map((o) => o.studentId);

  it('比較のための好感度重視と推し重視', () => {
    expect(order(rule('mid', 'favorFirst'))).toEqual([13, 14, 12, 11]);
    expect(order(rule('mid', 'priorityFirst'))).toEqual([11, 12, 13, 14]);
  });

  it.each([
    ['top', [11, 12, 13, 14]],
    ['high', [12, 11, 13, 14]],
    ['mid', [13, 12, 11, 14]],
  ] as const)('境界 %s: 境界までのティアを好感度順、それより下を優先度順に並べ、上のグループを先にする', (boundary, expected) => {
    expect(order(rule('mid', 'tierSplit', boundary))).toEqual(expected);
  });

  it('上のグループに候補がいなければ優先度順と同じになる', () => {
    // 効果特大のみ: R と S だけが候補で、どちらも「最優先」より下
    expect(order(rule('xl', 'tierSplit', 'top'))).toEqual([13, 14]);
    expect(order(rule('xl', 'tierSplit', 'top'))).toEqual(order(rule('xl', 'priorityFirst')));
  });

  it('境界は tierSplit 以外では使わない', () => {
    expect(order(rule('mid', 'favorFirst', 'top'))).toEqual(order(rule('mid', 'favorFirst', 'mid')));
    expect(order(rule('mid', 'priorityFirst', 'top'))).toEqual(order(rule('mid', 'priorityFirst', 'mid')));
  });
});

describe('SR と SSR のルール', () => {
  it('レアリティごとのしきい値と方針で計算し、互いに影響しない', () => {
    const oshi = ranked(studentA, studentB, studentC, studentD);
    const routes = routeGifts(fixtureGifts, oshi, COMMON_TAGS, { sr: rule('xl'), ssr: rule('mid', 'priorityFirst') });
    const byId = new Map(routes.map((r) => [r.gift.id, r]));
    // SR 102（A が効果大）は効果特大のみではテイラーメイドへ
    expect(byId.get(102)!.status).toBe('toTailor');
    // SSR 202（B と C が効果大）は効果中以上・推し重視で、ランクが上の A（効果中）に配る
    expect(byId.get(202)!.assignee!.studentId).toBe(studentA.id);

    const srOnlyChanged = routeGifts(fixtureGifts, oshi, COMMON_TAGS, { sr: rule('mid'), ssr: rule('mid', 'priorityFirst') });
    const ssrBefore = routes.filter((r) => r.gift.rarity === 'SSR');
    const ssrAfter = srOnlyChanged.filter((r) => r.gift.rarity === 'SSR');
    expect(ssrAfter).toEqual(ssrBefore);
  });
});

describe('キープ ⇔ 配布先あり の不変条件', () => {
  const thresholds: KeepThreshold[] = ['mid', 'large', 'xl'];
  const strategies: Strategy[] = ['favorFirst', 'priorityFirst', 'tierSplit'];
  const boundaries: TierSplitBoundary[] = ['top', 'high', 'mid'];
  const policies: SsrPolicy[] = ['keepAll', 'classify'];
  const oshiSets = [
    rankedWithTiers([studentA, 'top'], [studentB, 'high'], [studentC, 'mid'], [studentD, 'low']),
    rankedWithTiers([studentD, 'top'], [studentC, 'low']),
    ranked(studentB),
    ranked(),
  ];

  for (const keepThreshold of thresholds) {
    for (const policy of policies) {
      it(`${keepThreshold} / ${policy}（全方針・全境界）`, () => {
        for (const oshi of oshiSets) {
          let baseline: string | null = null;
          for (const strategy of strategies) {
            for (const boundary of boundaries) {
              const rr = rule(keepThreshold, strategy, boundary);
              const routes = routeGifts(fixtureDataset.gifts, oshi, COMMON_TAGS, { sr: rr, ssr: rr });
              const tailor = classifyRoutes(routes, policy);
              const checked = policy === 'classify' ? [...tailor.sr, ...tailor.ssr] : tailor.sr;
              const byId = new Map(routes.map((r) => [r.gift.id, r]));
              for (const item of checked) {
                const route = byId.get(item.gift.id)!;
                expect(item.verdict === 'keep').toBe(route.assignee !== null);
                // カードの配布先は配布一覧の配布先と同じ
                expect(item.route.assignee?.studentId).toBe(route.assignee?.studentId);
              }
              // 判定はしきい値だけで決まり、配布方針では変わらない
              const verdicts = JSON.stringify([...tailor.sr, ...tailor.ssr].map((i) => [i.gift.id, i.verdict]));
              baseline ??= verdicts;
              expect(verdicts).toBe(baseline);
            }
          }
        }
      });
    }
  }
});

describe('groupByAssignee', () => {
  it('配布先ごとに贈り物をまとめ、ランク順に並べる', () => {
    const routes = routeGifts(
      [gift(1, 'SR', ['a1', 'a2']), gift(2, 'SR', ['b1', 'b2']), gift(3, 'SR', ['a1', 'a2', 'a3'])],
      ranked(studentB, studentA),
      COMMON_TAGS,
      { sr: rule('large'), ssr: rule('large') },
    );
    const grouped = groupByAssignee(routes);
    expect(grouped.map((g) => [g.studentId, g.gifts.map((x) => x.gift.id)])).toEqual([
      [studentB.id, [2]],
      [studentA.id, [1, 3]],
    ]);
  });
});
