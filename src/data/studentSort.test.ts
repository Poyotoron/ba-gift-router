import { describe, expect, it } from 'vitest';
import { sortStudents } from './studentSort.ts';

// 実データの DefaultOrder と、同期で作る読みのキーを写したもの
const students = [
  { id: 10100, name: 'シロコ＊テラー', defaultOrder: 190, sortKey: 'しろこ' },
  { id: 10079, name: '御坂美琴', defaultOrder: 159, sortKey: 'みさかみこと' },
  { id: 20027, name: 'シロコ（水着）', defaultOrder: 146, sortKey: 'しろこ' },
  { id: 10000, name: 'アル', defaultOrder: 0, sortKey: 'ある' },
  { id: 10024, name: 'シロコ（ライディング）', defaultOrder: 64, sortKey: 'しろこ' },
  { id: 20007, name: '初音ミク', defaultOrder: 73, sortKey: 'はつねみく' },
  { id: 10010, name: 'シロコ', defaultOrder: 10, sortKey: 'しろこ' },
  { id: 10080, name: '食蜂操祈', defaultOrder: 160, sortKey: 'しょくほうみさき' },
];

describe('sortStudents', () => {
  it('実装順: defaultOrder の昇順', () => {
    expect(sortStudents(students, 'defaultOrder').map((s) => s.defaultOrder)).toEqual([0, 10, 64, 73, 146, 159, 160, 190]);
  });

  it('名前順: 読みの 50 音順で、同じ読みは実装順（シロコは 10 → 64 → 146 → 190）', () => {
    expect(sortStudents(students, 'name').map((s) => s.name)).toEqual([
      'アル',
      '食蜂操祈',
      'シロコ',
      'シロコ（ライディング）',
      'シロコ（水着）',
      'シロコ＊テラー',
      '初音ミク',
      '御坂美琴',
    ]);
  });

  it('読みも実装順も同じなら ID 順', () => {
    const same = [
      { id: 3, defaultOrder: 5, sortKey: 'あ' },
      { id: 1, defaultOrder: 5, sortKey: 'あ' },
      { id: 2, defaultOrder: 4, sortKey: 'あ' },
    ];
    expect(sortStudents(same, 'name').map((s) => s.id)).toEqual([2, 1, 3]);
    expect(sortStudents(same, 'defaultOrder').map((s) => s.id)).toEqual([2, 1, 3]);
  });
});
