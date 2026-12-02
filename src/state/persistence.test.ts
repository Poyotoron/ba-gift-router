// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { defaultPreserved, defaultState, type AppState } from './migrate.ts';
import {
  backupCorrupt,
  BACKUP_PREFIX,
  createMemoryStorage,
  createSaver,
  emptyGuard,
  getBrowserStorage,
  guardedSave,
  listBackups,
  loadState,
  PREV_KEY,
  saveState,
  snapshotPrev,
  STORAGE_KEY,
  subscribeStorage,
  type StorageLike,
} from './persistence.ts';

function spyStorage(initial: Record<string, string> = {}) {
  const storage = createMemoryStorage();
  for (const [k, v] of Object.entries(initial)) storage.setItem(k, v);
  const setItem = vi.spyOn(storage, 'setItem');
  const removeItem = vi.spyOn(storage, 'removeItem');
  return { storage, setItem, removeItem };
}

const stored = JSON.stringify({
  app: 'ba-gift-router',
  schemaVersion: 2,
  savedAt: '2026-01-01T00:00:00.000Z',
  tiers: { top: [10000], high: [], mid: [], low: [] },
  settings: {
    sr: { strategy: 'favorFirst', tierSplitBoundary: 'high', keepThreshold: 'mid' },
    ssr: { strategy: 'favorFirst', tierSplitBoundary: 'high', keepThreshold: 'mid', policy: 'keepAll' },
    giftSort: 'id',
    studentSort: 'defaultOrder',
    activeTab: 'tailor',
  },
});

const edited: AppState = { ...defaultState(), tiers: { top: [1], high: [], mid: [], low: [] } };

/** 指定したキーへの書き込みだけを失敗させる */
function failingOn(storage: StorageLike, predicate: (key: string) => boolean) {
  const original = storage.setItem.bind(storage);
  vi.spyOn(storage, 'setItem').mockImplementation((key: string, value: string) => {
    if (predicate(key)) throw new Error('QuotaExceededError');
    original(key, value);
  });
}

describe('loadState', () => {
  it('読み込みだけでは書き込まない', () => {
    const { storage, setItem, removeItem } = spyStorage({ [STORAGE_KEY]: stored });
    const result = loadState(storage);
    expect(result.state.tiers.top).toEqual([10000]);
    expect(result.state.settings.activeTab).toBe('tailor');
    expect(result.guard).toEqual(emptyGuard());
    expect(setItem).not.toHaveBeenCalled();
    expect(removeItem).not.toHaveBeenCalled();
  });

  it('バージョン 1 の保存データは、schemaVersion がなくても移行し、上書き前に :prev へ退避する', () => {
    const v1 = { tiers: { top: [1] }, settings: { keepThreshold: 'xl', showUnreleased: true } };
    for (const raw of [v1, { ...v1, schemaVersion: 1 }]) {
      const { storage, setItem } = spyStorage({ [STORAGE_KEY]: JSON.stringify(raw) });
      const result = loadState(storage);
      expect(result.guard).toEqual({ corruptRaw: null, snapshotPrev: true });
      expect(result.state.settings.sr.keepThreshold).toBe('xl');
      expect(result.warnings).toEqual([]);
      expect(setItem).not.toHaveBeenCalled();
    }
    expect(loadState(spyStorage({ [STORAGE_KEY]: stored }).storage).guard.snapshotPrev).toBe(false);
  });

  it('schemaVersion が文字列や小数でも移行したデータとして扱い、上書きの前に元の生データを :prev へ退避する', () => {
    for (const schemaVersion of ['1', 2.5]) {
      const raw = JSON.stringify({ schemaVersion, tiers: { top: [1] }, settings: { keepThreshold: 'xl' } });
      const storage = createMemoryStorage();
      storage.setItem(STORAGE_KEY, raw);
      const loaded = loadState(storage);
      expect(loaded.migrated).toBe(true);
      expect(loaded.guard).toEqual({ corruptRaw: null, snapshotPrev: true });
      expect(loaded.state.settings.sr.keepThreshold).toBe('xl');

      const result = guardedSave(storage, loaded.guard, loaded.state, loaded.preserved);
      expect(result.ok).toBe(true);
      expect(storage.getItem(PREV_KEY)).toBe(raw);
      expect(JSON.parse(storage.getItem(STORAGE_KEY)!).schemaVersion).toBe(2);
    }
  });

  it('保存データがなければ既定の状態で、何も書き込まない', () => {
    const { storage, setItem } = spyStorage();
    expect(loadState(storage).state).toEqual(defaultState());
    expect(setItem).not.toHaveBeenCalled();
  });

  it('JSON として壊れていても書き込まず、生の文字列をメモリに持って既定の状態で起動する', () => {
    const { storage, setItem, removeItem } = spyStorage({ [STORAGE_KEY]: '{"tiers":' });
    const result = loadState(storage);
    expect(result.state).toEqual(defaultState());
    expect(result.guard).toEqual({ corruptRaw: '{"tiers":', snapshotPrev: false });
    expect(setItem).not.toHaveBeenCalled();
    expect(removeItem).not.toHaveBeenCalled();
    expect(storage.getItem(STORAGE_KEY)).toBe('{"tiers":');
  });

  it('localStorage が使えなければインメモリ動作にする', () => {
    const throwing: StorageLike = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('SecurityError');
      },
      removeItem: () => undefined,
      key: () => null,
      length: 0,
    };
    const result = loadState(throwing);
    expect(result.storageAvailable).toBe(false);
    expect(result.state).toEqual(defaultState());
    expect(loadState(null).storageAvailable).toBe(false);
  });

  it('localStorage へのアクセスで例外が出る環境では null を返す', () => {
    const spy = vi.spyOn(globalThis, 'localStorage', 'get').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(getBrowserStorage()).toBeNull();
    spy.mockRestore();
  });

  it('__proto__ や constructor を含む保存データでも例外を出さず、プロトタイプを汚染しない', () => {
    const raw =
      '{"schemaVersion":1,"__proto__":{"polluted":true},"constructor":1,"toString":2,' +
      '"tiers":{"top":[1],"__proto__":{"x":1}},' +
      '"settings":{"keepThreshold":"xl","constructor":"c","toString":"t","__proto__":{"polluted":true},"hasOwnProperty":0}}';
    const storage = createMemoryStorage();
    storage.setItem(STORAGE_KEY, raw);
    const result = loadState(storage);
    expect(result.state.tiers.top).toEqual([1]);
    expect(result.state.settings.sr.keepThreshold).toBe('xl');
    expect(Object.keys(result.preserved.extraTop).sort()).toEqual(['__proto__', 'constructor', 'toString']);
    expect(Object.keys(result.preserved.extraSettings).sort()).toEqual(['__proto__', 'constructor', 'hasOwnProperty', 'toString']);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();

    // 書き戻しても未知のキーが残り、読み直しても同じ内容になる
    expect(saveState(storage, result.state, result.preserved)).toBe(true);
    const written = storage.getItem(STORAGE_KEY)!;
    expect(written).toContain('"__proto__":{"polluted":true}');
    const again = loadState(storage);
    expect(Object.keys(again.preserved.extraSettings).sort()).toEqual(Object.keys(result.preserved.extraSettings).sort());
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});

describe('guardedSave', () => {
  it('壊れた元データは最初の上書きの直前に退避し、2 回目以降は退避しない', () => {
    const storage = createMemoryStorage();
    storage.setItem(STORAGE_KEY, 'broken');
    const loaded = loadState(storage);
    const first = guardedSave(storage, loaded.guard, edited, defaultPreserved(), new Date('2026-03-01T00:00:00.000Z'));
    expect(first.ok).toBe(true);
    expect(storage.getItem(`${BACKUP_PREFIX}2026-03-01T00:00:00.000Z`)).toBe('broken');
    expect(JSON.parse(storage.getItem(STORAGE_KEY)!).tiers.top).toEqual([1]);
    expect(first.guard).toEqual(emptyGuard());

    guardedSave(storage, first.guard, edited, defaultPreserved(), new Date('2026-03-02T00:00:00.000Z'));
    expect(listBackups(storage)).toHaveLength(1);
  });

  it('退避に失敗したら元のキーを上書きしない', () => {
    const storage = createMemoryStorage();
    storage.setItem(STORAGE_KEY, 'broken');
    const loaded = loadState(storage);
    failingOn(storage, (key) => key.startsWith(BACKUP_PREFIX));
    const result = guardedSave(storage, loaded.guard, edited, defaultPreserved());
    expect(result).toMatchObject({ ok: false, reason: 'backup-failed' });
    expect(result.guard.corruptRaw).toBe('broken');
    expect(storage.getItem(STORAGE_KEY)).toBe('broken');
  });

  it(':prev のスナップショットに失敗したら元のキーを上書きしない', () => {
    const storage = createMemoryStorage();
    storage.setItem(STORAGE_KEY, stored);
    failingOn(storage, (key) => key === PREV_KEY);
    const result = guardedSave(storage, { corruptRaw: null, snapshotPrev: true }, edited, defaultPreserved());
    expect(result).toMatchObject({ ok: false, reason: 'backup-failed' });
    expect(storage.getItem(STORAGE_KEY)).toBe(stored);
  });

  it('本体が破損しているときは :prev に写さず、本体の書き込みに失敗しても :prev はそのまま', () => {
    const storage = createMemoryStorage();
    const prev = JSON.stringify({ schemaVersion: 1, tiers: { top: [9] } });
    storage.setItem(STORAGE_KEY, '{broken');
    storage.setItem(PREV_KEY, prev);
    failingOn(storage, (key) => key === STORAGE_KEY);
    const result = guardedSave(storage, { corruptRaw: '{broken', snapshotPrev: true }, edited, defaultPreserved());
    expect(result).toMatchObject({ ok: false, reason: 'write-failed' });
    expect(storage.getItem(PREV_KEY)).toBe(prev);
    expect(listBackups(storage).map((k) => storage.getItem(k))).toEqual(['{broken']);
    expect(result.guard).toEqual(emptyGuard());
  });

  it(':prev を作ってから上書きする', () => {
    const storage = createMemoryStorage();
    storage.setItem(STORAGE_KEY, stored);
    const result = guardedSave(storage, { corruptRaw: null, snapshotPrev: true }, edited, defaultPreserved());
    expect(result.ok).toBe(true);
    expect(storage.getItem(PREV_KEY)).toBe(stored);
    expect(JSON.parse(storage.getItem(STORAGE_KEY)!).tiers.top).toEqual([1]);
  });

  it('本体の書き込みに失敗したら write-failed', () => {
    const storage = createMemoryStorage();
    failingOn(storage, (key) => key === STORAGE_KEY);
    expect(guardedSave(storage, emptyGuard(), edited, defaultPreserved())).toMatchObject({ ok: false, reason: 'write-failed' });
  });

  it('退避は最新 3 件だけを残す', () => {
    const storage = createMemoryStorage();
    for (let day = 1; day <= 5; day += 1) {
      storage.setItem(STORAGE_KEY, `broken-${day}`);
      const loaded = loadState(storage);
      guardedSave(storage, loaded.guard, edited, defaultPreserved(), new Date(`2026-03-0${day}T00:00:00.000Z`));
    }
    const backups = listBackups(storage);
    expect(backups.map((k) => storage.getItem(k))).toEqual(['broken-5', 'broken-4', 'broken-3']);
  });

  it('時計が巻き戻っていて今回の退避が既存の 3 件より古く並んでも、今回の退避は消さない', () => {
    const storage = createMemoryStorage();
    for (const day of ['05', '06', '07']) storage.setItem(`${BACKUP_PREFIX}2026-03-${day}T00:00:00.000Z`, `old-${day}`);
    const key = backupCorrupt(storage, 'latest-raw', new Date('2026-01-01T00:00:00.000Z'));
    expect(key).toBe(`${BACKUP_PREFIX}2026-01-01T00:00:00.000Z`);
    expect(storage.getItem(key!)).toBe('latest-raw');
    // ほかの退避は新しいものから 2 件だけ残り、合計 3 件になる
    expect(listBackups(storage).map((k) => storage.getItem(k)).sort()).toEqual(['latest-raw', 'old-06', 'old-07']);
  });

  it('整理のあとで今回の退避が読み返せなければ失敗として扱う', () => {
    const storage = createMemoryStorage();
    const original = storage.removeItem.bind(storage);
    // 古い退避の削除に便乗して今回の退避まで消えてしまう環境を模す
    vi.spyOn(storage, 'removeItem').mockImplementation((k: string) => {
      original(k);
      for (const backup of listBackups(storage)) original(backup);
    });
    for (const day of ['05', '06', '07']) storage.setItem(`${BACKUP_PREFIX}2026-03-${day}T00:00:00.000Z`, `old-${day}`);
    expect(backupCorrupt(storage, 'raw', new Date('2026-03-08T00:00:00.000Z'))).toBeNull();
  });

  it(':prev に読める退避があれば、破損時の読み込み結果に含める', () => {
    const storage = createMemoryStorage();
    storage.setItem(STORAGE_KEY, '{broken');
    expect(loadState(storage).prevRestore).toBeNull();
    storage.setItem(PREV_KEY, JSON.stringify({ schemaVersion: 1, tiers: { top: [3] } }));
    expect(loadState(storage).prevRestore?.state.tiers.top).toEqual([3]);
    storage.setItem(PREV_KEY, 'also broken');
    expect(loadState(storage).prevRestore).toBeNull();
  });
});

describe('saveState', () => {
  it('容量超過などで書けなければ false を返す', () => {
    const storage = createMemoryStorage();
    vi.spyOn(storage, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    expect(saveState(storage, defaultState(), defaultPreserved())).toBe(false);
  });

  it('保存形式', () => {
    const storage = createMemoryStorage();
    expect(saveState(storage, defaultState(), defaultPreserved(), new Date('2026-04-01T00:00:00.000Z'))).toBe(true);
    expect(JSON.parse(storage.getItem(STORAGE_KEY)!)).toEqual({
      app: 'ba-gift-router',
      schemaVersion: 2,
      savedAt: '2026-04-01T00:00:00.000Z',
      tiers: { top: [], high: [], mid: [], low: [] },
      settings: {
        sr: { strategy: 'favorFirst', tierSplitBoundary: 'high', keepThreshold: 'large' },
        ssr: { strategy: 'favorFirst', tierSplitBoundary: 'high', keepThreshold: 'large', policy: 'keepAll' },
        giftSort: 'id',
        studentSort: 'defaultOrder',
        activeTab: 'oshi',
      },
    });
  });
});

describe(':prev スナップショット', () => {
  it('現在の生データを 1 スロットに退避する。保存データがなければ何もせず成功とする', () => {
    const storage = createMemoryStorage();
    expect(snapshotPrev(storage)).toBe(true);
    expect(storage.getItem(PREV_KEY)).toBeNull();
    storage.setItem(STORAGE_KEY, 'first');
    snapshotPrev(storage);
    storage.setItem(STORAGE_KEY, 'second');
    expect(snapshotPrev(storage)).toBe(true);
    expect(storage.getItem(PREV_KEY)).toBe('second');
  });
});

describe('createSaver', () => {
  it('約 300ms のデバウンスで最後の状態だけを保存する', () => {
    vi.useFakeTimers();
    const save = vi.fn();
    const saver = createSaver(save, 300);
    const a = defaultState();
    saver.schedule(a);
    vi.advanceTimersByTime(200);
    saver.schedule(edited);
    vi.advanceTimersByTime(299);
    expect(save).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith(edited);
    vi.useRealTimers();
  });
});

describe('subscribeStorage', () => {
  it('別タブでの変更（storage イベント）を反映する', () => {
    const onChange = vi.fn();
    const unsubscribe = subscribeStorage(window, onChange);
    window.dispatchEvent(new StorageEvent('storage', { key: 'other', newValue: stored }));
    window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY, newValue: '{broken' }));
    expect(onChange).not.toHaveBeenCalled();
    window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY, newValue: stored }));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0]![0].state.tiers.top).toEqual([10000]);
    unsubscribe();
    window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY, newValue: stored }));
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('読めない値が書き込まれたときは、生の文字列を onCorrupt に渡す', () => {
    const onChange = vi.fn();
    const onCorrupt = vi.fn();
    const unsubscribe = subscribeStorage(window, onChange, onCorrupt);
    window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY, newValue: '{broken' }));
    window.dispatchEvent(new StorageEvent('storage', { key: 'other', newValue: '{broken' }));
    window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY, newValue: null }));
    expect(onCorrupt).toHaveBeenCalledTimes(1);
    expect(onCorrupt).toHaveBeenCalledWith('{broken');
    expect(onChange).not.toHaveBeenCalled();
    unsubscribe();
  });
});
