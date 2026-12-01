// @vitest-environment jsdom
// 推し設定タブ: 生徒ピッカーの絞り込みと、優先度ボードの代替操作（ボタン・セレクト）
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useMemo } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Dataset } from '../data/types.ts';
import type { Tier } from '../domain/priority.ts';
import { fixtureDataset, student } from '../domain/testFixtures.ts';
import { createMemoryStorage, STORAGE_KEY } from '../state/persistence.ts';
import { StoreProvider, useStore } from '../state/store.ts';
import { PriorityBoard } from './PriorityBoard.tsx';
import { StudentPicker } from './StudentPicker.tsx';
import { useDerived } from './useDerived.ts';

const dataset: Dataset = {
  ...fixtureDataset,
  students: [
    student(1, ['a1'], [], { name: 'アル', school: 'Gehenna', searchKeys: ['アル', 'りくはちま'] }),
    student(2, ['b1'], [], { name: 'ホシノ', school: 'Abydos', searchKeys: ['ホシノ', 'たかなし'] }),
    student(3, ['b1'], [], { name: 'ホシノ（水着）', school: 'Abydos', searchKeys: ['ホシノ（水着）', '水着ホシノ'] }),
    student(4, [], [], { name: 'みらいの生徒', school: 'ETC', released: false, searchKeys: ['みらいの生徒'] }),
  ],
};

function OshiTab() {
  const { state } = useStore();
  const derived = useDerived(dataset, state.app);
  const oshiTier = useMemo(() => new Map<number, Tier>(derived.resolved.map((r) => [r.id, r.tier])), [derived.resolved]);
  return (
    <>
      <StudentPicker students={dataset.students} oshiTier={oshiTier} />
      <PriorityBoard studentsById={derived.studentsById} />
    </>
  );
}

function setup() {
  const storage = createMemoryStorage();
  render(
    <StoreProvider storage={storage}>
      <OshiTab />
    </StoreProvider>,
  );
  const picker = () => within(screen.getByRole('region', { name: '生徒を選ぶ' }));
  const board = () => within(screen.getByRole('region', { name: '推しの優先度' }));
  return { storage, picker, board };
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('推し設定タブ', () => {
  it('読みでの検索、学園フィルタ、未実装の非表示、選択中のみが効く', () => {
    const { picker } = setup();
    // 未実装の生徒は既定では表示しない
    expect(picker().queryByRole('button', { name: /みらいの生徒/ })).toBeNull();

    fireEvent.change(picker().getByRole('searchbox'), { target: { value: 'リクハチマ' } });
    expect(picker().getAllByRole('button', { pressed: false }).map((b) => b.textContent)).toEqual(['アル']);

    fireEvent.change(picker().getByRole('searchbox'), { target: { value: '' } });
    fireEvent.change(picker().getByRole('combobox'), { target: { value: 'Abydos' } });
    expect(picker().getAllByRole('button').map((b) => b.textContent)).toEqual(['ホシノ', 'ホシノ（水着）']);

    fireEvent.click(picker().getByRole('button', { name: 'ホシノ（水着）' }));
    fireEvent.click(picker().getByRole('checkbox', { name: '選択中のみ' }));
    expect(picker().getAllByRole('button').map((b) => b.getAttribute('aria-pressed'))).toEqual(['true']);
  });

  it('追加した推しをボタンとセレクトだけで並べ替え・削除でき、編集後に保存される', () => {
    vi.useFakeTimers();
    const { storage, picker, board } = setup();
    expect(storage.getItem(STORAGE_KEY)).toBeNull();

    fireEvent.click(picker().getByRole('button', { name: 'アル' }));
    fireEvent.click(picker().getByRole('button', { name: 'ホシノ' }));
    const midList = () => board().getByRole('list', { name: '中の推し' });
    expect(within(midList()).getAllByText(/アル|ホシノ/).map((e) => e.textContent)).toEqual(['アル', 'ホシノ']);

    fireEvent.click(board().getByRole('button', { name: 'ホシノを上へ' }));
    expect(within(midList()).getAllByText(/アル|ホシノ/).map((e) => e.textContent)).toEqual(['ホシノ', 'アル']);

    fireEvent.change(board().getByRole('combobox', { name: 'アルのティア' }), { target: { value: 'top' } });
    expect(within(board().getByRole('list', { name: '最優先の推し' })).getByText('アル')).toBeTruthy();

    fireEvent.click(board().getByRole('button', { name: 'ホシノを推しから外す' }));
    expect(within(midList()).queryByText('ホシノ')).toBeNull();

    act(() => {
      vi.advanceTimersByTime(400);
    });
    const saved = JSON.parse(storage.getItem(STORAGE_KEY)!);
    expect(saved.tiers).toEqual({ top: [1], high: [], mid: [], low: [] });
  });

  it('データセットにない ID は「不明な生徒」として表示し、削除できる', () => {
    const storage = createMemoryStorage();
    storage.setItem(STORAGE_KEY, JSON.stringify({ schemaVersion: 1, tiers: { top: [999], high: [], mid: [], low: [] } }));
    render(
      <StoreProvider storage={storage}>
        <OshiTab />
      </StoreProvider>,
    );
    expect(screen.getByText('不明な生徒 (ID: 999)')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '不明な生徒 (ID: 999)を推しから外す' }));
    expect(screen.queryByText('不明な生徒 (ID: 999)')).toBeNull();
  });
});
