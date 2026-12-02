// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BACKUP_CODE_PREFIX,
  buildRestoreUrl,
  clearRestoreHash,
  decodeBackupCode,
  encodeBackupCode,
  readRestoreHash,
} from './backupCode.ts';
import { defaultState, type AppState } from './migrate.ts';
import { createMemoryStorage, STORAGE_KEY } from './persistence.ts';
import { StoreProvider, useStore } from './store.ts';

/** 任意の JSON 文字列からバックアップコードを作る（テスト用） */
const toCode = (json: string) => `BAGR1.${btoa(json).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')}`;

const sample: AppState = {
  tiers: { top: [10000, 10098], high: [], mid: [20000], low: [] },
  settings: {
    sr: { strategy: 'tierSplit', tierSplitBoundary: 'top', keepThreshold: 'xl' },
    ssr: { strategy: 'priorityFirst', tierSplitBoundary: 'high', keepThreshold: 'mid', policy: 'classify' },
    giftSort: 'assignee',
    studentSort: 'name',
    activeTab: 'routing',
  },
};

/** バイト列を経由して base64 にする（btoa は Latin-1 の文字しか扱えないため） */
const utf8Base64 = (json: string) => btoa(String.fromCharCode(...new TextEncoder().encode(json)));

describe('バックアップコード', () => {
  it('エンコードとデコードで同じ状態に戻り、コードには schemaVersion が入る', () => {
    const code = encodeBackupCode(sample);
    expect(code.startsWith(BACKUP_CODE_PREFIX)).toBe(true);
    expect(code).toMatch(/^BAGR1\.[A-Za-z0-9_-]+$/);
    const payload = JSON.parse(atob(code.slice(BACKUP_CODE_PREFIX.length).replaceAll('-', '+').replaceAll('_', '/')));
    expect(payload.schemaVersion).toBe(2);
    const decoded = decodeBackupCode(`  ${code}\n`);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(decoded.result.state).toEqual(sample);
      expect(decoded.result.warnings).toEqual([]);
    }
  });

  it('バージョンを書いていない古いコードは、バージョン 1 の設定として移行する', () => {
    const legacy = JSON.stringify({
      tiers: { top: [10000], high: [], mid: [], low: [] },
      settings: { keepThreshold: 'xl', strategy: 'priorityFirst', ssrPolicy: 'classify', showUnreleased: true, activeTab: 'tailor' },
    });
    const decoded = decodeBackupCode(`BAGR1.${utf8Base64(legacy).replace(/=+$/, '')}`);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(decoded.result.warnings).toEqual([]);
    expect(decoded.result.state.settings.sr).toEqual({ strategy: 'priorityFirst', tierSplitBoundary: 'high', keepThreshold: 'xl' });
    expect(decoded.result.state.settings.ssr).toMatchObject({ keepThreshold: 'xl', policy: 'classify' });
    expect(decoded.result.state.settings.activeTab).toBe('tailor');
    expect(decoded.result.preserved.extraSettings).toEqual({});
  });

  it('不正なコードは拒否する', () => {
    expect(decodeBackupCode('hello').ok).toBe(false);
    expect(decodeBackupCode('BAGR1.!!!').ok).toBe(false);
    expect(decodeBackupCode(`BAGR1.${btoa('not json')}`).ok).toBe(false);
    expect(decodeBackupCode(`BAGR1.${btoa('[1,2]')}`).ok).toBe(false);
    expect(decodeBackupCode(`BAGR1.${btoa('{}')}`).ok).toBe(false);
  });

  it('__proto__ や constructor を含むコードでも例外を出さず、プロトタイプを汚染しない', () => {
    const json =
      '{"constructor":{"x":1},"__proto__":{"polluted":true},"tiers":{"top":[5],"constructor":[1]},' +
      '"settings":{"keepThreshold":"mid","constructor":"c","toString":"t","__proto__":{"polluted":true}}}';
    const code = toCode(json);
    const decoded = decodeBackupCode(code);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(decoded.result.state.tiers.top).toEqual([5]);
    expect(decoded.result.state.settings.sr.keepThreshold).toBe('mid');
    expect(Object.keys(decoded.result.preserved.extraSettings).sort()).toEqual(['__proto__', 'constructor', 'toString']);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('継承したプロパティだけのコードは、推しや設定を含まないものとして拒否する', () => {
    expect(decodeBackupCode(`BAGR1.${btoa('{"constructor":1}')}`).ok).toBe(false);
  });

  it('URL ハッシュからコードを取り出す', () => {
    const code = encodeBackupCode(sample);
    expect(readRestoreHash(`#restore=${code}`)).toBe(code);
    expect(readRestoreHash('#other')).toBeNull();
    expect(buildRestoreUrl('https://example.test/ba-gift-router/', sample)).toBe(
      `https://example.test/ba-gift-router/#restore=${code}`,
    );
  });
});

describe('#restore= の確認フロー', () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    window.history.replaceState(null, '', '/');
  });

  function Probe() {
    const { state, confirmImport, cancelImport } = useStore();
    return createElement(
      'div',
      null,
      createElement('span', { 'data-testid': 'top' }, state.app.tiers.top.join(',')),
      createElement('span', { 'data-testid': 'pending' }, state.pendingImport ? state.pendingImport.source : 'none'),
      createElement('button', { onClick: confirmImport }, 'confirm'),
      createElement('button', { onClick: cancelImport }, 'cancel'),
    );
  }

  it('自動では適用せず、承認したときだけ適用し、ハッシュを消す', async () => {
    vi.useFakeTimers();
    const storage = createMemoryStorage();
    storage.setItem(STORAGE_KEY, JSON.stringify({ schemaVersion: 1, tiers: { top: [1] } }));
    window.history.replaceState(null, '', `/ba-gift-router/#restore=${encodeBackupCode(sample)}`);
    render(createElement(StoreProvider, { storage }, createElement(Probe)));

    expect(screen.getByTestId('pending').textContent).toBe('hash');
    expect(screen.getByTestId('top').textContent).toBe('1');
    expect(window.location.hash).toBe(`#restore=${encodeBackupCode(sample)}`);

    act(() => screen.getByText('confirm').click());
    expect(screen.getByTestId('top').textContent).toBe('10000,10098');
    expect(screen.getByTestId('pending').textContent).toBe('none');
    expect(window.location.hash).toBe('');
    expect(window.location.pathname).toBe('/ba-gift-router/');
    // 保存は上書きの直前（デバウンス後）に行い、その前に元の生データを :prev に退避する
    expect(storage.getItem(`${STORAGE_KEY}:prev`)).toBeNull();
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(storage.getItem(`${STORAGE_KEY}:prev`)).toContain('"top":[1]');
    expect(JSON.parse(storage.getItem(STORAGE_KEY)!).tiers.top).toEqual([10000, 10098]);
  });

  it('__proto__ や constructor を含む #restore= でも確認ダイアログまで進める', () => {
    const json = '{"constructor":1,"tiers":{"top":[7]},"settings":{"constructor":"x","__proto__":{"a":1}}}';
    const code = toCode(json);
    window.history.replaceState(null, '', `/#restore=${code}`);
    render(createElement(StoreProvider, { storage: createMemoryStorage() }, createElement(Probe)));
    expect(screen.getByTestId('pending').textContent).toBe('hash');
    act(() => screen.getByText('confirm').click());
    expect(screen.getByTestId('top').textContent).toBe('7');
  });

  it(':prev の退避に失敗したら元のキーを上書きせず、インメモリ動作に切り替える', () => {
    vi.useFakeTimers();
    const storage = createMemoryStorage();
    const original = JSON.stringify({ schemaVersion: 1, tiers: { top: [1] } });
    storage.setItem(STORAGE_KEY, original);
    const setItem = storage.setItem.bind(storage);
    vi.spyOn(storage, 'setItem').mockImplementation((key: string, value: string) => {
      if (key === `${STORAGE_KEY}:prev`) throw new Error('QuotaExceededError');
      setItem(key, value);
    });
    window.history.replaceState(null, '', `/#restore=${encodeBackupCode(sample)}`);
    function Mode() {
      const { state } = useStore();
      return createElement('span', { 'data-testid': 'mode' }, state.storageMode);
    }
    render(createElement(StoreProvider, { storage }, createElement(Probe), createElement(Mode)));
    act(() => screen.getByText('confirm').click());
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(storage.getItem(STORAGE_KEY)).toBe(original);
    expect(screen.getByTestId('mode').textContent).toBe('memory');
    expect(screen.getByTestId('top').textContent).toBe('10000,10098');
  });

  it('キャンセルしたときは適用せず、ハッシュだけを消す', () => {
    const storage = createMemoryStorage();
    window.history.replaceState(null, '', `/#restore=${encodeBackupCode(sample)}`);
    render(createElement(StoreProvider, { storage }, createElement(Probe)));
    act(() => screen.getByText('cancel').click());
    expect(screen.getByTestId('top').textContent).toBe('');
    expect(window.location.hash).toBe('');
    expect(storage.getItem(STORAGE_KEY)).toBeNull();
  });

  it('clearRestoreHash は履歴を増やさない', () => {
    window.history.replaceState(null, '', '/x?y=1#restore=abc');
    const before = window.history.length;
    clearRestoreHash(window);
    expect(window.location.href.endsWith('/x?y=1')).toBe(true);
    expect(window.history.length).toBe(before);
    expect(defaultState().tiers.top).toEqual([]);
  });
});
