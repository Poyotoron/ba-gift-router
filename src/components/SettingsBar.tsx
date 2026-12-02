// 設定ボタンとドロワー（すべての画面幅で共通）
// 幅 1024px 以上では、ヘッダに現在のルールの要約も表示する

import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { THRESHOLD_LABELS, THRESHOLD_LEVEL, type KeepThreshold } from '../domain/oshiFavor.ts';
import {
  ruleText,
  STRATEGY_LABELS,
  TIER_SPLIT_BOUNDARIES,
  TIER_SPLIT_LABELS,
  type Strategy,
  type TierSplitBoundary,
} from '../domain/routing.ts';
import { SSR_POLICY_LABELS, ssrRuleText, type SsrPolicy } from '../domain/tailorMade.ts';
import type { RuleKey } from '../state/migrate.ts';
import { useStore } from '../state/store.ts';
import { BackupPanel } from './BackupPanel.tsx';

const KEEP_THRESHOLDS = Object.keys(THRESHOLD_LABELS) as KeepThreshold[];
const STRATEGIES = Object.keys(STRATEGY_LABELS) as Strategy[];
const SSR_POLICIES = Object.keys(SSR_POLICY_LABELS) as SsrPolicy[];

/** 反応段階「普通」での好感度（SR と通常の SSR） */
const BASE_FAVOR: Record<RuleKey, number> = { sr: 20, ssr: 60 };

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary';

/** フォーカスできる要素（hidden の要素と、閉じた details の中身は除く） */
function focusableIn(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => {
    if (el.hidden) return false;
    const closed = el.closest('details:not([open])');
    return closed === null || (el.tagName === 'SUMMARY' && el.parentElement === closed);
  });
}

function RuleFields({ rarity }: { rarity: RuleKey }) {
  const { state, setRule } = useStore();
  const rule = state.app.settings[rarity];
  const ssrPolicy = state.app.settings.ssr.policy;
  const id = useId();
  const base = BASE_FAVOR[rarity];

  return (
    <fieldset className="rule">
      <legend className="rule__legend">{rarity === 'sr' ? 'SR の贈り物' : 'SSR の贈り物'}</legend>
      {rarity === 'ssr' && (
        <label className="field">
          <span className="field__label">SSR の扱い</span>
          <select value={ssrPolicy} onChange={(e) => setRule('ssr', 'policy', e.target.value as SsrPolicy)}>
            {SSR_POLICIES.map((k) => (
              <option key={k} value={k}>
                {SSR_POLICY_LABELS[k]}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="field">
        <span className="field__label">キープ・配布のしきい値</span>
        <select value={rule.keepThreshold} onChange={(e) => setRule(rarity, 'keepThreshold', e.target.value as KeepThreshold)}>
          {KEEP_THRESHOLDS.map((k) => (
            <option key={k} value={k}>
              {THRESHOLD_LABELS[k]}（+{base * (THRESHOLD_LEVEL[k] + 1)}）
            </option>
          ))}
        </select>
      </label>
      <fieldset className="rule__strategy">
        <legend className="field__label">配布方針</legend>
        <div className="rule__radios">
          {STRATEGIES.map((k) => (
            <label key={k} className="rule__radio">
              <input
                type="radio"
                name={`${id}-strategy`}
                value={k}
                checked={rule.strategy === k}
                onChange={() => setRule(rarity, 'strategy', k)}
              />
              <span>{STRATEGY_LABELS[k]}</span>
            </label>
          ))}
        </div>
      </fieldset>
      {rule.strategy === 'tierSplit' && (
        <label className="field">
          <span className="field__label">好感度重視にするティア</span>
          <select
            value={rule.tierSplitBoundary}
            onChange={(e) => setRule(rarity, 'tierSplitBoundary', e.target.value as TierSplitBoundary)}
          >
            {TIER_SPLIT_BOUNDARIES.map((k) => (
              <option key={k} value={k}>
                {TIER_SPLIT_LABELS[k]}
              </option>
            ))}
          </select>
        </label>
      )}
      {rarity === 'ssr' && (
        <p className="rule__note">
          好感度は通常の SSR の値です（ExpValue が 20 の SSR では 1/3 になります）。
          「すべてキープ」でも、しきい値は配布一覧の配布先を決めるのに使います。
        </p>
      )}
    </fieldset>
  );
}

export function SettingsBar() {
  const { state } = useStore();
  const { sr, ssr } = state.app.settings;
  const [open, setOpen] = useState(false);
  const drawerId = useId();
  const toggleRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const wasOpen = useRef(false);

  // 復元の確認ダイアログが開いているあいだは、フォーカスと Escape をダイアログに任せる
  const importPending = state.pendingImport !== null;
  const importOpen = useRef(false);
  importOpen.current = importPending;

  // ドロワーを開いたまま確認ダイアログが閉じたとき、フォーカスがドロワーの外（body など）に
  // 残っていれば、ドロワーの先頭のコントロールへ戻す。ダイアログ側の復元が先に済んでいれば何もしない
  const wasImportPending = useRef(importPending);
  useEffect(() => {
    if (wasImportPending.current && !importPending && open) {
      const panel = panelRef.current;
      if (panel && !panel.contains(document.activeElement)) focusableIn(panel)[0]?.focus();
    }
    wasImportPending.current = importPending;
  }, [importPending, open]);

  // 開いたら先頭のコントロールへ、閉じたら「設定」ボタンへフォーカスを移す
  useEffect(() => {
    if (open) {
      if (panelRef.current) focusableIn(panelRef.current)[0]?.focus();
    } else if (wasOpen.current) {
      toggleRef.current?.focus();
    }
    wasOpen.current = open;
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || importOpen.current || e.defaultPrevented) return;
      setOpen(false);
    };
    // ドロワーの外へフォーカスが移ったら、ドロワーの中へ戻す
    const onFocusIn = (e: FocusEvent) => {
      const panel = panelRef.current;
      if (importOpen.current || !panel || !(e.target instanceof Node) || panel.contains(e.target)) return;
      focusableIn(panel)[0]?.focus();
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('focusin', onFocusIn);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('focusin', onFocusIn);
    };
  }, [open]);

  // Tab / Shift+Tab はドロワーの中を循環させる
  const onPanelKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const panel = panelRef.current;
    if (e.key !== 'Tab' || !open || importOpen.current || !panel) return;
    const items = focusableIn(panel);
    if (items.length === 0) return;
    const first = items[0]!;
    const last = items[items.length - 1]!;
    const active = document.activeElement;
    if (e.shiftKey && (active === first || !panel.contains(active))) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (active === last || !panel.contains(active))) {
      e.preventDefault();
      first.focus();
    }
  };

  return (
    <div className="settings">
      <p className="settings__summary">
        <span>SR {ruleText(sr)}</span>
        <span>SSR {ssrRuleText(ssr)}</span>
      </p>
      <button
        ref={toggleRef}
        type="button"
        className="settings__toggle btn"
        aria-expanded={open}
        aria-controls={drawerId}
        onClick={() => setOpen((v) => !v)}
      >
        設定
      </button>
      {open && <div className="settings__backdrop" onClick={() => setOpen(false)} aria-hidden="true" />}
      <div
        ref={panelRef}
        id={drawerId}
        className={`settings__panel${open ? ' is-open' : ''}`}
        role="dialog"
        aria-label="設定"
        aria-modal={open ? true : undefined}
        inert={!open}
        onKeyDown={onPanelKeyDown}
      >
        <RuleFields rarity="sr" />
        <RuleFields rarity="ssr" />
        <BackupPanel />
        <button type="button" className="settings__close btn btn--small" onClick={() => setOpen(false)}>
          閉じる
        </button>
      </div>
    </div>
  );
}
