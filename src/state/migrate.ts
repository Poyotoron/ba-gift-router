// 保存状態の検証とマイグレーション（純粋関数）
//
// - 不正な値はフィールド単位で既定値に戻し、状態全体は初期化しない
// - 古い schemaVersion には順番に移行関数を適用する（欠落時は 1 とみなす）
// - 新しい schemaVersion でも読める範囲で読み、未知のキーは保持して書き戻す（バージョンは下げない）
// - データセットに存在しない生徒 ID も削除しない
// - __proto__ や constructor などのキーがあっても例外を出さず、プロトタイプを汚染しない

import type { StudentSort } from '../data/studentSort.ts';
import type { GiftSort } from '../domain/giftSort.ts';
import type { KeepThreshold } from '../domain/oshiFavor.ts';
import { emptyTiers, TIERS, type Tiers } from '../domain/priority.ts';
import type { RarityRule, Strategy, TierSplitBoundary } from '../domain/routing.ts';
import type { SsrPolicy } from '../domain/tailorMade.ts';

export const APP_ID = 'ba-gift-router';
export const CURRENT_SCHEMA_VERSION = 2;

export type ActiveTab = 'oshi' | 'tailor' | 'routing';

export interface SsrRule extends RarityRule {
  policy: SsrPolicy;
}

export type RuleKey = 'sr' | 'ssr';

export interface Settings {
  sr: RarityRule;
  ssr: SsrRule;
  giftSort: GiftSort;
  studentSort: StudentSort;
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
  /** settings.sr と settings.ssr 内の未知のキー（プロトタイプを持たないオブジェクト） */
  extraRules: Record<RuleKey, Record<string, unknown>>;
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
  /** 古いバージョン（schemaVersion の欠落や不正値を含む）から移行したか */
  migrated: boolean;
}

export const DEFAULT_SR_RULE: RarityRule = { strategy: 'favorFirst', tierSplitBoundary: 'high', keepThreshold: 'large' };
export const DEFAULT_SSR_RULE: SsrRule = { ...DEFAULT_SR_RULE, policy: 'keepAll' };

export const DEFAULT_SETTINGS: Settings = {
  sr: DEFAULT_SR_RULE,
  ssr: DEFAULT_SSR_RULE,
  giftSort: 'id',
  studentSort: 'defaultOrder',
  activeTab: 'oshi',
};

export function defaultSettings(): Settings {
  return { ...DEFAULT_SETTINGS, sr: { ...DEFAULT_SR_RULE }, ssr: { ...DEFAULT_SSR_RULE } };
}

export function defaultState(): AppState {
  return { tiers: emptyTiers(), settings: defaultSettings() };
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
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    extraTop: createBag(),
    extraSettings: createBag(),
    extraRules: { sr: createBag(), ssr: createBag() },
  };
}

type Raw = Record<string, unknown>;

function isRecord(value: unknown): value is Raw {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function own(raw: Raw, key: string): unknown {
  return Object.hasOwn(raw, key) ? raw[key] : undefined;
}

const KEEP_THRESHOLDS: readonly KeepThreshold[] = ['mid', 'large', 'xl'];
const STRATEGIES: readonly Strategy[] = ['favorFirst', 'priorityFirst', 'tierSplit'];
const BOUNDARIES: readonly TierSplitBoundary[] = ['top', 'high', 'mid'];
const SSR_POLICIES: readonly SsrPolicy[] = ['keepAll', 'classify'];

/** バージョン 1 の settings にあったキーと、その許容値 */
const V1_SETTING_VALUES = {
  keepThreshold: ['mid', 'large', 'xl'],
  strategy: ['favorFirst', 'priorityFirst'],
  ssrPolicy: ['keepAll', 'classify'],
} as const;
const V1_REMOVED_KEYS = new Set(['keepThreshold', 'strategy', 'ssrPolicy', 'showUnreleased']);

/** バージョン 1 → 2: しきい値・配布方針・SSR の扱いを SR / SSR ごとのルールに分け、未実装生徒の表示設定を取り除く */
function migrateV1ToV2(raw: Raw, warnings: string[]): Raw {
  const out = createBag();
  copyOwn(raw, out);
  defineOwn(out, 'schemaVersion', 2);
  const settings = own(raw, 'settings');
  if (!isRecord(settings)) return out;

  const next = createBag();
  for (const key of Object.keys(settings)) {
    if (!V1_REMOVED_KEYS.has(key)) defineOwn(next, key, settings[key]);
  }
  const read = <K extends keyof typeof V1_SETTING_VALUES>(key: K, fallback: (typeof V1_SETTING_VALUES)[K][number]) => {
    const value = own(settings, key);
    if (value === undefined) return fallback;
    if ((V1_SETTING_VALUES[key] as readonly unknown[]).includes(value)) return value as (typeof V1_SETTING_VALUES)[K][number];
    warnings.push(`settings.${key} の値が不正なため、既定値に戻しました`);
    return fallback;
  };
  const keepThreshold = read('keepThreshold', 'large');
  const strategy = read('strategy', 'favorFirst');
  const policy = read('ssrPolicy', 'keepAll');
  // バージョン 1 では SR と SSR に同じしきい値と配布方針を使っていた
  defineOwn(next, 'sr', { strategy, tierSplitBoundary: 'high', keepThreshold });
  defineOwn(next, 'ssr', { strategy, tierSplitBoundary: 'high', keepThreshold, policy });
  defineOwn(out, 'settings', next);
  return out;
}

/** schemaVersion n の生データを n+1 の形に変換する関数 */
export const migrations: Record<number, (raw: Raw, warnings: string[]) => Raw> = {
  2: migrateV1ToV2,
};

const KNOWN_TOP_KEYS = new Set(['app', 'schemaVersion', 'savedAt', 'tiers', 'settings']);

/** settings 直下の単純な値と、その許容値 */
const SIMPLE_SETTING_VALUES = {
  giftSort: ['id', 'rarityDesc', 'name', 'assignee'],
  studentSort: ['defaultOrder', 'name'],
  activeTab: ['oshi', 'tailor', 'routing'],
} as const satisfies { [K in keyof Settings]?: readonly Settings[K][] };

/** ルール内の項目と、その許容値 */
const RULE_VALUES = {
  strategy: STRATEGIES,
  tierSplitBoundary: BOUNDARIES,
  keepThreshold: KEEP_THRESHOLDS,
  policy: SSR_POLICIES,
} as const;

function parseId(value: unknown): number | null {
  if (typeof value === 'number') return Number.isSafeInteger(value) && value > 0 ? value : null;
  if (typeof value === 'string' && /^\s*\d+\s*$/.test(value)) {
    const n = Number(value.trim());
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  }
  return null;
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

/** settings.sr / settings.ssr を読む。不正な項目だけ既定値に戻し、未知のキーは extra に残す */
function readRule<R extends RarityRule>(
  key: RuleKey,
  raw: unknown,
  fallback: R,
  warnings: string[],
): { rule: R; extra: Record<string, unknown> } {
  const rule = { ...fallback };
  const extra = createBag();
  if (raw === undefined) return { rule, extra };
  if (!isRecord(raw)) {
    warnings.push(`settings.${key} の形式が不正なため、既定値を使います`);
    return { rule, extra };
  }
  const known = new Set(Object.keys(fallback));
  for (const [field, value] of Object.entries(raw)) {
    if (known.has(field) && Object.hasOwn(RULE_VALUES, field)) {
      const allowed = RULE_VALUES[field as keyof typeof RULE_VALUES] as readonly unknown[];
      if (allowed.includes(value)) {
        (rule as unknown as Raw)[field] = value;
      } else {
        warnings.push(`settings.${key}.${field} の値が不正なため、既定値に戻しました`);
      }
    } else {
      defineOwn(extra, field, value);
    }
  }
  return { rule, extra };
}

interface ReadSettingsResult {
  settings: Settings;
  extra: Record<string, unknown>;
  extraRules: Record<RuleKey, Record<string, unknown>>;
}

function readSettings(raw: unknown, warnings: string[]): ReadSettingsResult {
  const settings = defaultSettings();
  const extra = createBag();
  const extraRules = { sr: createBag(), ssr: createBag() };
  if (raw === undefined) return { settings, extra, extraRules };
  if (!isRecord(raw)) {
    warnings.push('settings の形式が不正なため、既定値を使います');
    return { settings, extra, extraRules };
  }
  for (const [key, value] of Object.entries(raw)) {
    if (key === 'sr') {
      const { rule, extra: e } = readRule('sr', value, DEFAULT_SR_RULE, warnings);
      settings.sr = rule;
      extraRules.sr = e;
    } else if (key === 'ssr') {
      const { rule, extra: e } = readRule('ssr', value, DEFAULT_SSR_RULE, warnings);
      settings.ssr = rule;
      extraRules.ssr = e;
    } else if (Object.hasOwn(SIMPLE_SETTING_VALUES, key)) {
      const k = key as keyof typeof SIMPLE_SETTING_VALUES;
      if ((SIMPLE_SETTING_VALUES[k] as readonly unknown[]).includes(value)) {
        (settings as unknown as Raw)[k] = value;
      } else {
        warnings.push(`settings.${key} の値が不正なため、既定値に戻しました`);
      }
    } else {
      defineOwn(extra, key, value);
    }
  }
  return { settings, extra, extraRules };
}

export function migrateState(raw: unknown): MigrateResult {
  const warnings: string[] = [];
  if (!isRecord(raw)) {
    if (raw !== null && raw !== undefined) warnings.push('保存データの形式が不正なため、既定の状態で開始します');
    return { state: defaultState(), warnings, preserved: defaultPreserved(), migrated: false };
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

  const migrated = version < CURRENT_SCHEMA_VERSION;
  // 古いバージョンから順に移行する
  while (version < CURRENT_SCHEMA_VERSION) {
    const step = migrations[version + 1];
    if (!step) break;
    data = step(data, warnings);
    version += 1;
  }
  if (version > CURRENT_SCHEMA_VERSION) {
    warnings.push(`新しいバージョン（schemaVersion ${version}）の保存データです。読める項目だけを使います`);
  }

  const tiers = readTiers(own(data, 'tiers'), warnings);
  const { settings, extra, extraRules } = readSettings(own(data, 'settings'), warnings);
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
      extraRules,
    },
    migrated,
  };
}

/** 保存用の値を作る。保持していた未知のキーも書き戻す */
export function toPersisted(state: AppState, preserved: Preserved, savedAt: string): PersistedState {
  // 未知のキーは defineProperty で写し、"__proto__" も JSON にそのまま書き戻せるようにする
  const rule = (key: RuleKey): Record<string, unknown> => {
    const out: Record<string, unknown> = {};
    copyOwn(preserved.extraRules[key], out);
    copyOwn(state.settings[key] as unknown as Record<string, unknown>, out);
    return out;
  };
  const settings: Record<string, unknown> = {};
  copyOwn(preserved.extraSettings, settings);
  copyOwn(
    {
      ...state.settings,
      sr: rule('sr'),
      ssr: rule('ssr'),
    } as unknown as Record<string, unknown>,
    settings,
  );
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
