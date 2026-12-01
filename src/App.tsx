import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ConfirmImportDialog } from './components/ConfirmImportDialog.tsx';
import { Footer } from './components/Footer.tsx';
import { Notices } from './components/Notices.tsx';
import { PriorityBoard } from './components/PriorityBoard.tsx';
import { RoutingTable } from './components/RoutingTable.tsx';
import { SettingsBar } from './components/SettingsBar.tsx';
import { StudentPicker } from './components/StudentPicker.tsx';
import { TailorView } from './components/TailorView.tsx';
import { useDerived } from './components/useDerived.ts';
import { DatasetLoadError, loadDataset } from './data/loadDataset.ts';
import type { Dataset } from './data/types.ts';
import type { Tier } from './domain/priority.ts';
import type { ActiveTab } from './state/migrate.ts';
import { StoreProvider, useStore } from './state/store.ts';

type LoadState =
  | { status: 'loading' }
  | { status: 'ready'; dataset: Dataset }
  | { status: 'error'; message: string; missing: boolean };

const TABS: Array<{ id: ActiveTab; label: string }> = [
  { id: 'oshi', label: '推し設定' },
  { id: 'tailor', label: 'テイラーメイド仕分け' },
  { id: 'routing', label: '配布一覧' },
];

export default function App() {
  return (
    <StoreProvider>
      <Shell />
    </StoreProvider>
  );
}

function Shell() {
  const [load, setLoad] = useState<LoadState>({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;
    loadDataset()
      .then(({ dataset }) => {
        if (!cancelled) setLoad({ status: 'ready', dataset });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        const missing = error instanceof DatasetLoadError && error.missing;
        if (missing) {
          console.warn('[ba-gift-router] データセットがありません。`npm run sync` を実行してから開発サーバーを起動してください。');
        }
        // 読み込みに失敗しても保存データには触れない
        setLoad({ status: 'error', message: error instanceof Error ? error.message : String(error), missing });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const { state, setSetting } = useStore();
  const activeTab = state.app.settings.activeTab;

  return (
    <div className="app">
      <header className="header">
        <div className="header__inner">
          <h1 className="brand">
            <span className="brand__mark" aria-hidden="true" />
            BA Gift Router
            <span className="brand__sub">贈り物の振り分け</span>
          </h1>
          <SettingsBar />
        </div>
        <nav className="tabs" aria-label="画面の切替">
          <TabList active={activeTab} onSelect={(id) => setSetting('activeTab', id)} />
        </nav>
      </header>
      <Notices />
      <main id="tab-panel" className="main" role="tabpanel" aria-labelledby={`tab-${activeTab}`}>
        {load.status === 'loading' && <p className="loading">データを読み込んでいます…</p>}
        {load.status === 'error' && (
          <div className="error-box" role="alert">
            <h2>データを読み込めませんでした</h2>
            <p>{load.message}</p>
            {load.missing && (
              <p>
                開発環境では先に <code>npm run sync</code>（オフラインなら <code>npm run sync:offline</code>）を実行してください。
              </p>
            )}
            <p>保存済みの推しと設定はそのまま残っています。</p>
          </div>
        )}
        {load.status === 'ready' && <Content dataset={load.dataset} />}
      </main>
      <Footer generatedAt={load.status === 'ready' ? load.dataset.generatedAt : undefined} />
      <ConfirmImportDialog />
    </div>
  );
}

/**
 * WAI-ARIA のタブ。左右の矢印キーと Home / End で選択を移し、Tab キーでは選択中のタブにだけ止まる
 */
export function TabList({ active, onSelect }: { active: ActiveTab; onSelect: (id: ActiveTab) => void }) {
  const refs = useRef(new Map<ActiveTab, HTMLButtonElement>());
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const index = TABS.findIndex((t) => t.id === active);
    let next: number | null = null;
    if (e.key === 'ArrowRight') next = (index + 1) % TABS.length;
    else if (e.key === 'ArrowLeft') next = (index - 1 + TABS.length) % TABS.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = TABS.length - 1;
    if (next === null) return;
    e.preventDefault();
    const id = TABS[next]!.id;
    onSelect(id);
    refs.current.get(id)?.focus();
  };
  return (
    <div className="tabs__list" role="tablist" aria-label="画面の切替" onKeyDown={onKeyDown}>
      {TABS.map((tab) => (
        <button
          key={tab.id}
          ref={(el) => {
            if (el) refs.current.set(tab.id, el);
            else refs.current.delete(tab.id);
          }}
          type="button"
          role="tab"
          id={`tab-${tab.id}`}
          aria-selected={active === tab.id}
          aria-controls="tab-panel"
          tabIndex={active === tab.id ? 0 : -1}
          className="tab"
          onClick={() => onSelect(tab.id)}
        >
          <span className="tab__label">{tab.label}</span>
        </button>
      ))}
    </div>
  );
}

function Content({ dataset }: { dataset: Dataset }) {
  const { state, setSetting } = useStore();
  const derived = useDerived(dataset, state.app);
  const oshiTier = useMemo(() => new Map<number, Tier>(derived.resolved.map((r) => [r.id, r.tier])), [derived.resolved]);

  switch (state.app.settings.activeTab) {
    case 'oshi':
      return (
        <div className="oshi-layout">
          <StudentPicker students={dataset.students} oshiTier={oshiTier} />
          <PriorityBoard studentsById={derived.studentsById} />
        </div>
      );
    case 'tailor':
      return (
        <TailorView
          tailor={derived.tailor}
          settings={state.app.settings}
          studentsById={derived.studentsById}
          onGoToOshi={() => setSetting('activeTab', 'oshi')}
        />
      );
    case 'routing':
      return (
        <RoutingTable
          routes={derived.routes}
          settings={state.app.settings}
          studentsById={derived.studentsById}
          oshiById={derived.oshiById}
        />
      );
  }
}
