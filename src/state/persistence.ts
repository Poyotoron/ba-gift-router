// localStorage の読み書き、元データの保護、別タブとの同期
//
// - 起動時の読み込みでは localStorage に一切書き込まない（保存データが破損していても同じ）
// - 保存キーを初めて上書きする直前に、壊れた元データの退避や移行前のスナップショットを保存し、
//   それが成功したときだけ上書きする。退避に失敗したら上書きせず、インメモリ動作に切り替える

import { migrateState, toPersisted, type AppState, type MigrateResult, type Preserved } from './migrate.ts';

export const STORAGE_KEY = 'ba-gift-router:v1';
export const PREV_KEY = `${STORAGE_KEY}:prev`;
export const BACKUP_PREFIX = `${STORAGE_KEY}:backup:`;
export const MAX_BACKUPS = 3;

export type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

/** localStorage を取得する。使えない環境（プライベートモードの一部など）では null */
export function getBrowserStorage(): StorageLike | null {
  try {
    const storage = globalThis.localStorage;
    if (!storage) return null;
    // 読み取りだけで利用可否を確かめる（初期化時に書き込まない）
    storage.getItem(STORAGE_KEY);
    return storage;
  } catch {
    return null;
  }
}

/** 何も永続化しないインメモリのストレージ */
export function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, String(v));
    },
    removeItem: (k) => {
      map.delete(k);
    },
    key: (i) => [...map.keys()][i] ?? null,
    get length() {
      return map.size;
    },
  };
}

/** 保存キーを初めて上書きする前に済ませておくこと */
export interface WriteGuard {
  /** 読み込めなかった保存データの生の文字列（上書き前に :backup:<ISO> へ退避する） */
  corruptRaw: string | null;
  /** 上書き前に現在の保存データを :prev へ退避するか（マイグレーションを適用したとき） */
  snapshotPrev: boolean;
}

export function emptyGuard(): WriteGuard {
  return { corruptRaw: null, snapshotPrev: false };
}

export interface LoadResult extends MigrateResult {
  /** ストレージを読めなかった場合 false */
  storageAvailable: boolean;
  guard: WriteGuard;
  /** 保存データが破損していて、:prev に読める退避があるときの、その内容 */
  prevRestore: MigrateResult | null;
}

function listKeys(storage: StorageLike): string[] {
  const keys: string[] = [];
  for (let i = 0; i < storage.length; i += 1) {
    const key = storage.key(i);
    if (key !== null) keys.push(key);
  }
  return keys;
}

/** 退避済みバックアップのキー（新しい順） */
export function listBackups(storage: StorageLike): string[] {
  return listKeys(storage)
    .filter((k) => k.startsWith(BACKUP_PREFIX))
    .sort()
    .reverse();
}

/** 書き込んだ値を読み返して確かめる */
function writeVerified(storage: StorageLike, key: string, value: string): boolean {
  try {
    storage.setItem(key, value);
    return storage.getItem(key) === value;
  } catch {
    return false;
  }
}

/**
 * 生の文字列を :backup:<ISO> に退避し、ほかの退避は新しいものから MAX_BACKUPS - 1 件だけ残す。
 * 時計が巻き戻っていて新しいキーが既存のキーより古く並ぶ場合でも、今回の退避は必ず残す。
 * 整理を終えたあとに今回の退避を読み返し、残っていればそのキーを、なければ null を返す。
 */
export function backupCorrupt(storage: StorageLike, raw: string, now: Date): string | null {
  let key = `${BACKUP_PREFIX}${now.toISOString()}`;
  try {
    let n = 1;
    while (storage.getItem(key) !== null) {
      key = `${BACKUP_PREFIX}${now.toISOString()}-${n}`;
      n += 1;
    }
  } catch {
    return null;
  }
  if (!writeVerified(storage, key, raw)) return null;
  try {
    const others = listBackups(storage).filter((k) => k !== key);
    for (const old of others.slice(MAX_BACKUPS - 1)) storage.removeItem(old);
  } catch {
    // 古い退避を消せなくても、今回の退避が残っていれば成功とする
  }
  try {
    return storage.getItem(key) === raw ? key : null;
  } catch {
    return null;
  }
}

/** :prev に読める退避があれば、その内容を返す */
export function readPrevSnapshot(storage: StorageLike): MigrateResult | null {
  let raw: string | null;
  try {
    raw = storage.getItem(PREV_KEY);
  } catch {
    return null;
  }
  const parsed = parseStored(raw);
  if (!parsed.ok || typeof parsed.value !== 'object' || parsed.value === null || Array.isArray(parsed.value)) return null;
  return migrateState(parsed.value);
}

/** 現在の保存データ（生の文字列）を :prev に 1 件だけ退避する。保存データがなければ何もせず成功とする */
export function snapshotPrev(storage: StorageLike): boolean {
  let current: string | null;
  try {
    current = storage.getItem(STORAGE_KEY);
  } catch {
    return false;
  }
  if (current === null) return true;
  return writeVerified(storage, PREV_KEY, current);
}

export function parseStored(raw: string | null): { ok: true; value: unknown } | { ok: false } {
  if (raw === null) return { ok: true, value: undefined };
  try {
    return { ok: true, value: JSON.parse(raw) };
  } catch {
    return { ok: false };
  }
}

function readVersion(value: unknown): unknown {
  if (typeof value !== 'object' || value === null || !Object.hasOwn(value, 'schemaVersion')) return undefined;
  return (value as { schemaVersion?: unknown }).schemaVersion;
}

/** 起動時の読み込み。localStorage には書き込まない */
export function loadState(storage: StorageLike | null): LoadResult {
  if (!storage) {
    return { ...migrateState(undefined), storageAvailable: false, guard: emptyGuard(), prevRestore: null };
  }
  let raw: string | null;
  try {
    raw = storage.getItem(STORAGE_KEY);
  } catch {
    return { ...migrateState(undefined), storageAvailable: false, guard: emptyGuard(), prevRestore: null };
  }
  const parsed = parseStored(raw);
  if (!parsed.ok) {
    // 壊れた元データはメモリに持っておき、最初に上書きする直前に退避する
    const result = migrateState(undefined);
    result.warnings.push('保存データを読み込めなかったため、既定の状態で開始しました');
    return {
      ...result,
      storageAvailable: true,
      guard: { corruptRaw: raw, snapshotPrev: false },
      prevRestore: readPrevSnapshot(storage),
    };
  }
  const result = migrateState(parsed.value);
  const rawVersion = readVersion(parsed.value);
  const migrated = typeof rawVersion === 'number' && rawVersion < result.preserved.schemaVersion;
  return { ...result, storageAvailable: true, guard: { corruptRaw: null, snapshotPrev: migrated }, prevRestore: null };
}

/** 保存する。失敗した場合は false を返す */
export function saveState(storage: StorageLike, state: AppState, preserved: Preserved, now: Date = new Date()): boolean {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(toPersisted(state, preserved, now.toISOString())));
    return true;
  } catch {
    return false;
  }
}

export type GuardedSaveResult =
  | { ok: true; guard: WriteGuard }
  | { ok: false; reason: 'backup-failed' | 'write-failed'; guard: WriteGuard };

/**
 * 元データを保護しながら保存する。
 * 退避が必要な場合は先に退避し、成功したときだけ保存キーを上書きする。
 * 退避に成功した項目は返り値の guard から外れる（2 回目以降は退避しない）。
 */
export function guardedSave(
  storage: StorageLike,
  guard: WriteGuard,
  state: AppState,
  preserved: Preserved,
  now: Date = new Date(),
): GuardedSaveResult {
  let next = { ...guard };
  const mainWasCorrupt = next.corruptRaw !== null;
  if (next.corruptRaw !== null) {
    if (backupCorrupt(storage, next.corruptRaw, now) === null) return { ok: false, reason: 'backup-failed', guard: next };
    next = { ...next, corruptRaw: null };
  }
  // 破損した本体は :backup: へ退避済みなので、:prev には写さない（:prev にある正常な退避を守る）
  if (next.snapshotPrev && !mainWasCorrupt) {
    if (!snapshotPrev(storage)) return { ok: false, reason: 'backup-failed', guard: next };
  }
  next = { ...next, snapshotPrev: false };
  if (!saveState(storage, state, preserved, now)) return { ok: false, reason: 'write-failed', guard: next };
  return { ok: true, guard: next };
}

/** 約 300ms のデバウンス付き保存 */
export function createSaver(save: (state: AppState) => void, delayMs = 300) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: AppState | null = null;
  const flush = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    if (pending) {
      const state = pending;
      pending = null;
      save(state);
    }
  };
  return {
    schedule(state: AppState) {
      pending = state;
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(flush, delayMs);
    },
    flush,
    cancel() {
      if (timer !== null) clearTimeout(timer);
      timer = null;
      pending = null;
    },
  };
}

/** 別タブでの変更を購読する（後勝ち）。解除関数を返す */
export function subscribeStorage(
  target: Pick<Window, 'addEventListener' | 'removeEventListener'>,
  onChange: (result: MigrateResult) => void,
  /** 別タブが読めない値を書き込んだとき。生の文字列を受け取り、次の保存の前に退避できるようにする */
  onCorrupt?: (raw: string) => void,
): () => void {
  const handler = (event: StorageEvent) => {
    if (event.key !== STORAGE_KEY || event.newValue === null) return;
    const parsed = parseStored(event.newValue);
    if (!parsed.ok) {
      onCorrupt?.(event.newValue);
      return;
    }
    onChange(migrateState(parsed.value));
  };
  target.addEventListener('storage', handler as EventListener);
  return () => target.removeEventListener('storage', handler as EventListener);
}
