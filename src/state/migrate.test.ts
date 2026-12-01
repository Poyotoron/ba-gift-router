import { describe, expect, it } from 'vitest';
import { CURRENT_SCHEMA_VERSION, DEFAULT_SETTINGS, migrateState, toPersisted } from './migrate.ts';

const valid = {
  app: 'ba-gift-router',
  schemaVersion: 1,
  savedAt: '2026-01-01T00:00:00.000Z',
  tiers: { top: [10000], high: [10001], mid: [], low: [] },
  settings: { keepThreshold: 'xl', strategy: 'priorityFirst', ssrPolicy: 'classify', showUnreleased: true, activeTab: 'routing' },
};

describe('migrateState', () => {
  it('正しい保存データをそのまま読み込む', () => {
    const { state, warnings, preserved } = migrateState(valid);
    expect(warnings).toEqual([]);
    expect(state.tiers).toEqual(valid.tiers);
    expect(state.settings).toEqual(valid.settings);
    expect(preserved).toEqual({ schemaVersion: 1, extraTop: {}, extraSettings: {} });
  });

  it('schemaVersion が欠落していれば 1 として扱う', () => {
    const { schemaVersion: _omit, ...rest } = valid;
    const { state, warnings, preserved } = migrateState(rest);
    expect(preserved.schemaVersion).toBe(1);
    expect(state.tiers.top).toEqual([10000]);
    expect(warnings).toEqual([]);
  });

  it('古いバージョンのデータは移行関数を順に適用する', () => {
    // 現在はバージョン 1 のみのため、0 などの不正値は 1 とみなして読み込めることを確かめる
    const { state, preserved, warnings } = migrateState({ ...valid, schemaVersion: 0 });
    expect(preserved.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(state.tiers.top).toEqual([10000]);
    expect(warnings).toHaveLength(1);
  });

  it('新しいバージョンでも既知のフィールドを読み、未知のキーを保持し、バージョンを下げない', () => {
    const future = {
      ...valid,
      schemaVersion: 5,
      favorites: { foo: 1 },
      settings: { ...valid.settings, theme: 'dark' },
    };
    const { state, preserved, warnings } = migrateState(future);
    expect(state.tiers.top).toEqual([10000]);
    expect(state.settings.keepThreshold).toBe('xl');
    expect(preserved.schemaVersion).toBe(5);
    expect(preserved.extraTop).toEqual({ favorites: { foo: 1 } });
    expect(preserved.extraSettings).toEqual({ theme: 'dark' });
    expect(warnings.length).toBe(1);

    const written = toPersisted(state, preserved, '2026-02-02T00:00:00.000Z');
    expect(written.schemaVersion).toBe(5);
    expect(written.favorites).toEqual({ foo: 1 });
    expect(written.settings.theme).toBe('dark');
  });

  it('不正なフィールドだけを既定値に戻す', () => {
    const { state, warnings } = migrateState({
      ...valid,
      settings: { ...valid.settings, keepThreshold: 'huge', showUnreleased: 'yes' },
      tiers: { top: [10000], high: 'oops', mid: [], low: [] },
    });
    expect(state.settings.keepThreshold).toBe(DEFAULT_SETTINGS.keepThreshold);
    expect(state.settings.showUnreleased).toBe(DEFAULT_SETTINGS.showUnreleased);
    expect(state.settings.strategy).toBe('priorityFirst');
    expect(state.settings.activeTab).toBe('routing');
    expect(state.tiers).toEqual({ top: [10000], high: [], mid: [], low: [] });
    expect(warnings).toHaveLength(3);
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
});
