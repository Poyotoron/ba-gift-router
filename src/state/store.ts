// アプリ全体の状態（React Context と Reducer）と永続化の配線

import { createContext, createElement, useContext, useEffect, useMemo, useReducer, useRef, type ReactNode } from 'react';
import { findStudent, moveStudent, type Tier } from '../domain/priority.ts';
import { clearRestoreHash, decodeBackupCode, readRestoreHash } from './backupCode.ts';
import type { AppState, MigrateResult, Preserved, RuleKey, Settings } from './migrate.ts';
import {
  createSaver,
  getBrowserStorage,
  guardedSave,
  loadState,
  subscribeStorage,
  type StorageLike,
  type WriteGuard,
} from './persistence.ts';

export type ImportSource = 'file' | 'code' | 'hash' | 'prev';

export interface PendingImport {
  source: ImportSource;
  result: MigrateResult;
}

export interface Notice {
  id: number;
  kind: 'info' | 'warning';
  message: string;
  /** 読み込めなかった保存データの生の文字列（ダウンロード・コピー用） */
  corruptRaw?: string;
  /** 直前のバックアップ（:prev）から復元するときの内容 */
  prevRestore?: MigrateResult;
}

export interface StoreState {
  app: AppState;
  preserved: Preserved;
  /** ユーザーが編集するたびに増える */
  revision: number;
  /** まだ保存していないローカルの編集があるか。別タブからの反映や保存の完了で false に戻る */
  dirty: boolean;
  /** tiers が変わるたびに増える（ローカルの編集でも別タブからの反映でも） */
  tiersVersion: number;
  storageMode: 'local' | 'memory';
  notices: Notice[];
  pendingImport: PendingImport | null;
}

export type Action =
  | { type: 'edit'; update: (state: AppState) => AppState }
  /** 推しの移動。expectedTiersVersion が現在と違えば、古い前提の操作として無視する */
  | { type: 'moveOshi'; id: number; tier: Tier; index: number; expectedTiersVersion?: number }
  /** 別タブでの変更の反映（storage イベント） */
  | { type: 'storageSync'; result: MigrateResult }
  | { type: 'saved'; revision: number }
  | { type: 'requestImport'; source: ImportSource; result: MigrateResult }
  | { type: 'applyImport' }
  | { type: 'cancelImport' }
  | { type: 'storageFailed'; message: string }
  | { type: 'notify'; notice: Omit<Notice, 'id'> }
  | { type: 'dismissNotice'; id: number };

const MEMORY_MODE_MESSAGE = 'ブラウザに保存できないため、このタブを閉じると設定は失われます。';
const BACKUP_FAILED_MESSAGE =
  '元の保存データを退避できなかったため、上書きせずに保存を止めました。このタブを閉じると、ここでの変更は失われます。';

let noticeSeq = 0;
function makeNotice(notice: Omit<Notice, 'id'>): Notice {
  noticeSeq += 1;
  return { ...notice, id: noticeSeq };
}

/** ローカルの編集を反映する（保存が必要な状態にする） */
function applyLocal(state: StoreState, app: AppState): StoreState {
  if (app === state.app) return state;
  return {
    ...state,
    app,
    revision: state.revision + 1,
    dirty: true,
    tiersVersion: app.tiers === state.app.tiers ? state.tiersVersion : state.tiersVersion + 1,
  };
}

export function reducer(state: StoreState, action: Action): StoreState {
  switch (action.type) {
    case 'edit':
      return applyLocal(state, action.update(state.app));
    case 'moveOshi': {
      if (action.expectedTiersVersion !== undefined && action.expectedTiersVersion !== state.tiersVersion) return state;
      const pos = findStudent(state.app.tiers, action.id);
      if (!pos || (pos.tier === action.tier && pos.index === action.index)) return state;
      return applyLocal(state, { ...state.app, tiers: moveStudent(state.app.tiers, action.id, action.tier, action.index) });
    }
    case 'storageSync':
      // 別タブでの変更（後勝ち）。このタブの未保存の編集は捨て、書き戻さない
      return {
        ...state,
        app: action.result.state,
        preserved: action.result.preserved,
        dirty: false,
        tiersVersion: state.tiersVersion + 1,
      };
    case 'saved':
      return action.revision >= state.revision && state.dirty ? { ...state, dirty: false } : state;
    case 'requestImport':
      return { ...state, pendingImport: { source: action.source, result: action.result } };
    case 'applyImport': {
      if (!state.pendingImport) return state;
      const { result } = state.pendingImport;
      return {
        ...state,
        app: result.state,
        preserved: {
          ...result.preserved,
          schemaVersion: Math.max(result.preserved.schemaVersion, state.preserved.schemaVersion),
        },
        revision: state.revision + 1,
        dirty: true,
        tiersVersion: state.tiersVersion + 1,
        pendingImport: null,
      };
    }
    case 'cancelImport':
      return { ...state, pendingImport: null };
    case 'storageFailed':
      if (state.storageMode === 'memory') return state;
      return {
        ...state,
        storageMode: 'memory',
        dirty: false,
        notices: [...state.notices, makeNotice({ kind: 'warning', message: action.message })],
      };
    case 'notify':
      return { ...state, notices: [...state.notices, makeNotice(action.notice)] };
    case 'dismissNotice':
      return { ...state, notices: state.notices.filter((n) => n.id !== action.id) };
  }
}

export function initStore(storage: StorageLike | null): { state: StoreState; guard: WriteGuard } {
  const loaded = loadState(storage);
  const notices: Notice[] = [];
  if (!loaded.storageAvailable) {
    notices.push(makeNotice({ kind: 'warning', message: MEMORY_MODE_MESSAGE }));
  }
  if (loaded.guard.corruptRaw !== null) {
    notices.push(
      makeNotice({
        kind: 'warning',
        message:
          '保存データが破損していたため、初期状態で開始しました。元のデータは、次に保存するときに別のキーへ退避します。念のため手元にも保存できます。',
        corruptRaw: loaded.guard.corruptRaw,
        ...(loaded.prevRestore ? { prevRestore: loaded.prevRestore } : {}),
      }),
    );
  }
  return {
    state: {
      app: loaded.state,
      preserved: loaded.preserved,
      revision: 0,
      dirty: false,
      tiersVersion: 0,
      storageMode: loaded.storageAvailable ? 'local' : 'memory',
      notices,
      pendingImport: null,
    },
    guard: loaded.guard,
  };
}

export interface StoreApi {
  state: StoreState;
  dispatch: (action: Action) => void;
  edit: (update: (state: AppState) => AppState) => void;
  setSetting: <K extends keyof Settings>(key: K, value: Settings[K]) => void;
  /** SR / SSR のルールの 1 項目だけを変える */
  setRule: <R extends RuleKey, K extends keyof Settings[R]>(rarity: R, key: K, value: Settings[R][K]) => void;
  requestImport: (source: ImportSource, result: MigrateResult) => void;
  confirmImport: () => void;
  cancelImport: () => void;
}

const StoreContext = createContext<StoreApi | null>(null);

export function StoreProvider({
  children,
  storage: storageProp,
}: {
  children?: ReactNode;
  /** テスト用。省略時は localStorage を使う */
  storage?: StorageLike | null;
}) {
  const storageRef = useRef<StorageLike | null>(storageProp === undefined ? getBrowserStorage() : storageProp);
  const guardRef = useRef<WriteGuard | null>(null);
  const [state, dispatch] = useReducer(reducer, storageRef.current, (s) => {
    const init = initStore(s);
    guardRef.current = init.guard;
    return init.state;
  });
  const stateRef = useRef(state);
  stateRef.current = state;
  const persistRequested = useRef(false);

  const saver = useMemo(
    () =>
      createSaver((app) => {
        const storage = storageRef.current;
        if (!storage || !guardRef.current) return;
        const revision = stateRef.current.revision;
        const result = guardedSave(storage, guardRef.current, app, stateRef.current.preserved);
        guardRef.current = result.guard;
        if (!result.ok) {
          // 元データを守るため、以降は一切書き込まない
          storageRef.current = null;
          dispatch({
            type: 'storageFailed',
            message: result.reason === 'backup-failed' ? BACKUP_FAILED_MESSAGE : MEMORY_MODE_MESSAGE,
          });
          return;
        }
        dispatch({ type: 'saved', revision });
      }),
    [],
  );

  // 未保存のローカル編集があるときだけ保存を予約する。
  // 同じバッチで別タブの変更を受け取った場合は dirty が false になり、予約も取り消す
  useEffect(() => {
    if (!state.dirty) {
      saver.cancel();
      return;
    }
    saver.schedule(stateRef.current.app);
    if (!persistRequested.current) {
      persistRequested.current = true;
      // 永続ストレージをベストエフォートで要求する（未対応・拒否は無視）
      try {
        void globalThis.navigator?.storage?.persist?.().catch(() => undefined);
      } catch {
        // 何もしない
      }
    }
  }, [state.dirty, state.revision, saver]);

  useEffect(() => {
    const flush = () => saver.flush();
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      saver.flush();
    };
  }, [saver]);

  // 別タブでの変更を反映する（後勝ち）。予約中の保存は取り消す
  useEffect(() => {
    if (!storageRef.current) return;
    return subscribeStorage(
      window,
      (result) => {
        saver.cancel();
        // 本体の内容は別タブが書き込んだ値に置き換わった。古いバージョンのデータなら、次に上書きする前に
        // 移行前の生データを :prev へ退避する。現在のバージョンなら退避は不要（別タブが :prev を作った場合も上書きしない）
        if (guardRef.current) {
          guardRef.current = { ...guardRef.current, snapshotPrev: result.migrated, corruptRaw: null };
        }
        dispatch({ type: 'storageSync', result });
      },
      (raw) => {
        // 別タブが読めない値を書き込んだ。黙って上書きせず、次の保存の前に :backup: へ退避する
        if (guardRef.current) guardRef.current = { ...guardRef.current, corruptRaw: raw };
        dispatch({
          type: 'notify',
          notice: {
            kind: 'warning',
            message: '別のタブで保存データが破損しました。元のデータは、次に保存するときに別のキーへ退避します。',
            corruptRaw: raw,
          },
        });
      },
    );
  }, [saver]);

  // URL の #restore= は自動適用せず、確認ダイアログを出す
  useEffect(() => {
    const code = readRestoreHash(window.location.hash);
    if (code === null) return;
    const decoded = decodeBackupCode(code);
    if (decoded.ok) {
      dispatch({ type: 'requestImport', source: 'hash', result: decoded.result });
    } else {
      dispatch({ type: 'notify', notice: { kind: 'warning', message: `URL の復元コードを読み取れませんでした: ${decoded.error}` } });
      clearRestoreHash(window);
    }
  }, []);

  const api = useMemo<StoreApi>(() => {
    const finishImport = () => {
      if (stateRef.current.pendingImport?.source === 'hash') clearRestoreHash(window);
    };
    return {
      state,
      dispatch,
      edit: (update) => dispatch({ type: 'edit', update }),
      setSetting: (key, value) =>
        dispatch({ type: 'edit', update: (s) => (s.settings[key] === value ? s : { ...s, settings: { ...s.settings, [key]: value } }) }),
      setRule: (rarity, key, value) =>
        dispatch({
          type: 'edit',
          update: (s) =>
            s.settings[rarity][key] === value
              ? s
              : { ...s, settings: { ...s.settings, [rarity]: { ...s.settings[rarity], [key]: value } } },
        }),
      requestImport: (source, result) => dispatch({ type: 'requestImport', source, result }),
      confirmImport: () => {
        // 外部（JSON・コード・URL）から読み込むときは、上書きの直前に現在の保存データを :prev に退避する
        // （失敗したら上書きしない）。:prev からの復元では :prev 自体を書き換えない
        const source = stateRef.current.pendingImport?.source;
        if (guardRef.current && source !== undefined && source !== 'prev') {
          guardRef.current = { ...guardRef.current, snapshotPrev: true };
        }
        finishImport();
        dispatch({ type: 'applyImport' });
      },
      cancelImport: () => {
        finishImport();
        dispatch({ type: 'cancelImport' });
      },
    };
  }, [state]);

  return createElement(StoreContext.Provider, { value: api }, children);
}

export function useStore(): StoreApi {
  const api = useContext(StoreContext);
  if (!api) throw new Error('StoreProvider の外で useStore が呼ばれました');
  return api;
}
