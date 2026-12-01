import { describe, expect, it } from 'vitest';
import { normalizeDataset, requiredImagePaths, toRecordList } from './normalize.ts';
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
    });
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
