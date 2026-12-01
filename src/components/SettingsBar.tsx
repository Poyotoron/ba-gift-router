// 常時表示の設定バー（幅 768px 未満ではドロワーに折りたたむ）

import { useEffect, useId, useState } from 'react';
import { STRATEGY_LABELS, type Strategy } from '../domain/routing.ts';
import { THRESHOLD_LABELS, type KeepThreshold, type SsrPolicy } from '../domain/tailorMade.ts';
import { useStore } from '../state/store.ts';
import { BackupPanel } from './BackupPanel.tsx';

export const SSR_POLICY_LABELS: Record<SsrPolicy, string> = {
  keepAll: 'すべてキープ',
  classify: 'SR と同じく仕分け',
};

export function SettingsBar() {
  const { state, setSetting } = useStore();
  const settings = state.app.settings;
  const [open, setOpen] = useState(false);
  const drawerId = useId();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <div className="settings">
      <button
        type="button"
        className="settings__toggle btn"
        aria-expanded={open}
        aria-controls={drawerId}
        onClick={() => setOpen((v) => !v)}
      >
        設定
      </button>
      {open && <div className="settings__backdrop" onClick={() => setOpen(false)} aria-hidden="true" />}
      <div id={drawerId} className={`settings__panel${open ? ' is-open' : ''}`} aria-label="設定">
        <div className="settings__fields">
          <label className="field">
            <span className="field__label">キープのしきい値</span>
            <select value={settings.keepThreshold} onChange={(e) => setSetting('keepThreshold', e.target.value as KeepThreshold)}>
              {(Object.keys(THRESHOLD_LABELS) as KeepThreshold[]).map((k) => (
                <option key={k} value={k}>
                  {THRESHOLD_LABELS[k]}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="field__label">配布方針</span>
            <select value={settings.strategy} onChange={(e) => setSetting('strategy', e.target.value as Strategy)}>
              {(Object.keys(STRATEGY_LABELS) as Strategy[]).map((k) => (
                <option key={k} value={k}>
                  {STRATEGY_LABELS[k]}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="field__label">SSR の扱い</span>
            <select value={settings.ssrPolicy} onChange={(e) => setSetting('ssrPolicy', e.target.value as SsrPolicy)}>
              {(Object.keys(SSR_POLICY_LABELS) as SsrPolicy[]).map((k) => (
                <option key={k} value={k}>
                  {SSR_POLICY_LABELS[k]}
                </option>
              ))}
            </select>
          </label>
          <label className="toggle">
            <input
              type="checkbox"
              checked={settings.showUnreleased}
              onChange={(e) => setSetting('showUnreleased', e.target.checked)}
            />
            <span>未実装の生徒も表示</span>
          </label>
        </div>
        <BackupPanel />
        <button type="button" className="settings__close btn btn--small" onClick={() => setOpen(false)}>
          閉じる
        </button>
      </div>
    </div>
  );
}
