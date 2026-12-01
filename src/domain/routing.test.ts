import { describe, expect, it } from 'vitest';
import { groupByAssignee, routeGift, routeGifts, type Strategy } from './routing.ts';
import { classifyGifts, type KeepThreshold, type SsrPolicy } from './tailorMade.ts';
import { COMMON_TAGS, fixtureDataset, fixtureGifts, gift, ranked, student, studentA, studentB, studentC, studentD } from './testFixtures.ts';

const giftById = (id: number) => fixtureGifts.find((g) => g.id === id)!;

describe('routeGift', () => {
  it('favorFirst: 好感度の降順で並べ、同率ならグローバルランクで決める', () => {
    // 103: C=+60, A=+40, B=+40, D=+20
    const r = routeGift(giftById(103), ranked(studentB, studentA, studentC, studentD), COMMON_TAGS, {
      keepThreshold: 'mid',
      strategy: 'favorFirst',
    });
    expect(r.status).toBe('assigned');
    expect(r.assignee).toMatchObject({ studentId: studentC.id, favor: 60, level: 2, bonus: 40 });
    // A と B は同率 +40。ランクが上の B（rank 0）が先
    expect(r.runnersUp.map((o) => o.studentId)).toEqual([studentB.id, studentA.id]);
  });

  it('priorityFirst: しきい値以上の候補をランク順に並べ、好感度を併記する', () => {
    const r = routeGift(giftById(103), ranked(studentB, studentA, studentC, studentD), COMMON_TAGS, {
      keepThreshold: 'mid',
      strategy: 'priorityFirst',
    });
    expect(r.assignee).toMatchObject({ studentId: studentB.id, favor: 40 });
    expect(r.runnersUp.map((o) => [o.studentId, o.favor])).toEqual([
      [studentA.id, 40],
      [studentC.id, 60],
    ]);
  });

  it('次点は最大 3 名', () => {
    const many = Array.from({ length: 6 }, (_, i) => student(50 + i, ['a1']));
    const r = routeGift(giftById(101), ranked(...many), COMMON_TAGS, { keepThreshold: 'mid', strategy: 'favorFirst' });
    expect(r.assignee!.studentId).toBe(50);
    expect(r.runnersUp.map((o) => o.studentId)).toEqual([51, 52, 53]);
  });

  it('SR で候補がいなければテイラーメイドへ', () => {
    const r = routeGift(giftById(105), ranked(studentA, studentB), COMMON_TAGS, { keepThreshold: 'mid', strategy: 'favorFirst' });
    expect(r.status).toBe('toTailor');
    expect(r.assignee).toBeNull();
    expect(r.reference).toMatchObject({ studentId: studentA.id, favor: 20 });
  });

  it('SSR で推し全員が最低段階なら「誰に渡しても同じ」', () => {
    const r = routeGift(giftById(203), ranked(studentA, studentB), COMMON_TAGS, { keepThreshold: 'large', strategy: 'favorFirst' });
    expect(r.status).toBe('anyone');
    expect(r.reference).toMatchObject({ studentId: studentA.id, favor: 120 });
  });

  it('SSR で最低段階を上回る推しはいるがしきい値未満なら「しきい値以上の推しなし」', () => {
    const r = routeGift(giftById(202), ranked(studentA, studentB), COMMON_TAGS, { keepThreshold: 'xl', strategy: 'favorFirst' });
    expect(r.status).toBe('noneQualified');
    expect(r.reference).toMatchObject({ studentId: studentB.id, favor: 180 });
  });

  it('推しがいなければ SR はテイラーメイドへ、SSR は noOshi', () => {
    const settings = { keepThreshold: 'mid', strategy: 'favorFirst' } as const;
    expect(routeGift(giftById(101), [], COMMON_TAGS, settings)).toMatchObject({ status: 'toTailor', assignee: null, reference: null });
    expect(routeGift(giftById(201), [], COMMON_TAGS, settings)).toMatchObject({ status: 'noOshi', assignee: null });
  });
});

describe('キープ ⇔ 配布先あり の不変条件', () => {
  const thresholds: KeepThreshold[] = ['mid', 'large', 'xl'];
  const strategies: Strategy[] = ['favorFirst', 'priorityFirst'];
  const policies: SsrPolicy[] = ['keepAll', 'classify'];
  const oshiSets = [
    ranked(studentA, studentB, studentC, studentD),
    ranked(studentD, studentC),
    ranked(studentB),
    ranked(),
  ];

  for (const keepThreshold of thresholds) {
    for (const strategy of strategies) {
      for (const ssrPolicy of policies) {
        it(`${keepThreshold} / ${strategy} / ${ssrPolicy}`, () => {
          for (const oshi of oshiSets) {
            const tailor = classifyGifts(fixtureDataset.gifts, oshi, COMMON_TAGS, { keepThreshold, ssrPolicy });
            const routes = new Map(
              routeGifts(fixtureDataset.gifts, oshi, COMMON_TAGS, { keepThreshold, strategy }).map((r) => [r.gift.id, r]),
            );
            const checked = ssrPolicy === 'classify' ? [...tailor.sr, ...tailor.ssr] : tailor.sr;
            for (const item of checked) {
              const route = routes.get(item.gift.id)!;
              expect(item.verdict === 'keep').toBe(route.assignee !== null);
            }
          }
        });
      }
    }
  }
});

describe('groupByAssignee', () => {
  it('配布先ごとに贈り物をまとめ、ランク順に並べる', () => {
    const routes = routeGifts(
      [gift(1, 'SR', ['a1', 'a2']), gift(2, 'SR', ['b1', 'b2']), gift(3, 'SR', ['a1', 'a2', 'a3'])],
      ranked(studentB, studentA),
      COMMON_TAGS,
      { keepThreshold: 'large', strategy: 'favorFirst' },
    );
    const grouped = groupByAssignee(routes);
    expect(grouped.map((g) => [g.studentId, g.gifts.map((x) => x.gift.id)])).toEqual([
      [studentB.id, [2]],
      [studentA.id, [1, 3]],
    ]);
  });
});
