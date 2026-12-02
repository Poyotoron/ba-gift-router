// ドメインロジックのテスト用の小さなデータセット

import { toKanaKey } from '../data/kana.ts';
import type { Dataset, Gift, Student } from '../data/types.ts';
import type { RankedOshi } from './oshiFavor.ts';
import type { Tier } from './priority.ts';

export const COMMON_TAGS = ['BC', 'Bc', 'ew'];

export function student(id: number, favorTags: string[], favorUniqueTags: string[] = [], extra: Partial<Student> = {}): Student {
  const name = extra.name ?? `生徒${id}`;
  return {
    id,
    name,
    pathName: `s${id}`,
    school: 'Gehenna',
    club: 'Club',
    starGrade: 3,
    released: true,
    favorTags,
    favorUniqueTags,
    searchKeys: [name],
    icon: `images/student/icon/${id}.webp`,
    defaultOrder: id,
    sortKey: toKanaKey(name),
    ...extra,
  };
}

export function gift(id: number, rarity: 'SR' | 'SSR', tags: string[], expValue = rarity === 'SR' ? 20 : 60): Gift {
  return {
    id,
    name: `贈り物${id}`,
    desc: '',
    rarity,
    quality: rarity === 'SR' ? 3 : 4,
    expValue,
    tags,
    icon: `images/item/icon/g${id}.webp`,
    craftable: true,
  };
}

// A: a1,a2,a3 が好き / B: b1,b2 が好き / C: a1,b1 が好き / D: 何も合わない
export const studentA = student(1, ['a1', 'a2'], ['a3']);
export const studentB = student(2, ['b1'], ['b2']);
export const studentC = student(3, ['a1', 'b1']);
export const studentD = student(4, ['zz']);

export const fixtureGifts: Gift[] = [
  gift(101, 'SR', ['K', 'a1', 'a2', 'a3']), // A: 3, C: 1
  gift(102, 'SR', ['K', 'a1', 'a2']), // A: 2, C: 1
  gift(103, 'SR', ['K', 'a1', 'b1']), // A: 1, B: 1, C: 2
  gift(104, 'SR', ['K', 'b1']), // B: 1, C: 1
  gift(105, 'SR', ['K', 'x']), // 全員 0
  gift(106, 'SR', ['K', 'b1', 'b2']), // B: 2, C: 1
  gift(201, 'SSR', ['K', 'BC', 'a1', 'a2']), // A: 3, C: 2, 他 1
  gift(202, 'SSR', ['K', 'BC', 'b1']), // B: 2, C: 2, 他 1
  gift(203, 'SSR', ['K', 'BC', 'x']), // 全員 1（最低段階）
  gift(204, 'SSR', ['BC', 'Bc', 'ew']), // 全員 3
];

export const fixtureDataset: Dataset = {
  schemaVersion: 1,
  source: { name: 'SchaleDB', url: 'https://schaledb.com', region: 'jp' },
  commonFavorTags: COMMON_TAGS,
  students: [studentA, studentB, studentC, studentD],
  gifts: fixtureGifts,
  generatedAt: '2026-01-01T00:00:00.000Z',
};

/** 並び順どおりにランクを付けた推し（ティアはすべて「中」） */
export function ranked(...students: Student[]): RankedOshi[] {
  return students.map((s, rank) => ({ student: s, rank, tier: 'mid' }));
}

/** ティアを指定した推し（並び順どおりにランクを付ける） */
export function rankedWithTiers(...entries: Array<[Student, Tier]>): RankedOshi[] {
  return entries.map(([s, tier], rank) => ({ student: s, rank, tier }));
}
