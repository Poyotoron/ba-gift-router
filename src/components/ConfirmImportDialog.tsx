// 読み込み・復元の確認ダイアログ。確認なしには適用しない
// フォーカスはダイアログ内に閉じ込め、閉じたら開く前の要素に戻す

import { useEffect, useRef, type KeyboardEvent } from 'react';
import { STRATEGY_LABELS } from '../domain/routing.ts';
import { THRESHOLD_LABELS } from '../domain/tailorMade.ts';
import { countOshi } from '../state/migrate.ts';
import { useStore, type ImportSource } from '../state/store.ts';
import { SSR_POLICY_LABELS } from './SettingsBar.tsx';

const SOURCE_LABELS: Record<ImportSource, string> = {
  file: 'JSON ファイル',
  code: 'バックアップコード',
  hash: 'URL の復元コード',
  prev: '直前のバックアップ',
};

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

export function ConfirmImportDialog() {
  const { state, confirmImport, cancelImport } = useStore();
  const pending = state.pendingImport;
  const dialogRef = useRef<HTMLDivElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const isOpen = pending !== null;
  const cancelRef = useRef(cancelImport);
  cancelRef.current = cancelImport;

  // 開いたらダイアログ内にフォーカスを移し、閉じたら元の要素に戻す
  useEffect(() => {
    if (!isOpen) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    confirmRef.current?.focus();
    // フォーカスがダイアログの外（背景など）にあっても Escape で閉じられるよう、window で受け取る
    const onEscape = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        cancelRef.current();
      }
    };
    // ダイアログの外にフォーカスが移ったら、ダイアログ内に戻す
    const onFocusIn = (e: FocusEvent) => {
      const dialog = dialogRef.current;
      if (dialog && e.target instanceof Node && !dialog.contains(e.target)) confirmRef.current?.focus();
    };
    window.addEventListener('keydown', onEscape);
    document.addEventListener('focusin', onFocusIn);
    return () => {
      window.removeEventListener('keydown', onEscape);
      document.removeEventListener('focusin', onFocusIn);
      if (previous && previous.isConnected) previous.focus();
    };
  }, [isOpen]);

  if (!pending) return null;

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Tab' || !dialogRef.current) return;
    const items = [...dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
    if (items.length === 0) return;
    const first = items[0]!;
    const last = items[items.length - 1]!;
    const active = document.activeElement;
    if (e.shiftKey && (active === first || !dialogRef.current.contains(active))) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (active === last || !dialogRef.current.contains(active))) {
      e.preventDefault();
      first.focus();
    }
  };

  const { state: next, warnings } = pending.result;
  return (
    <div className="dialog-backdrop">
      <div
        ref={dialogRef}
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-title"
        onKeyDown={onKeyDown}
      >
        <h2 id="import-title" className="dialog__title">
          {SOURCE_LABELS[pending.source]}から復元しますか？
        </h2>
        <p>現在の推しと設定は、次の内容で上書きされます（上書き前の状態は 1 件だけ退避します）。</p>
        <dl className="dialog__preview">
          <dt>推しの人数</dt>
          <dd>{countOshi(next)} 人</dd>
          <dt>キープのしきい値</dt>
          <dd>{THRESHOLD_LABELS[next.settings.keepThreshold]}</dd>
          <dt>配布方針</dt>
          <dd>{STRATEGY_LABELS[next.settings.strategy]}</dd>
          <dt>SSR の扱い</dt>
          <dd>{SSR_POLICY_LABELS[next.settings.ssrPolicy]}</dd>
          <dt>未実装の生徒</dt>
          <dd>{next.settings.showUnreleased ? '表示する' : '表示しない'}</dd>
        </dl>
        {warnings.length > 0 && (
          <details className="dialog__warnings">
            <summary>読み込み時の注意（{warnings.length} 件）</summary>
            <ul>
              {warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          </details>
        )}
        <div className="dialog__actions">
          <button type="button" className="btn" onClick={cancelImport}>
            キャンセル
          </button>
          <button type="button" className="btn btn--primary" ref={confirmRef} onClick={confirmImport}>
            復元する
          </button>
        </div>
      </div>
    </div>
  );
}
