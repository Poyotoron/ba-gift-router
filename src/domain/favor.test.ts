import { describe, expect, it } from 'vitest';
import { baselineLevel, computeFavor, LEVEL_LABELS, levelFromFavor } from './favor.ts';

// ゴールデンテストのデータと期待値の出どころ
// - タグ: 2026-12-02 に https://schaledb.com/data/jp/students.min.json、items.min.json、config.min.json から
//   取得した実データの値をそのまま写したもの
// - 期待値: 同日に配信されていた SchaleDB のフロントエンド（生徒ページの贈り物欄を計算する処理）を
//   そのまま書き写し、上記の実データに適用して得た値
// - SchaleDB の画面を目で見て一つずつ突き合わせたものではない
const COMMON = ['BC', 'Bc', 'ew'];

const students = {
  aru: { name: 'アル', favorTags: ['ak', 'aV'], favorUniqueTags: ['BD'] },
  haruna: { name: 'ハルナ', favorTags: ['BA'], favorUniqueTags: ['BE', 'db'] },
  cherino: { name: 'チェリノ', favorTags: ['ak', 'av'], favorUniqueTags: ['BT'] },
  hanakoSwimsuit: { name: 'ハナコ（水着）', favorTags: ['CX', 'Cx', 'Bb', 'BA', 'aS'], favorUniqueTags: ['eR', 'er'] },
  kokona: { name: 'ココナ', favorTags: ['aJ', 'ao'], favorUniqueTags: ['dW', 'dX'] },
};

const gifts = {
  wavecatPillow: { name: 'ウェーブキャットの枕', expValue: 20, tags: ['K', 'DV', 'aK', 'ap', 'Bo', 'cP', 'fT', 'Gv', 'gb', 'Ia'] },
  treasureMap: {
    name: '埋蔵金の地図',
    expValue: 20,
    tags: ['K', 'DV', 'ak', 'aV', 'Bf', 'cb', 'ci', 'cl', 'Ds', 'eQ', 'eq', 'FH', 'Gi', 'hl', 'Iu', 'ia', 'iB', 'ib', 'iC', 'ic'],
  },
  uselessBox: {
    name: '世界で最も無駄な絡繰りボックス',
    expValue: 20,
    tags: ['K', 'DV', 'ak', 'aW', 'BF', 'BV', 'cA', 'Ev', 'fB', 'fg', 'ht'],
  },
  bbCream: { name: 'お肌を透明にするBBクリーム', expValue: 20, tags: ['K', 'DV', 'Bb', 'aS', 'Bz', 'Du', 'eR', 'Hz', 'IG'] },
  wholeCake: {
    name: '大きなホールケーキ',
    expValue: 20,
    tags: ['K', 'DV', 'aJ', 'az', 'BT', 'cH', 'ER', 'fX', 'fY', 'fZ', 'Hd', 'ha', 'hB'],
  },
  handkerchief: {
    name: '刺繍付きのハンカチ',
    expValue: 20,
    tags: ['K', 'DV', 'an', 'BA', 'BE', 'bf', 'cF', 'cK', 'DF', 'DT', 'EM', 'eg', 'em', 'Gt', 'gl', 'gM', 'Hg', 'HH', 'hk', 'hL', 'IT', 'It'],
  },
  lacePillow: {
    name: 'レースの枕',
    expValue: 60,
    tags: ['K', 'Dv', 'BC', 'aK', 'Bf', 'de', 'Di', 'dj', 'Ds', 'dF', 'EI', 'Ej', 'ek', 'eL', 'fT', 'ft', 'Gi', 'GJ', 'gb', 'gC', 'gc', 'gD', 'HN', 'Hn'],
  },
  retroEgg: {
    name: 'レトロな卵の工芸品',
    expValue: 60,
    tags: ['K', 'Dv', 'BC', 'ak', 'Bf', 'de', 'Dc', 'dq', 'cL', 'do', 'CY', 'dc', 'cl', 'dA', 'bb', 'da', 'Ds', 'dF', 'EE', 'Ef', 'Ew', 'EX', 'eh', 'eI', 'fE', 'fe', 'fg', 'fH', 'Gd', 'GE', 'ga', 'gB', 'Hq', 'HR', 'hj', 'hK', 'ht', 'hU', 'IH', 'Ih', 'IT', 'It', 'Iv', 'IW'],
  },
  concertTicket: {
    name: '音楽演奏会入場券',
    expValue: 60,
    tags: ['K', 'Dv', 'BC', 'aM', 'BE', 'db', 'BR', 'dO', 'EM', 'Em', 'Ex', 'EY', 'fB', 'fb', 'ha', 'hB', 'hk', 'hL', 'ii', 'iJ', 'in', 'iO'],
  },
  parfait: {
    name: 'ミルフィーユの正統派パフェ',
    expValue: 60,
    tags: ['K', 'Dv', 'BC', 'aJ', 'BL', 'Dw', 'cF', 'dH', 'BQ', 'Dx', 'dW', 'dX', 'Ed', 'EF', 'EO', 'Eo', 'ET', 'Et', 'ER', 'Er', 'eE', 'ee', 'FF', 'Ff', 'fD', 'fd', 'fh', 'fI', 'fX', 'fx', 'fY', 'fy', 'fZ', 'fz', 'Gg', 'GH', 'Gl', 'GM', 'Gu', 'GV', 'gl', 'gM', 'gY', 'gy', 'Hd', 'HE', 'HM', 'Hm'],
  },
  beautifulBouquet: { name: '美しい花束', expValue: 60, tags: ['BC', 'Bc', 'ew'] },
  sparklingBouquet: { name: 'きらめきの花束', expValue: 20, tags: ['BC', 'Bc'] },
};

type StudentKey = keyof typeof students;
type GiftKey = keyof typeof gifts;

const golden: Array<[StudentKey, GiftKey, number, number, string]> = [
  // SR の全段階
  ['aru', 'wavecatPillow', 20, 0, 'SR・一致なし'],
  ['aru', 'uselessBox', 40, 1, 'SR・通常タグ 1 件'],
  ['aru', 'treasureMap', 60, 2, 'SR・通常タグ 2 件'],
  ['hanakoSwimsuit', 'bbCream', 80, 3, 'SR・通常タグ 2 件 + 固有タグ 1 件'],
  // 固有タグ（FavorItemUniqueTags）も通常タグと同じ 1 件として数える
  ['cherino', 'wholeCake', 40, 1, 'SR・固有タグのみ 1 件'],
  ['haruna', 'handkerchief', 60, 2, 'SR・通常タグ 1 件 + 固有タグ 1 件'],
  // SSR の全段階（通常の SSR には共通タグ BC があるため最低でも効果中）
  ['aru', 'lacePillow', 120, 1, 'SSR・共通タグのみ'],
  ['aru', 'retroEgg', 180, 2, 'SSR・共通タグ + 通常タグ 1 件'],
  ['haruna', 'concertTicket', 240, 3, 'SSR・共通タグ + 固有タグ 2 件'],
  // 一致数は 3 で頭打ち
  ['kokona', 'parfait', 240, 3, 'SSR・一致 4 件（上限 3）'],
  // 共通タグだけで構成された特別な贈り物
  ['aru', 'beautifulBouquet', 240, 3, 'SSR・共通タグ 3 件'],
  ['aru', 'sparklingBouquet', 60, 2, 'SSR（ExpValue 20）・共通タグ 2 件'],
];

describe('computeFavor（SchaleDB の実データによるゴールデンテスト）', () => {
  it.each(golden)('%s × %s = +%i（段階 %i）: %s', (studentKey, giftKey, favor, level) => {
    const result = computeFavor(students[studentKey], gifts[giftKey], COMMON);
    expect(result).toEqual({ favor, level });
    expect(levelFromFavor(result.favor, gifts[giftKey].expValue)).toBe(level);
  });

  it('8 組以上あり、SR・SSR の全段階と固有タグを持つ生徒を含む', () => {
    expect(golden.length).toBeGreaterThanOrEqual(8);
    const srLevels = new Set(golden.filter(([, g]) => gifts[g].expValue === 20 && g !== 'sparklingBouquet').map((x) => x[3]));
    expect([...srLevels].sort()).toEqual([0, 1, 2, 3]);
    const ssrLevels = new Set(golden.filter(([, g]) => gifts[g].expValue === 60).map((x) => x[3]));
    expect([...ssrLevels].sort()).toEqual([1, 2, 3]);
  });
});

describe('反応段階', () => {
  it('ラベルの対応', () => {
    expect(LEVEL_LABELS).toEqual({ 0: '普通', 1: '効果中', 2: '効果大', 3: '効果特大' });
  });

  it('共通タグによる最低段階', () => {
    expect(baselineLevel(gifts.wavecatPillow, COMMON)).toBe(0);
    expect(baselineLevel(gifts.lacePillow, COMMON)).toBe(1);
    expect(baselineLevel(gifts.beautifulBouquet, COMMON)).toBe(3);
  });

  it('贈り物のタグの重複は 1 件として数える', () => {
    const gift = { expValue: 20, tags: ['ak', 'ak', 'ak'] };
    expect(computeFavor(students.aru, gift, COMMON)).toEqual({ favor: 40, level: 1 });
  });
});
