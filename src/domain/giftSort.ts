// 贈り物の並べ替え（配布一覧とテイラーメイド仕分けで共通）

import type { Gift } from '../data/types.ts';

/**
 * id: ID 順（SR → SSR）
 * rarityDesc: レアリティの高い順（SSR → SR）、同じレアリティは ID 順
 * name: 贈り物名順
 * assignee: 配布先の推しの優先度順（配布先なしは末尾）
 */
export type GiftSort = 'id' | 'rarityDesc' | 'name' | 'assignee';

export const GIFT_SORTS: readonly GiftSort[] = ['id', 'rarityDesc', 'name', 'assignee'];

export const GIFT_SORT_LABELS: Record<GiftSort, string> = {
  id: 'ID 順',
  rarityDesc: 'レアリティ順（SSR → SR）',
  name: '贈り物名順',
  assignee: '配布先順（推しの優先度順）',
};

export interface SortableGift {
  gift: Gift;
  /** 配布先の推しのグローバルランク（配布先がなければ null） */
  assigneeRank: number | null;
}

const collator = new Intl.Collator('ja');
const RARITY_ORDER: Record<Gift['rarity'], number> = { SR: 0, SSR: 1 };

/** 名前の比較用に、全角半角をそろえ、改行を取り除く */
function nameKey(gift: Gift): string {
  return gift.name.normalize('NFKC').replace(/[\r\n]+/g, '');
}

export function compareGifts(sort: GiftSort, a: SortableGift, b: SortableGift): number {
  const byId = a.gift.id - b.gift.id;
  switch (sort) {
    case 'id':
      return RARITY_ORDER[a.gift.rarity] - RARITY_ORDER[b.gift.rarity] || byId;
    case 'rarityDesc':
      return RARITY_ORDER[b.gift.rarity] - RARITY_ORDER[a.gift.rarity] || byId;
    case 'name':
      return collator.compare(nameKey(a.gift), nameKey(b.gift)) || byId;
    case 'assignee': {
      const ra = a.assigneeRank ?? Number.MAX_SAFE_INTEGER;
      const rb = b.assigneeRank ?? Number.MAX_SAFE_INTEGER;
      return ra - rb || byId;
    }
  }
}

/** 並べ替えた新しい配列を返す */
export function sortGifts<T>(items: readonly T[], sort: GiftSort, toSortable: (item: T) => SortableGift): T[] {
  return [...items].sort((a, b) => compareGifts(sort, toSortable(a), toSortable(b)));
}
