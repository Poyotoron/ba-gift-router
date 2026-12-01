// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addStudent } from '../domain/priority.ts';
import { ConfirmImportDialog } from '../components/ConfirmImportDialog.tsx';
import { Notices } from '../components/Notices.tsx';
import { BACKUP_PREFIX, createMemoryStorage, listBackups, PREV_KEY, STORAGE_KEY } from './persistence.ts';
import { StoreProvider, useStore, type StoreApi } from './store.ts';

function Probe() {
  const { state, edit } = useStore();
  return (
    <div>
      <span data-testid="top">{state.app.tiers.top.join(',')}</span>
      <span data-testid="mode">{state.storageMode}</span>
      <span data-testid="notices">{state.notices.map((n) => (n.corruptRaw !== undefined ? 'corrupt' : n.kind)).join(',')}</span>
      <button onClick={() => edit((s) => ({ ...s, tiers: addStudent(s.tiers, s.tiers.top.length + 100, 'top') }))}>add</button>
    </div>
  );
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const otherTab = JSON.stringify({ app: 'ba-gift-router', schemaVersion: 1, tiers: { top: [42], high: [], mid: [], low: [] } });

describe('StoreProvider', () => {
  it('ローカルで編集したあとに別タブの変更を受け取っても、それを書き戻さない', () => {
    const storage = createMemoryStorage();
    const setItem = vi.spyOn(storage, 'setItem');
    render(
      <StoreProvider storage={storage}>
        <Probe />
      </StoreProvider>,
    );

    act(() => screen.getByText('add').click());
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(setItem).toHaveBeenCalledTimes(1);

    // 別タブが書き込んだ（このタブの localStorage も同じ値になっている）
    storage.setItem(STORAGE_KEY, otherTab);
    setItem.mockClear();
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY, newValue: otherTab }));
    });
    expect(screen.getByTestId('top').textContent).toBe('42');
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(setItem).not.toHaveBeenCalled();
    expect(storage.getItem(STORAGE_KEY)).toBe(otherTab);

    // その後のローカル編集は保存される
    act(() => screen.getByText('add').click());
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(setItem).toHaveBeenCalledTimes(1);
    expect(JSON.parse(storage.getItem(STORAGE_KEY)!).tiers.top).toEqual([42, 101]);
  });

  it('予約中の保存は、別タブの変更を受け取ったら取り消す（後勝ち）', () => {
    const storage = createMemoryStorage();
    const setItem = vi.spyOn(storage, 'setItem');
    render(
      <StoreProvider storage={storage}>
        <Probe />
      </StoreProvider>,
    );
    act(() => screen.getByText('add').click());
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY, newValue: otherTab }));
    });
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(setItem).not.toHaveBeenCalled();
  });

  it('壊れた保存データは起動時に書き込まず、最初の保存の直前に退避してから上書きする', () => {
    const storage = createMemoryStorage();
    storage.setItem(STORAGE_KEY, '{broken');
    const setItem = vi.spyOn(storage, 'setItem');
    render(
      <StoreProvider storage={storage}>
        <Probe />
      </StoreProvider>,
    );
    expect(setItem).not.toHaveBeenCalled();
    expect(screen.getByTestId('notices').textContent).toBe('corrupt');

    act(() => screen.getByText('add').click());
    act(() => {
      vi.advanceTimersByTime(400);
    });
    const backups = listBackups(storage);
    expect(backups).toHaveLength(1);
    expect(backups[0]!.startsWith(BACKUP_PREFIX)).toBe(true);
    expect(storage.getItem(backups[0]!)).toBe('{broken');
    expect(JSON.parse(storage.getItem(STORAGE_KEY)!).tiers.top).toEqual([100]);
  });

  it('壊れたデータの退避に失敗したら上書きせず、インメモリ動作に切り替えて警告する', () => {
    const storage = createMemoryStorage();
    storage.setItem(STORAGE_KEY, '{broken');
    const original = storage.setItem.bind(storage);
    vi.spyOn(storage, 'setItem').mockImplementation((key: string, value: string) => {
      if (key.startsWith(BACKUP_PREFIX)) throw new Error('QuotaExceededError');
      original(key, value);
    });
    render(
      <StoreProvider storage={storage}>
        <Probe />
      </StoreProvider>,
    );
    act(() => screen.getByText('add').click());
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(storage.getItem(STORAGE_KEY)).toBe('{broken');
    expect(screen.getByTestId('mode').textContent).toBe('memory');
    expect(screen.getByTestId('notices').textContent).toBe('corrupt,warning');

    // 以降の編集も書き込まない
    act(() => screen.getByText('add').click());
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(storage.getItem(STORAGE_KEY)).toBe('{broken');
    expect(screen.getByTestId('top').textContent).toBe('100,101');
  });
});

/** テストから StoreApi を直接使うための入れ物 */
let captured: StoreApi | null = null;
function Capture() {
  captured = useStore();
  return null;
}

describe('同じバッチでの別タブ反映', () => {
  it('ローカル編集と storage イベントが同じバッチで起きても、pagehide を含めて一切書き戻さない', () => {
    const storage = createMemoryStorage();
    const setItem = vi.spyOn(storage, 'setItem');
    render(
      <StoreProvider storage={storage}>
        <Probe />
        <Capture />
      </StoreProvider>,
    );
    act(() => {
      captured!.edit((s) => ({ ...s, tiers: addStudent(s.tiers, 7, 'top') }));
      window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY, newValue: otherTab }));
    });
    expect(captured!.state.dirty).toBe(false);
    expect(screen.getByTestId('top').textContent).toBe('42');
    act(() => {
      window.dispatchEvent(new Event('pagehide'));
      vi.advanceTimersByTime(2000);
    });
    expect(setItem).not.toHaveBeenCalled();
  });

  it('同期で tiers が [4,1,2,3] になったあと、同じバッチの古い前提の移動は無視する', () => {
    const storage = createMemoryStorage();
    storage.setItem(STORAGE_KEY, JSON.stringify({ schemaVersion: 1, tiers: { top: [1, 2, 3, 4] } }));
    render(
      <StoreProvider storage={storage}>
        <Probe />
        <Capture />
      </StoreProvider>,
    );
    const staleVersion = captured!.state.tiersVersion;
    const synced = JSON.stringify({ schemaVersion: 1, tiers: { top: [4, 1, 2, 3], high: [], mid: [], low: [] } });
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY, newValue: synced }));
      captured!.dispatch({ type: 'moveOshi', id: 1, tier: 'low', index: 0, expectedTiersVersion: staleVersion });
    });
    expect(screen.getByTestId('top').textContent).toBe('4,1,2,3');
    expect(captured!.state.app.tiers.low).toEqual([]);

    // 最新の tiersVersion を渡した移動は適用される
    act(() => {
      captured!.dispatch({ type: 'moveOshi', id: 1, tier: 'low', index: 0, expectedTiersVersion: captured!.state.tiersVersion });
    });
    expect(captured!.state.app.tiers).toEqual({ top: [4, 2, 3], high: [], mid: [], low: [1] });
  });

  it('tiersVersion はローカルの編集でも別タブからの反映でも増え、設定だけの変更では増えない', () => {
    render(
      <StoreProvider storage={createMemoryStorage()}>
        <Capture />
      </StoreProvider>,
    );
    const v0 = captured!.state.tiersVersion;
    act(() => captured!.setSetting('keepThreshold', 'xl'));
    expect(captured!.state.tiersVersion).toBe(v0);
    act(() => captured!.edit((s) => ({ ...s, tiers: addStudent(s.tiers, 1, 'top') })));
    expect(captured!.state.tiersVersion).toBe(v0 + 1);
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY, newValue: otherTab }));
    });
    expect(captured!.state.tiersVersion).toBe(v0 + 2);
  });
});

describe('破損時の「直前のバックアップから復元」', () => {
  it(':prev が読めるときだけボタンを出し、確認ダイアログを経てから復元する', () => {
    const storage = createMemoryStorage();
    storage.setItem(STORAGE_KEY, '{broken');
    storage.setItem(PREV_KEY, JSON.stringify({ schemaVersion: 1, tiers: { top: [9, 8] } }));
    render(
      <StoreProvider storage={storage}>
        <Probe />
        <Notices />
        <ConfirmImportDialog />
      </StoreProvider>,
    );
    act(() => screen.getByRole('button', { name: '直前のバックアップから復元' }).click());
    // まだ適用しない
    expect(screen.getByTestId('top').textContent).toBe('');
    expect(screen.getByRole('dialog').textContent).toContain('直前のバックアップ');
    act(() => screen.getByRole('button', { name: '復元する' }).click());
    expect(screen.getByTestId('top').textContent).toBe('9,8');

    act(() => {
      vi.advanceTimersByTime(400);
    });
    // 破損した元データは退避され、本体は復元した内容で上書きされる
    expect(listBackups(storage).map((k) => storage.getItem(k))).toEqual(['{broken']);
    expect(JSON.parse(storage.getItem(STORAGE_KEY)!).tiers.top).toEqual([9, 8]);
  });

  it(':prev が読めなければボタンを出さない', () => {
    const storage = createMemoryStorage();
    storage.setItem(STORAGE_KEY, '{broken');
    storage.setItem(PREV_KEY, 'not json');
    render(
      <StoreProvider storage={storage}>
        <Notices />
      </StoreProvider>,
    );
    expect(screen.queryByRole('button', { name: '直前のバックアップから復元' })).toBeNull();
    expect(screen.getByRole('button', { name: '元のデータを保存' })).toBeTruthy();
  });

  it(':prev からの復元では :prev を書き換えず、本体の書き込みに失敗しても :prev はそのまま残る', () => {
    const storage = createMemoryStorage();
    const prev = JSON.stringify({ schemaVersion: 1, tiers: { top: [9, 8] } });
    storage.setItem(STORAGE_KEY, '{broken');
    storage.setItem(PREV_KEY, prev);
    const original = storage.setItem.bind(storage);
    const setItem = vi.spyOn(storage, 'setItem').mockImplementation((key: string, value: string) => {
      if (key === STORAGE_KEY) throw new Error('QuotaExceededError');
      original(key, value);
    });
    render(
      <StoreProvider storage={storage}>
        <Probe />
        <Notices />
        <ConfirmImportDialog />
      </StoreProvider>,
    );
    act(() => screen.getByRole('button', { name: '直前のバックアップから復元' }).click());
    act(() => screen.getByRole('button', { name: '復元する' }).click());
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(setItem.mock.calls.some(([key]) => key === PREV_KEY)).toBe(false);
    expect(storage.getItem(PREV_KEY)).toBe(prev);
    expect(storage.getItem(STORAGE_KEY)).toBe('{broken');
    // 破損した本体は :backup: に退避されている
    expect(listBackups(storage).map((k) => storage.getItem(k))).toEqual(['{broken']);
    expect(screen.getByTestId('mode').textContent).toBe('memory');
  });
});

describe('別タブでの破損した書き込み', () => {
  it('破損した値の storage イベントを受けたら通知し、次の保存の前に :backup: へ退避する', () => {
    const storage = createMemoryStorage();
    render(
      <StoreProvider storage={storage}>
        <Probe />
        <Notices />
      </StoreProvider>,
    );
    // 別タブが読めない値を書き込んだ
    storage.setItem(STORAGE_KEY, '{other-tab-broken');
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY, newValue: '{other-tab-broken' }));
    });
    expect(screen.getByTestId('notices').textContent).toBe('corrupt');
    expect(screen.getByRole('button', { name: '元のデータを保存' })).toBeTruthy();
    expect(listBackups(storage)).toEqual([]);

    act(() => screen.getByText('add').click());
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(listBackups(storage).map((k) => storage.getItem(k))).toEqual(['{other-tab-broken']);
    expect(JSON.parse(storage.getItem(STORAGE_KEY)!).tiers.top).toEqual([100]);
  });

  it('外部からの読み込みでは、正常な本体を :prev に退避してから上書きする', () => {
    const storage = createMemoryStorage();
    const current = JSON.stringify({ schemaVersion: 1, tiers: { top: [1] } });
    storage.setItem(STORAGE_KEY, current);
    render(
      <StoreProvider storage={storage}>
        <Capture />
      </StoreProvider>,
    );
    act(() => {
      captured!.requestImport('code', {
        state: { ...captured!.state.app, tiers: { top: [5], high: [], mid: [], low: [] } },
        warnings: [],
        preserved: captured!.state.preserved,
      });
    });
    act(() => captured!.confirmImport());
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(storage.getItem(PREV_KEY)).toBe(current);
    expect(JSON.parse(storage.getItem(STORAGE_KEY)!).tiers.top).toEqual([5]);
  });
});
