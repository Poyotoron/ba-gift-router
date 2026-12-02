// @vitest-environment jsdom
// タブのキーボード操作と、復元確認ダイアログのフォーカス管理
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { TabList } from '../App.tsx';
import { decodeBackupCode, encodeBackupCode } from '../state/backupCode.ts';
import { defaultState, type ActiveTab } from '../state/migrate.ts';
import { createMemoryStorage } from '../state/persistence.ts';
import { StoreProvider, useStore } from '../state/store.ts';
import { ConfirmImportDialog } from './ConfirmImportDialog.tsx';

afterEach(() => {
  cleanup();
});

function Tabs() {
  const [active, setActive] = useState<ActiveTab>('oshi');
  return <TabList active={active} onSelect={setActive} />;
}

describe('TabList', () => {
  it('選択中のタブだけが Tab 移動の対象になる', () => {
    render(<Tabs />);
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((t) => t.tabIndex)).toEqual([0, -1, -1]);
  });

  it('矢印キーと Home / End で選択とフォーカスが移る', () => {
    render(<Tabs />);
    const tablist = screen.getByRole('tablist');
    screen.getAllByRole('tab')[0]!.focus();

    fireEvent.keyDown(tablist, { key: 'ArrowRight' });
    expect(screen.getByRole('tab', { selected: true }).textContent).toBe('テイラーメイド仕分け');
    expect(document.activeElement).toBe(screen.getByRole('tab', { selected: true }));

    fireEvent.keyDown(tablist, { key: 'End' });
    expect(screen.getByRole('tab', { selected: true }).textContent).toBe('配布一覧');
    fireEvent.keyDown(tablist, { key: 'ArrowRight' });
    expect(screen.getByRole('tab', { selected: true }).textContent).toBe('推し設定');
    fireEvent.keyDown(tablist, { key: 'ArrowLeft' });
    expect(screen.getByRole('tab', { selected: true }).textContent).toBe('配布一覧');
    fireEvent.keyDown(tablist, { key: 'Home' });
    expect(screen.getByRole('tab', { selected: true }).textContent).toBe('推し設定');
    expect(screen.getAllByRole('tab').map((t) => t.tabIndex)).toEqual([0, -1, -1]);
  });
});

function Opener() {
  const { requestImport } = useStore();
  return (
    <button
      type="button"
      onClick={() => {
        const decoded = decodeBackupCode(encodeBackupCode(defaultState()));
        if (decoded.ok) requestImport('code', decoded.result);
      }}
    >
      open
    </button>
  );
}

describe('ConfirmImportDialog', () => {
  function setup() {
    render(
      <StoreProvider storage={createMemoryStorage()}>
        <Opener />
        <ConfirmImportDialog />
      </StoreProvider>,
    );
    const opener = screen.getByText('open');
    opener.focus();
    act(() => opener.click());
    return { opener, dialog: screen.getByRole('dialog') };
  }

  it('開いたらダイアログ内にフォーカスし、Tab / Shift+Tab はダイアログ内を循環する', () => {
    const { dialog } = setup();
    const confirm = screen.getByRole('button', { name: '復元する' });
    const cancel = screen.getByRole('button', { name: 'キャンセル' });
    expect(document.activeElement).toBe(confirm);

    // 最後の要素で Tab を押すと先頭へ
    fireEvent.keyDown(dialog, { key: 'Tab' });
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).not.toBe(confirm);

    // 先頭の要素で Shift+Tab を押すと最後へ
    cancel.focus();
    const first = dialog.querySelector<HTMLElement>('button, summary')!;
    first.focus();
    fireEvent.keyDown(dialog, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(confirm);
  });

  it('復元内容として SR / SSR のルールを示し、未実装の生徒の行は出さない', () => {
    const { dialog } = setup();
    expect(dialog.textContent).toContain('SR の贈り物効果大以上・好感度重視');
    expect(dialog.textContent).toContain('SSR の贈り物すべてキープ・効果大以上・好感度重視');
    expect(dialog.textContent).not.toContain('未実装');
  });

  it('Escape で閉じ、開く前にフォーカスしていた要素に戻す', () => {
    const { opener } = setup();
    act(() => {
      fireEvent.keyDown(window, { key: 'Escape' });
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('ダイアログの外へフォーカスが移ったら中に戻す', () => {
    const { opener, dialog } = setup();
    act(() => opener.focus());
    expect(dialog.contains(document.activeElement)).toBe(true);
  });
});
