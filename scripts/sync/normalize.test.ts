import { describe, expect, it } from 'vitest';
import { normalizeDataset, normalizeStudents, requiredImagePaths, studentSortKey, toRecordList } from './normalize.ts';
import { fixtureConfig, fixtureItems, fixtureStudents } from './testHelpers.ts';

describe('normalizeDataset', () => {
  const objectForm = normalizeDataset({ students: fixtureStudents, items: fixtureItems, config: fixtureConfig });

  it('ID をキーにしたオブジェクト形式を正規化する', () => {
    const { dataset } = objectForm;
    expect(dataset.commonFavorTags).toEqual(['BC', 'Bc', 'ew']);
    const aru = dataset.students.find((s) => s.id === 10000)!;
    expect(aru).toEqual({
      id: 10000,
      name: 'アル',
      pathName: 'aru',
      school: 'Gehenna',
      club: 'Kohshinjo68',
      starGrade: 3,
      released: true,
      favorTags: ['ak', 'aV'],
      favorUniqueTags: ['BD'],
      searchKeys: ['アル', '陸八魔', 'りくはちま', 'aru'],
      icon: 'images/student/icon/10000.webp',
      defaultOrder: 0,
      sortKey: 'ある',
    });
    expect(objectForm.warnings).toEqual([]);
    const pillow = dataset.gifts.find((g) => g.id === 5000)!;
    expect(pillow).toMatchObject({
      rarity: 'SR',
      expValue: 20,
      icon: 'images/item/icon/item_icon_favor_0.webp',
      craftable: true,
    });
  });

  it('旧形式の配列でも同じ結果になる', () => {
    const arrayForm = normalizeDataset({
      students: Object.values(fixtureStudents),
      items: Object.values(fixtureItems),
      config: fixtureConfig,
    });
    expect(arrayForm.dataset).toEqual(objectForm.dataset);
  });

  it('別スタイル（StyleId >= 1）を除き、日本版未実装の生徒は released=false で残す', () => {
    const ids = objectForm.dataset.students.map((s) => s.id);
    expect(ids).toEqual([10000, 10098, 20000]);
    expect(objectForm.dataset.students.find((s) => s.id === 20000)!.released).toBe(false);
  });

  it('日本版未実装の贈り物と Favor 以外のアイテムを除く', () => {
    expect(objectForm.dataset.gifts.map((g) => g.id)).toEqual([5000, 5100]);
  });

  it('config に共通タグがなければ既定値を使い、警告を返す', () => {
    const result = normalizeDataset({ students: fixtureStudents, items: fixtureItems, config: {} });
    expect(result.dataset.commonFavorTags).toEqual(['BC', 'Bc', 'ew']);
    expect(result.warnings).toHaveLength(1);
  });

  it('必要な画像の一覧を重複なくソートして返す', () => {
    expect(requiredImagePaths(objectForm.dataset)).toEqual([
      'images/item/icon/item_icon_favor_0.webp',
      'images/item/icon/item_icon_favor_lv2_0.webp',
      'images/student/icon/10000.webp',
      'images/student/icon/10098.webp',
      'images/student/icon/20000.webp',
    ]);
  });

  it('オブジェクトでも配列でもないデータは例外にする', () => {
    expect(() => toRecordList('x')).toThrow();
  });
});

describe('studentSortKey', () => {
  // 実データの値を写したレコード（並べ替えに関係するフィールドのみ）
  const record = (Name: string, FamilyName: string, PersonalName: string, FamilyNameRuby: string, PersonalNameRuby = '') => ({
    Name,
    FamilyName,
    PersonalName,
    FamilyNameRuby,
    PersonalNameRuby,
  });

  it.each([
    ['アル', record('アル', '陸八魔', 'アル', 'りくはちま'), 'ある'],
    ['ホシノ（水着）', record('ホシノ（水着）', '小鳥遊', 'ホシノ', 'たかなし'), 'ほしの'],
    ['シロコ＊テラー', record('シロコ＊テラー', '砂狼', 'シロコ', 'すなおおかみ'), 'しろこ'],
    ['初音ミク', record('初音ミク', '初音', 'ミク', 'はつね'), 'はつねみく'],
    ['御坂美琴（名の先頭に空白）', record('御坂美琴', '御坂', ' 美琴', 'みさか', 'みこと'), 'みさかみこと'],
    ['食蜂操祈', record('食蜂操祈', '食蜂', '操祈', 'しょくほう', 'みさき'), 'しょくほうみさき'],
    ['佐天涙子', record('佐天涙子', '佐天', '涙子', 'さてん', 'るいこ'), 'さてんるいこ'],
    ['名の先頭に空白', record('セナ', '氷室', ' セナ', 'ひむろ'), 'せな'],
    ['姓名がない', record('ナナシ', '', '', ''), 'ななし'],
  ])('%s', (_label, raw, expected) => {
    expect(studentSortKey(raw)).toBe(expected);
  });

  it('DefaultOrder がなければ末尾に並べて警告し、かな以外の読みも警告する', () => {
    const base = fixtureStudents['10000'];
    const { DefaultOrder: _omit, ...noOrder } = base;
    const { students, warnings } = normalizeStudents([noOrder, { ...base, Id: 10001, DefaultOrder: 1, Name: '謎の生徒', FamilyName: '', PersonalName: '' }]);
    expect(students.find((s) => s.id === 10000)!.defaultOrder).toBe(Number.MAX_SAFE_INTEGER);
    expect(students.find((s) => s.id === 10001)!.sortKey).toBe('謎の生徒');
    expect(warnings).toHaveLength(2);
  });
});
