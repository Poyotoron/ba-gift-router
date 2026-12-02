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
    student(1, ['a1'], [], { name: 'アル', school: 'Gehenna', searchKeys: ['アル', 'りくはちま'], defaultOrder: 0, sortKey: 'ある' }),
    student(2, ['b1'], [], { name: 'ホシノ', school: 'Abydos', searchKeys: ['ホシノ', 'たかなし'], defaultOrder: 5, sortKey: 'ほしの' }),
    student(3, ['b1'], [], {
      name: 'ホシノ（水着）',
      school: 'Abydos',
      searchKeys: ['ホシノ（水着）', '水着ホシノ'],
      defaultOrder: 103,
      sortKey: 'ほしの',
    }),
    student(4, [], [], { name: 'みらいの生徒', school: 'ETC', released: false, searchKeys: ['みらいの生徒'] }),
    student(5, [], [], { name: '御坂美琴', school: 'Tokiwadai', searchKeys: ['御坂美琴'], defaultOrder: 159, sortKey: 'みさかみこと' }),
    student(6, [], [], { name: '初音ミク', school: 'ETC', searchKeys: ['初音ミク'], defaultOrder: 73, sortKey: 'はつねみく' }),
    student(7, [], [], { name: '佐天涙子', school: 'Sakugawa', searchKeys: ['佐天涙子'], defaultOrder: 161, sortKey: 'さてんるいこ' }),
  ],
};

/** ピッカーに並ぶ生徒の名前（選択していない生徒だけを使う前提） */
const tileNames = (scope: ReturnType<typeof within>) => scope.getAllByRole('button').map((b: HTMLElement) => b.textContent);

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
    // 未実装の生徒は表示せず、「未実装」の表示もない
    expect(picker().queryByRole('button', { name: /みらいの生徒/ })).toBeNull();
    expect(picker().queryByText('未実装')).toBeNull();
    expect(screen.queryByRole('checkbox', { name: /未実装/ })).toBeNull();

    fireEvent.change(picker().getByRole('searchbox'), { target: { value: 'リクハチマ' } });
    expect(picker().getAllByRole('button', { pressed: false }).map((b) => b.textContent)).toEqual(['アル']);

    fireEvent.change(picker().getByRole('searchbox'), { target: { value: '' } });
    fireEvent.change(picker().getByRole('combobox', { name: '学園' }), { target: { value: 'Abydos' } });
    expect(picker().getAllByRole('button').map((b) => b.textContent)).toEqual(['ホシノ', 'ホシノ（水着）']);

    fireEvent.click(picker().getByRole('button', { name: 'ホシノ（水着）' }));
    fireEvent.click(picker().getByRole('checkbox', { name: '選択中のみ' }));
    expect(picker().getAllByRole('button').map((b) => b.getAttribute('aria-pressed'))).toEqual(['true']);
  });

  it('コラボ生徒の学園は「その他」にまとめて絞り込む', () => {
    const { picker } = setup();
    const school = picker().getByRole('combobox', { name: '学園' });
    const options = within(school)
      .getAllByRole('option')
      .map((o) => o.textContent);
    expect(options).toEqual(['すべて', 'アビドス', 'ゲヘナ', 'その他']);
    fireEvent.change(school, { target: { value: 'ETC' } });
    expect(tileNames(picker())).toEqual(['初音ミク', '御坂美琴', '佐天涙子']);
  });

  it('実装順と名前順で並べ替え、選択を保存する', () => {
    vi.useFakeTimers();
    const { storage, picker } = setup();
    expect(tileNames(picker())).toEqual(['アル', 'ホシノ', '初音ミク', 'ホシノ（水着）', '御坂美琴', '佐天涙子']);
    fireEvent.change(picker().getByRole('combobox', { name: '並び順' }), { target: { value: 'name' } });
    // 同じ読みのホシノは実装順、御坂美琴は姓の読み（み）の位置
    expect(tileNames(picker())).toEqual(['アル', '佐天涙子', '初音ミク', 'ホシノ', 'ホシノ（水着）', '御坂美琴']);
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(JSON.parse(storage.getItem(STORAGE_KEY)!).settings.studentSort).toBe('name');
  });

  it('推しに保存済みの未実装の生徒は、ピッカーに出なくても推しの優先度に残る', () => {
    const storage = createMemoryStorage();
    storage.setItem(STORAGE_KEY, JSON.stringify({ schemaVersion: 2, tiers: { top: [4], high: [], mid: [], low: [] } }));
    render(
      <StoreProvider storage={storage}>
        <OshiTab />
      </StoreProvider>,
    );
    const board = within(screen.getByRole('region', { name: '推しの優先度' }));
    expect(board.getByText('みらいの生徒')).toBeTruthy();
    expect(within(screen.getByRole('region', { name: '生徒を選ぶ' })).queryByRole('button', { name: /みらいの生徒/ })).toBeNull();
    expect(screen.getByText(/推し 1 人/)).toBeTruthy();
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
