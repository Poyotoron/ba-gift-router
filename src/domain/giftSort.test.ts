import { describe, expect, it } from 'vitest';
import { sortGifts, type GiftSort, type SortableGift } from './giftSort.ts';
import { gift } from './testFixtures.ts';

const named = (id: number, rarity: 'SR' | 'SSR', name: string) => ({ ...gift(id, rarity, []), name });

const items: SortableGift[] = [
  { gift: named(5996, 'SSR', 'さわやかな花束'), assigneeRank: null },
  { gift: named(5001, 'SR', 'ペロロの腹筋ローラー'), assigneeRank: 2 },
  { gift: named(5100, 'SSR', 'レースの枕'), assigneeRank: 0 },
  { gift: named(5003, 'SR', '禁断の愛\n〜許されないからこそ美しく〜'), assigneeRank: null },
  { gift: named(5000, 'SR', 'ウェーブキャットの枕'), assigneeRank: 2 },
];

const ids = (sort: GiftSort) => sortGifts(items, sort, (x) => x).map((x) => x.gift.id);

describe('sortGifts', () => {
  it('id: SR → SSR、同じレアリティは ID 順', () => {
    expect(ids('id')).toEqual([5000, 5001, 5003, 5100, 5996]);
  });

  it('rarityDesc: SSR（花束を含む）→ SR、同じレアリティは ID 順', () => {
    expect(ids('rarityDesc')).toEqual([5100, 5996, 5000, 5001, 5003]);
  });

  it('name: 改行を除いた名前の 50 音順（かなは漢字より先）', () => {
    expect(ids('name')).toEqual([5000, 5996, 5001, 5100, 5003]);
  });

  it('assignee: 配布先の優先度順、同じなら ID 順、配布先なしは末尾', () => {
    expect(ids('assignee')).toEqual([5100, 5000, 5001, 5003, 5996]);
  });

  it('元の配列は変えない', () => {
    const before = items.map((x) => x.gift.id);
    ids('name');
    expect(items.map((x) => x.gift.id)).toEqual(before);
  });
});
