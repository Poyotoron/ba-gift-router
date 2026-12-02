import { describe, expect, it } from 'vitest';
import { CURRENT_SCHEMA_VERSION, DEFAULT_SETTINGS, migrateState, toPersisted, type Settings } from './migrate.ts';

const v2Settings: Settings = {
  sr: { strategy: 'tierSplit', tierSplitBoundary: 'mid', keepThreshold: 'xl' },
  ssr: { strategy: 'priorityFirst', tierSplitBoundary: 'top', keepThreshold: 'mid', policy: 'classify' },
  giftSort: 'name',
  studentSort: 'name',
  activeTab: 'routing',
};

const valid = {
  app: 'ba-gift-router',
  schemaVersion: 2,
  savedAt: '2026-01-01T00:00:00.000Z',
  tiers: { top: [10000], high: [10001], mid: [], low: [] },
  settings: v2Settings,
};

/** バージョン 1 の保存データ */
const v1 = {
  app: 'ba-gift-router',
  schemaVersion: 1,
  savedAt: '2026-01-01T00:00:00.000Z',
  tiers: { top: [10000, 99999999], high: [10001], mid: [], low: [] },
  settings: { keepThreshold: 'xl', strategy: 'priorityFirst', ssrPolicy: 'classify', showUnreleased: true, activeTab: 'routing', foo: 1 },
};

describe('migrateState', () => {
  it('正しい保存データをそのまま読み込む', () => {
    const { state, warnings, preserved } = migrateState(valid);
    expect(warnings).toEqual([]);
    expect(state.tiers).toEqual(valid.tiers);
    expect(state.settings).toEqual(valid.settings);
    expect(preserved).toEqual({ schemaVersion: 2, extraTop: {}, extraSettings: {}, extraRules: { sr: {}, ssr: {} } });
  });

  it('欠けている設定は警告なしで既定値を使う', () => {
    const { state, warnings } = migrateState({ schemaVersion: 2, tiers: valid.tiers, settings: { activeTab: 'tailor' } });
    expect(warnings).toEqual([]);
    expect(state.settings).toEqual({ ...DEFAULT_SETTINGS, activeTab: 'tailor' });
  });

  it('不正なフィールドだけを既定値に戻す', () => {
    const { state, warnings } = migrateState({
      ...valid,
      settings: { ...v2Settings, giftSort: 'random', sr: { ...v2Settings.sr, keepThreshold: 'huge' }, ssr: 'oops' },
      tiers: { top: [10000], high: 'oops', mid: [], low: [] },
    });
    expect(state.settings.giftSort).toBe(DEFAULT_SETTINGS.giftSort);
    expect(state.settings.sr).toEqual({ ...v2Settings.sr, keepThreshold: DEFAULT_SETTINGS.sr.keepThreshold });
    expect(state.settings.ssr).toEqual(DEFAULT_SETTINGS.ssr);
    expect(state.settings.activeTab).toBe('routing');
    expect(state.tiers).toEqual({ top: [10000], high: [], mid: [], low: [] });
    expect(warnings).toEqual([
      'tiers.high が配列ではないため、空にしました',
      'settings.sr.keepThreshold の値が不正なため、既定値に戻しました',
      'settings.ssr の形式が不正なため、既定値を使います',
      'settings.giftSort の値が不正なため、既定値に戻しました',
    ]);
  });

  it('ルール内の未知のキーと sr の policy は保持して書き戻す', () => {
    const { state, preserved } = migrateState({
      ...valid,
      settings: { ...v2Settings, sr: { ...v2Settings.sr, policy: 'classify', future: 1 } },
    });
    expect(state.settings.sr).toEqual(v2Settings.sr);
    expect(preserved.extraRules.sr).toEqual({ policy: 'classify', future: 1 });
    const written = toPersisted(state, preserved, '2026-02-02T00:00:00.000Z');
    expect(written.settings.sr).toEqual({ ...v2Settings.sr, policy: 'classify', future: 1 });
  });

  it('数値文字列の ID を数値に変換し、整数でない要素を除く', () => {
    const { state, warnings } = migrateState({
      ...valid,
      tiers: { top: ['10000', 10001.5, null, 'abc', -3], high: [' 10002 '], mid: [], low: [] },
    });
    expect(state.tiers.top).toEqual([10000]);
    expect(state.tiers.high).toEqual([10002]);
    expect(warnings).toHaveLength(4);
  });

  it('重複 ID は先に出現したほうを残す', () => {
    const { state } = migrateState({ ...valid, tiers: { top: [1, 2], high: [2, 3], mid: [1], low: ['3'] } });
    expect(state.tiers).toEqual({ top: [1, 2], high: [3], mid: [], low: [] });
  });

  it('データセットに存在しない ID も削除しない', () => {
    const { state } = migrateState({ ...valid, tiers: { top: [99999999], high: [], mid: [], low: [] } });
    expect(state.tiers.top).toEqual([99999999]);
  });

  it('オブジェクトでない値は既定の状態にする', () => {
    expect(migrateState('broken').state.tiers).toEqual({ top: [], high: [], mid: [], low: [] });
    expect(migrateState(null).warnings).toEqual([]);
    expect(migrateState([1, 2]).warnings).toHaveLength(1);
  });

  it('ルール内に __proto__ や constructor があっても例外を出さず、プロトタイプを汚染しない', () => {
    const raw = JSON.parse(
      '{"schemaVersion":2,"settings":{"sr":{"keepThreshold":"mid","__proto__":{"polluted":true},"constructor":1},' +
        '"ssr":{"policy":"classify","toString":"x"}}}',
    );
    const { state, preserved } = migrateState(raw);
    expect(state.settings.sr.keepThreshold).toBe('mid');
    expect(state.settings.ssr.policy).toBe('classify');
    expect(Object.keys(preserved.extraRules.sr).sort()).toEqual(['__proto__', 'constructor']);
    expect(Object.keys(preserved.extraRules.ssr)).toEqual(['toString']);
    const written = JSON.stringify(toPersisted(state, preserved, '2026-02-02T00:00:00.000Z'));
    expect(written).toContain('"__proto__":{"polluted":true}');
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});

describe('バージョン 1 → 2 の移行', () => {
  it('しきい値・方針・SSR の扱いを SR / SSR のルールに分け、警告なしで読み込む', () => {
    const { state, warnings, preserved } = migrateState(v1);
    expect(warnings).toEqual([]);
    expect(state.settings).toEqual({
      sr: { strategy: 'priorityFirst', tierSplitBoundary: 'high', keepThreshold: 'xl' },
      ssr: { strategy: 'priorityFirst', tierSplitBoundary: 'high', keepThreshold: 'xl', policy: 'classify' },
      giftSort: 'id',
      studentSort: 'defaultOrder',
      activeTab: 'routing',
    });
    // 未知のキーは残し、showUnreleased は取り除く
    expect(preserved.extraSettings).toEqual({ foo: 1 });
    expect(preserved.schemaVersion).toBe(2);
    // データセットにない ID を含めて tiers は変わらない
    expect(state.tiers).toEqual(v1.tiers);

    const written = toPersisted(state, preserved, '2026-02-02T00:00:00.000Z');
    expect(written.schemaVersion).toBe(2);
    expect(Object.keys(written.settings).sort()).toEqual(['activeTab', 'foo', 'giftSort', 'sr', 'ssr', 'studentSort']);
  });

  it('schemaVersion が欠落していれば 1 として移行する', () => {
    const { schemaVersion: _omit, ...rest } = v1;
    const { state, warnings, preserved } = migrateState(rest);
    expect(warnings).toEqual([]);
    expect(preserved.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(state.settings.ssr.policy).toBe('classify');
  });

  it('showUnreleased は値が不正でも警告なしで取り除く', () => {
    const { warnings, preserved } = migrateState({ ...v1, settings: { showUnreleased: 'yes' } });
    expect(warnings).toEqual([]);
    expect(preserved.extraSettings).toEqual({});
  });

  it('不正な値はキーごとに 1 回だけ警告し、既定値を使う', () => {
    const { state, warnings } = migrateState({
      ...v1,
      settings: { keepThreshold: 'huge', strategy: 'tierSplit', ssrPolicy: 'classify', activeTab: 'oshi' },
    });
    expect(warnings).toEqual([
      'settings.keepThreshold の値が不正なため、既定値に戻しました',
      'settings.strategy の値が不正なため、既定値に戻しました',
    ]);
    expect(state.settings.sr).toEqual(DEFAULT_SETTINGS.sr);
    expect(state.settings.ssr).toEqual({ ...DEFAULT_SETTINGS.ssr, policy: 'classify' });
  });

  it('settings がオブジェクトでなければ、移行後の読み込みで警告する', () => {
    const { state, warnings } = migrateState({ ...v1, settings: 'oops' });
    expect(state.settings).toEqual(DEFAULT_SETTINGS);
    expect(warnings).toEqual(['settings の形式が不正なため、既定値を使います']);
  });

  it('移行したかどうかを migrated で返す（schemaVersion の欠落や不正値は 1 とみなして移行する）', () => {
    const { schemaVersion: _omit, ...unversioned } = v1;
    for (const raw of [v1, unversioned, { ...v1, schemaVersion: '1' }, { ...v1, schemaVersion: 0 }, { ...v1, schemaVersion: 2.5 }]) {
      expect(migrateState(raw).migrated).toBe(true);
    }
    expect(migrateState(valid).migrated).toBe(false);
    expect(migrateState({ ...valid, schemaVersion: 5 }).migrated).toBe(false);
    expect(migrateState(undefined).migrated).toBe(false);
    expect(migrateState('broken').migrated).toBe(false);
  });

  it('schemaVersion が不正なら 1 とみなして移行する', () => {
    const { state, preserved, warnings } = migrateState({ ...v1, schemaVersion: 0 });
    expect(preserved.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(state.settings.sr.keepThreshold).toBe('xl');
    expect(warnings).toHaveLength(1);
  });
});

describe('新しいバージョンの保存データ', () => {
  it('既知のフィールドを読み、トップレベル・settings・ルール内の未知のキーを保持し、バージョンを下げない', () => {
    const future = {
      ...valid,
      schemaVersion: 5,
      favorites: { foo: 1 },
      settings: { ...v2Settings, theme: 'dark', keepThreshold: 'mid', ssr: { ...v2Settings.ssr, extra: [1] } },
    };
    const { state, preserved, warnings } = migrateState(future);
    expect(state.tiers.top).toEqual([10000]);
    expect(state.settings.sr.keepThreshold).toBe('xl');
    expect(preserved.schemaVersion).toBe(5);
    expect(preserved.extraTop).toEqual({ favorites: { foo: 1 } });
    // バージョン 1 のキーが混ざっていても未知のキーとして残す
    expect(preserved.extraSettings).toEqual({ theme: 'dark', keepThreshold: 'mid' });
    expect(preserved.extraRules.ssr).toEqual({ extra: [1] });
    expect(warnings.length).toBe(1);

    const written = toPersisted(state, preserved, '2026-02-02T00:00:00.000Z');
    expect(written.schemaVersion).toBe(5);
    expect(written.favorites).toEqual({ foo: 1 });
    expect(written.settings.theme).toBe('dark');
    expect(written.settings.ssr).toEqual({ ...v2Settings.ssr, extra: [1] });
  });
});
