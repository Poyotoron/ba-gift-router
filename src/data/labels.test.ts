import { describe, expect, it } from 'vitest';
import { toKanaKey } from './kana.ts';
import { schoolGroup, schoolLabel, schoolOrder } from './labels.ts';

describe('schoolGroup', () => {
  it('コラボ生徒の学園（常盤台・柵川）を「その他」にまとめる', () => {
    expect(schoolGroup('Tokiwadai')).toBe('ETC');
    expect(schoolGroup('Sakugawa')).toBe('ETC');
    expect(schoolGroup('ETC')).toBe('ETC');
    expect(schoolGroup('Gehenna')).toBe('Gehenna');
    expect(schoolLabel(schoolGroup('Tokiwadai'))).toBe('その他');
  });

  it('まとめたあとの学園の並びに常盤台・柵川が出ない', () => {
    const keys = ['Sakugawa', 'Gehenna', 'Tokiwadai', 'ETC', 'Abydos'].map(schoolGroup);
    expect(schoolOrder(keys)).toEqual(['Abydos', 'Gehenna', 'ETC']);
  });
});

describe('toKanaKey', () => {
  it('カタカナをひらがなにし、空白と記号を除き、長音は残す', () => {
    expect(toKanaKey('シロコ＊テラー')).toBe('しろこてらー');
    expect(toKanaKey(' セナ')).toBe('せな');
    expect(toKanaKey('ホシノ（水着）')).toBe('ほしの水着');
  });
});
