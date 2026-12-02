// 贈り物の並び順の選択（配布一覧とテイラーメイド仕分けで共通の設定）

import { GIFT_SORT_LABELS, GIFT_SORTS, type GiftSort } from '../domain/giftSort.ts';
import { useStore } from '../state/store.ts';

export function GiftSortSelect() {
  const { state, setSetting } = useStore();
  return (
    <label className="field field--inline">
      <span className="field__label">並び順</span>
      <select value={state.app.settings.giftSort} onChange={(e) => setSetting('giftSort', e.target.value as GiftSort)}>
        {GIFT_SORTS.map((key) => (
          <option key={key} value={key}>
            {GIFT_SORT_LABELS[key]}
          </option>
        ))}
      </select>
    </label>
  );
}
