// バックアップコード（BAGR1.）と URL ハッシュ #restore= からの復元
//
// コードは "BAGR1." に、schemaVersion と tiers と settings だけのコンパクトな JSON を base64url にしたものを続けた文字列。
// 接頭辞の "1" はコードの形式を表し、保存データのバージョンとは別に扱う。
// 復元は必ずユーザーの確認を経てから適用する（ここでは検証までを行い、適用はしない）。

import { CURRENT_SCHEMA_VERSION, migrateState, type AppState, type MigrateResult } from './migrate.ts';

export const BACKUP_CODE_PREFIX = 'BAGR1.';
export const RESTORE_HASH_PREFIX = '#restore=';

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(code: string): string {
  if (!/^[A-Za-z0-9_-]*$/.test(code)) throw new Error('invalid base64url');
  const base64 = code.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

export function encodeBackupCode(state: AppState): string {
  return (
    BACKUP_CODE_PREFIX +
    toBase64Url(JSON.stringify({ schemaVersion: CURRENT_SCHEMA_VERSION, tiers: state.tiers, settings: state.settings }))
  );
}

export type DecodeResult = { ok: true; result: MigrateResult } | { ok: false; error: string };

/** バックアップコードを検証して状態に戻す。不正なコードは拒否する */
export function decodeBackupCode(input: string): DecodeResult {
  const code = input.trim();
  if (!code.startsWith(BACKUP_CODE_PREFIX)) {
    return { ok: false, error: `バックアップコードは ${BACKUP_CODE_PREFIX} で始まる必要があります` };
  }
  let payload: unknown;
  try {
    payload = JSON.parse(fromBase64Url(code.slice(BACKUP_CODE_PREFIX.length)));
  } catch {
    return { ok: false, error: 'バックアップコードを読み取れません' };
  }
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    return { ok: false, error: 'バックアップコードの内容が不正です' };
  }
  // 継承したプロパティ（constructor など）を拾わないよう、自前のプロパティだけを読む
  const record = payload as Record<string, unknown>;
  const tiers = Object.hasOwn(record, 'tiers') ? record.tiers : undefined;
  const settings = Object.hasOwn(record, 'settings') ? record.settings : undefined;
  if (tiers === undefined && settings === undefined) {
    return { ok: false, error: 'バックアップコードに推しや設定が含まれていません' };
  }
  // バージョンを書いていない古いコードは、すべてバージョン 1 の設定を持つ
  const rawVersion = Object.hasOwn(record, 'schemaVersion') ? record.schemaVersion : undefined;
  const schemaVersion = typeof rawVersion === 'number' && Number.isInteger(rawVersion) && rawVersion >= 1 ? rawVersion : 1;
  return { ok: true, result: migrateState({ schemaVersion, tiers, settings }) };
}

/** URL ハッシュから復元用コードを取り出す。該当しなければ null */
export function readRestoreHash(hash: string): string | null {
  if (!hash.startsWith(RESTORE_HASH_PREFIX)) return null;
  const raw = hash.slice(RESTORE_HASH_PREFIX.length);
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/** 復元用のハッシュを履歴を増やさずに消す（確認の承認・キャンセルどちらのあとも呼ぶ） */
export function clearRestoreHash(
  win: { location: Pick<Location, 'pathname' | 'search'>; history: Pick<History, 'replaceState' | 'state'> },
): void {
  win.history.replaceState(win.history.state, '', win.location.pathname + win.location.search);
}

export function buildRestoreUrl(base: string, state: AppState): string {
  return `${base}${RESTORE_HASH_PREFIX}${encodeBackupCode(state)}`;
}
