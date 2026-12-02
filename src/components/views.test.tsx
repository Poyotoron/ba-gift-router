// @vitest-environment jsdom
// フッター、テイラーメイド仕分け、設定ドロワーの表示
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { fixtureDataset } from '../domain/testFixtures.ts';
import { encodeBackupCode } from '../state/backupCode.ts';
import { defaultState, type Settings } from '../state/migrate.ts';
import { createMemoryStorage, STORAGE_KEY } from '../state/persistence.ts';
import { StoreProvider, useStore } from '../state/store.ts';
import { ConfirmImportDialog } from './ConfirmImportDialog.tsx';
import { Footer, formatFetchedDate } from './Footer.tsx';
import { SettingsBar } from './SettingsBar.tsx';
import { TailorView } from './TailorView.tsx';
import { useDerived } from './useDerived.ts';

afterEach(() => {
  cleanup();
});

describe('Footer', () => {
  it('データ取得日を日本時間の日付だけで表示し、権利表記を出さず、注記を短くする', () => {
    const { container } = render(<Footer generatedAt="2026-12-01T16:30:00.000Z" />);
    const text = container.textContent ?? '';
    expect(text).toContain('（データ取得日: 2026/12/02）');
    expect(text).not.toContain('©');
    expect(text).not.toMatch(/\d{1,2}:\d{2}/);
    expect(screen.getByText('このサイトは非公式のファンツールです。')).toBeTruthy();
  });

  it('読めない日時は表示しない', () => {
    expect(formatFetchedDate('not a date')).toBeNull();
    expect(formatFetchedDate(undefined)).toBeNull();
    const { container } = render(<Footer generatedAt="broken" />);
    expect(container.textContent).not.toContain('データ取得日');
  });
});

function Tailor() {
  const { state, setSetting } = useStore();
  const derived = useDerived(fixtureDataset, state.app);
  return (
    <TailorView
      tailor={derived.tailor}
      settings={state.app.settings}
      studentsById={derived.studentsById}
      oshiById={derived.oshiById}
      onGoToOshi={() => setSetting('activeTab', 'oshi')}
    />
  );
}

function renderTailor(settings: Partial<Settings>) {
  const storage = createMemoryStorage();
  // A, B, C, D の順に推しを登録（ランク 0〜3）
  storage.setItem(STORAGE_KEY, JSON.stringify({ schemaVersion: 2, tiers: { top: [1, 2, 3, 4], high: [], mid: [], low: [] }, settings }));
  render(
    <StoreProvider storage={storage}>
      <Tailor />
    </StoreProvider>,
  );
}

const headingTexts = () => screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent ?? '');
const cardFor = (giftName: string) => screen.getByRole('heading', { name: giftName, level: 4 }).closest('article')!;

describe('TailorView', () => {
  const mid = (strategy: 'favorFirst' | 'priorityFirst') => ({ strategy, tierSplitBoundary: 'high', keepThreshold: 'mid' }) as const;

  it('テイラーメイド OK をキープより先に表示する（サマリーと SSR の仕分けも同じ）', () => {
    renderTailor({ ssr: { ...mid('favorFirst'), policy: 'classify' } });
    const headings = headingTexts();
    expect(headings[0]).toMatch(/^SR・テイラーメイド OK/);
    expect(headings[1]).toMatch(/^SR・キープ/);
    expect(headings[2]).toBe('SSR 贈り物');
    const sub = screen.getAllByRole('heading', { level: 4 }).filter((h) => !h.closest('article'));
    expect(sub.map((h) => h.textContent)).toEqual([expect.stringMatching(/^テイラーメイド OK/), expect.stringMatching(/^キープ/)]);
    const labels = within(screen.getByLabelText('仕分けのサマリー'))
      .getAllByText(/^(テイラーメイド OK|キープ)$/)
      .map((e) => e.textContent);
    expect(labels).toEqual(['テイラーメイド OK', 'キープ']);
  });

  it('キープのカードに配布方針どおりの配布先を表示する', () => {
    renderTailor({ sr: mid('priorityFirst') });
    // 贈り物103: 最大の好感度は C（+60）だが、推し重視ではランクが上の A に配る
    const card = cardFor('贈り物103');
    expect(card.querySelector('.gift-card__best-name')!.textContent).toBe('配布先 生徒1');
    expect(card.textContent).toContain('しきい値以上の推し: 3 人');
    cleanup();

    renderTailor({ sr: mid('favorFirst') });
    expect(cardFor('贈り物103').querySelector('.gift-card__best-name')!.textContent).toBe('配布先 生徒3');
  });

  it('レアリティ順（SSR → SR）では SSR のセクションを先に表示する', () => {
    renderTailor({ giftSort: 'rarityDesc' });
    expect(headingTexts()[0]).toBe('SSR 贈り物');
    fireEvent.change(screen.getByRole('combobox', { name: '並び順' }), { target: { value: 'id' } });
    expect(headingTexts()[0]).toMatch(/^SR・テイラーメイド OK/);
  });
});

describe('SettingsBar', () => {
  function renderBar() {
    render(
      <StoreProvider storage={createMemoryStorage()}>
        <SettingsBar />
      </StoreProvider>,
    );
    return screen.getByRole('button', { name: '設定' });
  }

  it('ドロワーを開くと先頭のコントロールへ、Escape で閉じると「設定」ボタンへフォーカスが移る', () => {
    const toggle = renderBar();
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    act(() => toggle.click());
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    const panel = screen.getByRole('dialog', { name: '設定' });
    expect(panel.contains(document.activeElement)).toBe(true);

    act(() => {
      fireEvent.keyDown(window, { key: 'Escape' });
    });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(toggle);
  });

  it('開いているあいだはモーダルとして、Tab / Shift+Tab をドロワー内で循環させ、外へ出たフォーカスを戻す', () => {
    render(
      <StoreProvider storage={createMemoryStorage()}>
        <button type="button">外のボタン</button>
        <SettingsBar />
      </StoreProvider>,
    );
    const toggle = screen.getByRole('button', { name: '設定' });
    act(() => toggle.click());
    const panel = screen.getByRole('dialog', { name: '設定' });
    expect(panel.getAttribute('aria-modal')).toBe('true');

    const first = document.activeElement as HTMLElement;
    expect(panel.contains(first)).toBe(true);
    const close = within(panel).getByRole('button', { name: '閉じる' });

    // 最後の要素で Tab を押すと先頭へ
    close.focus();
    fireEvent.keyDown(close, { key: 'Tab' });
    expect(document.activeElement).toBe(first);

    // 先頭の要素で Shift+Tab を押すと最後へ
    fireEvent.keyDown(first, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(close);

    // 背景の要素へフォーカスが移ったら、ドロワーの中へ戻す
    act(() => screen.getByRole('button', { name: '外のボタン' }).focus());
    expect(panel.contains(document.activeElement)).toBe(true);
  });

  it('ドロワーから開いた復元の確認ダイアログは、Escape でダイアログだけを閉じ、フォーカスをドロワー内の操作元へ戻す', () => {
    render(
      <StoreProvider storage={createMemoryStorage()}>
        <SettingsBar />
        <ConfirmImportDialog />
      </StoreProvider>,
    );
    const toggle = screen.getByRole('button', { name: '設定' });
    act(() => toggle.click());
    const panel = screen.getByRole('dialog', { name: '設定' });

    fireEvent.change(within(panel).getByRole('textbox', { name: 'バックアップコード' }), {
      target: { value: encodeBackupCode(defaultState()) },
    });
    const restore = within(panel).getByRole('button', { name: 'コードから復元' });
    act(() => restore.focus());
    act(() => restore.click());

    // 確認ダイアログにフォーカスが移り、ドロワーは引き戻さない
    const confirm = screen.getByRole('dialog', { name: /から復元しますか/ });
    expect(confirm.contains(document.activeElement)).toBe(true);

    act(() => {
      fireEvent.keyDown(window, { key: 'Escape' });
    });
    expect(screen.queryByRole('dialog', { name: /から復元しますか/ })).toBeNull();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(restore);

    // もう一度 Escape を押すと、ドロワーが閉じる
    act(() => {
      fireEvent.keyDown(window, { key: 'Escape' });
    });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(toggle);
  });

  it('操作元にフォーカスがないまま確認ダイアログを開いて閉じても、フォーカスをドロワーの中へ戻す', () => {
    render(
      <StoreProvider storage={createMemoryStorage()}>
        <SettingsBar />
        <ConfirmImportDialog />
      </StoreProvider>,
    );
    const toggle = screen.getByRole('button', { name: '設定' });
    act(() => toggle.click());
    const panel = screen.getByRole('dialog', { name: '設定' });

    fireEvent.change(within(panel).getByRole('textbox', { name: 'バックアップコード' }), {
      target: { value: encodeBackupCode(defaultState()) },
    });
    // ポインタでのクリックでボタンにフォーカスが移らないブラウザを再現する（ダイアログは body を操作元として覚える）
    act(() => (document.activeElement as HTMLElement).blur());
    expect(document.activeElement).toBe(document.body);
    act(() => within(panel).getByRole('button', { name: 'コードから復元' }).click());
    expect(screen.getByRole('dialog', { name: /から復元しますか/ })).toBeTruthy();

    act(() => {
      fireEvent.keyDown(window, { key: 'Escape' });
    });
    expect(screen.queryByRole('dialog', { name: /から復元しますか/ })).toBeNull();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).not.toBe(document.body);
    expect(panel.contains(document.activeElement)).toBe(true);
  });

  it('SR と SSR のルールを別々に設定でき、ティアの境界はティア別のときだけ表示する', () => {
    const toggle = renderBar();
    act(() => toggle.click());
    const sr = within(screen.getByRole('group', { name: 'SR の贈り物' }));
    const ssr = within(screen.getByRole('group', { name: 'SSR の贈り物' }));
    expect(sr.queryByRole('combobox', { name: '好感度重視にするティア' })).toBeNull();

    fireEvent.click(sr.getByRole('radio', { name: 'ティア別' }));
    expect(sr.getByRole('combobox', { name: '好感度重視にするティア' })).toBeTruthy();
    expect(ssr.queryByRole('combobox', { name: '好感度重視にするティア' })).toBeNull();
    expect((ssr.getByRole('radio', { name: '好感度重視' }) as HTMLInputElement).checked).toBe(true);

    // SSR だけにある項目と、通常の SSR の好感度を併記したしきい値
    expect(ssr.getByRole('combobox', { name: 'SSR の扱い' })).toBeTruthy();
    expect(ssr.getByRole('option', { name: '効果大以上（+180）' })).toBeTruthy();
    expect(sr.getByRole('option', { name: '効果大以上（+60）' })).toBeTruthy();
  });
});
