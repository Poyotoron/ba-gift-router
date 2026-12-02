// 生徒ピッカーの並べ替え

import type { Student } from './types.ts';

/** defaultOrder: 実装順、name: 名前順（50 音順） */
export type StudentSort = 'defaultOrder' | 'name';

export const STUDENT_SORT_LABELS: Record<StudentSort, string> = {
  defaultOrder: '実装順',
  name: '名前順',
};

type Sortable = Pick<Student, 'id' | 'defaultOrder' | 'sortKey'>;

const collator = new Intl.Collator('ja');

export function compareByDefaultOrder(a: Sortable, b: Sortable): number {
  return a.defaultOrder - b.defaultOrder || a.id - b.id;
}

/** 読みの 50 音順。同じ読み（同じ生徒の別衣装）は実装順に並べる */
export function compareByName(a: Sortable, b: Sortable): number {
  return collator.compare(a.sortKey, b.sortKey) || compareByDefaultOrder(a, b);
}

export function sortStudents<S extends Sortable>(students: readonly S[], sort: StudentSort): S[] {
  return [...students].sort(sort === 'name' ? compareByName : compareByDefaultOrder);
}
