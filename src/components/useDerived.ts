// データセットと保存状態から、各画面で使う計算結果をまとめて作る

import { useMemo } from 'react';
import type { Dataset, Student } from '../data/types.ts';
import { resolveOshi, type ResolvedOshi } from '../domain/priority.ts';
import { routeGifts, type RouteResult } from '../domain/routing.ts';
import { classifyGifts, type RankedOshi, type TailorResult } from '../domain/tailorMade.ts';
import type { AppState } from '../state/migrate.ts';

export interface Derived {
  studentsById: Map<number, Student>;
  resolved: ResolvedOshi<Student>[];
  rankedOshi: RankedOshi[];
  /** 生徒 ID → 推しとしての位置（推しでなければ undefined） */
  oshiById: Map<number, ResolvedOshi<Student>>;
  tailor: TailorResult;
  routes: RouteResult[];
}

export function useDerived(dataset: Dataset, app: AppState): Derived {
  const studentsById = useMemo(() => new Map(dataset.students.map((s) => [s.id, s])), [dataset]);
  const resolved = useMemo(() => resolveOshi(app.tiers, studentsById), [app.tiers, studentsById]);
  const rankedOshi = useMemo(
    () => resolved.filter((r) => r.student !== null).map((r) => ({ student: r.student!, rank: r.rank })),
    [resolved],
  );
  const oshiById = useMemo(() => new Map(resolved.map((r) => [r.id, r])), [resolved]);
  const { keepThreshold, ssrPolicy, strategy } = app.settings;
  const tailor = useMemo(
    () => classifyGifts(dataset.gifts, rankedOshi, dataset.commonFavorTags, { keepThreshold, ssrPolicy }),
    [dataset, rankedOshi, keepThreshold, ssrPolicy],
  );
  const routes = useMemo(
    () => routeGifts(dataset.gifts, rankedOshi, dataset.commonFavorTags, { keepThreshold, strategy }),
    [dataset, rankedOshi, keepThreshold, strategy],
  );
  return { studentsById, resolved, rankedOshi, oshiById, tailor, routes };
}
