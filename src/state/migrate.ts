// 保存状態の検証とマイグレーション（純粋関数）
//
// - 不正な値はフィールド単位で既定値に戻し、状態全体は初期化しない
// - 古い schemaVersion には順番に移行関数を適用する（欠落時は 1 とみなす）
// - 新しい schemaVersion でも読める範囲で読み、未知のキーは保持して書き戻す（バージョンは下げない）
// - データセットに存在しない生徒 ID も削除しない
// - __proto__ や constructor などのキーがあっても例外を出さず、プロトタイプを汚染しない

import { emptyTiers, TIERS, type Tiers } from '../domain/priority.ts';
import type { Strategy } from '../domain/routing.ts';
import type { KeepThreshold, SsrPolicy } from '../domain/tailorMade.ts';

export const APP_ID = 'ba-gift-router';
export const CURRENT_SCHEMA_VERSION = 1;

export type ActiveTab = 'oshi' | 'tailor' | 'routing';

export interface Settings {
  keepThreshold: KeepThreshold;
  strategy: Strategy;
  ssrPolicy: SsrPolicy;
  showUnreleased: boolean;
  activeTab: ActiveTab;
}

export interface AppState {
  tiers: Tiers;
  settings: Settings;
}

/** 書き戻すときに失わないよう保持しておく情報 */
export interface Preserved {
  schemaVersion: number;
  /** 未知のトップレベルキー（プロトタイプを持たないオブジェクト） */
  extraTop: Record<string, unknown>;
  /** settings 内の未知のキー（プロトタイプを持たないオブジェクト） */
  extraSettings: Record<string, unknown>;
}

export interface PersistedState {
  app: typeof APP_ID;
  schemaVersion: number;
  savedAt: string;
  tiers: Tiers;
  settings: Settings & Record<string, unknown>;
  [key: string]: unknown;
}

export interface MigrateResult {
  state: AppState;
  warnings: string[];
  preserved: Preserved;
}

export const DEFAULT_SETTINGS: Settings = {
  keepThreshold: 'large',
  strategy: 'favorFirst',
  ssrPolicy: 'keepAll',
  showUnreleased: false,
  activeTab: 'oshi',
};

export function defaultState(): AppState {
  return { tiers: emptyTiers(), settings: { ...DEFAULT_SETTINGS } };
}

/** プロトタイプを持たない入れ物。"__proto__" などのキーもふつうのプロパティとして保持できる */
export function createBag(): Record<string, unknown> {
  return Object.create(null) as Record<string, unknown>;
}

/** プロトタイプの setter を通さずにプロパティを定義する */
function defineOwn(target: Record<string, unknown>, key: string, value: unknown): void {
  Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true });
}

/** source の自前のキーを、プロトタイプの setter を通さずに target へ写す */
function copyOwn(source: Record<string, unknown>, target: Record<string, unknown>): void {
  for (const key of Object.keys(source)) defineOwn(target, key, source[key]);
}

export function defaultPreserved(): Preserved {
  return { schemaVersion: CURRENT_SCHEMA_VERSION, extraTop: createBag(), extraSettings: createBag() };
}

type Raw = Record<string, unknown>;

/** schemaVersion n の生データを n+1 の形に変換する関数 */
export const migrations: Record<number, (raw: Raw) => Raw> = {
  // 例: 2: (raw) => ({ ...raw, schemaVersion: 2, ... }) のように、バージョンを上げるときに追加する
};

const KNOWN_TOP_KEYS = new Set(['app', 'schemaVersion', 'savedAt', 'tiers', 'settings']);
const SETTING_VALUES: { [K in keyof Settings]: readonly Settings[K][] } = {
  keepThreshold: ['mid', 'large', 'xl'],
  strategy: ['favorFirst', 'priorityFirst'],
  ssrPolicy: ['keepAll', 'classify'],
  showUnreleased: [true, false],
  activeTab: ['oshi', 'tailor', 'routing'],
};

function isRecord(value: unknown): value is Raw {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseId(value: unknown): number | null {
  if (typeof value === 'number') return Number.isSafeInteger(value) && value > 0 ? value : null;
  if (typeof value === 'string' && /^\s*\d+\s*$/.test(value)) {
    const n = Number(value.trim());
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  }
  return null;
}

function own(raw: Raw, key: string): unknown {
  return Object.hasOwn(raw, key) ? raw[key] : undefined;
}

function readTiers(raw: unknown, warnings: string[]): Tiers {
  const tiers = emptyTiers();
  if (raw === undefined) return tiers;
  if (!isRecord(raw)) {
    warnings.push('tiers の形式が不正なため、空の状態で開始します');
    return tiers;
  }
  const seen = new Set<number>();
  for (const tier of TIERS) {
    const list = own(raw, tier);
    if (list === undefined) continue;
    if (!Array.isArray(list)) {
      warnings.push(`tiers.${tier} が配列ではないため、空にしました`);
      continue;
    }
    for (const item of list) {
      const id = parseId(item);
      if (id === null) {
        warnings.push(`tiers.${tier} の不正な ID を除きました: ${JSON.stringify(item)}`);
        continue;
      }
      if (seen.has(id)) {
        warnings.push(`重複した ID ${id} を除きました`);
        continue;
      }
      seen.add(id);
      tiers[tier].push(id);
    }
  }
  return tiers;
}

function readSettings(raw: unknown, warnings: string[]): { settings: Settings; extra: Record<string, unknown> } {
  const settings: Settings = { ...DEFAULT_SETTINGS };
  const extra = createBag();
  if (raw === undefined) return { settings, extra };
  if (!isRecord(raw)) {
    warnings.push('settings の形式が不正なため、既定値を使います');
    return { settings, extra };
  }
  for (const [key, value] of Object.entries(raw)) {
    if (Object.hasOwn(SETTING_VALUES, key)) {
      const k = key as keyof Settings;
      if ((SETTING_VALUES[k] as readonly unknown[]).includes(value)) {
        (settings as unknown as Raw)[k] = value;
      } else {
        warnings.push(`settings.${key} の値が不正なため、既定値に戻しました`);
      }
    } else {
      defineOwn(extra, key, value);
    }
  }
  return { settings, extra };
}

export function migrateState(raw: unknown): MigrateResult {
  const warnings: string[] = [];
  if (!isRecord(raw)) {
    if (raw !== null && raw !== undefined) warnings.push('保存データの形式が不正なため、既定の状態で開始します');
    return { state: defaultState(), warnings, preserved: defaultPreserved() };
  }

  let data: Raw = raw;
  let version = 1;
  const rawVersion = own(raw, 'schemaVersion');
  if (rawVersion !== undefined) {
    if (typeof rawVersion === 'number' && Number.isInteger(rawVersion) && rawVersion >= 1) {
      version = rawVersion;
    } else {
      warnings.push('schemaVersion が不正なため 1 とみなします');
    }
  }
  const app = own(raw, 'app');
  if (app !== undefined && app !== APP_ID) {
    warnings.push(`app が "${typeof app === 'string' ? app : typeof app}" になっています`);
  }

  // 古いバージョンから順に移行する
  while (version < CURRENT_SCHEMA_VERSION) {
    const step = migrations[version + 1];
    if (!step) break;
    data = step(data);
    version += 1;
  }
  if (version > CURRENT_SCHEMA_VERSION) {
    warnings.push(`新しいバージョン（schemaVersion ${version}）の保存データです。読める項目だけを使います`);
  }

  const tiers = readTiers(own(data, 'tiers'), warnings);
  const { settings, extra } = readSettings(own(data, 'settings'), warnings);
  const extraTop = createBag();
  for (const [key, value] of Object.entries(data)) {
    if (!KNOWN_TOP_KEYS.has(key)) defineOwn(extraTop, key, value);
  }
  return {
    state: { tiers, settings },
    warnings,
    preserved: {
      schemaVersion: Math.max(version, CURRENT_SCHEMA_VERSION),
      extraTop,
      extraSettings: extra,
    },
  };
}

/** 保存用の値を作る。保持していた未知のキーも書き戻す */
export function toPersisted(state: AppState, preserved: Preserved, savedAt: string): PersistedState {
  // 未知のキーは defineProperty で写し、"__proto__" も JSON にそのまま書き戻せるようにする
  const settings: Record<string, unknown> = {};
  copyOwn(preserved.extraSettings, settings);
  copyOwn(state.settings as unknown as Record<string, unknown>, settings);
  const result: Record<string, unknown> = {};
  copyOwn(preserved.extraTop, result);
  copyOwn(
    {
      app: APP_ID,
      schemaVersion: preserved.schemaVersion,
      savedAt,
      tiers: {
        top: [...state.tiers.top],
        high: [...state.tiers.high],
        mid: [...state.tiers.mid],
        low: [...state.tiers.low],
      },
      settings,
    },
    result,
  );
  return result as PersistedState;
}

export function countOshi(state: AppState): number {
  return TIERS.reduce((n, tier) => n + state.tiers[tier].length, 0);
}
