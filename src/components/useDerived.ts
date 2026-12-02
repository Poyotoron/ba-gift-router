// データセットと保存状態から、各画面で使う計算結果をまとめて作る

import { useMemo } from 'react';
import type { Dataset, Student } from '../data/types.ts';
import type { RankedOshi } from '../domain/oshiFavor.ts';
import { resolveOshi, type ResolvedOshi } from '../domain/priority.ts';
import { routeGifts, type RouteResult } from '../domain/routing.ts';
import { classifyRoutes, type TailorResult } from '../domain/tailorMade.ts';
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
    () => resolved.filter((r) => r.student !== null).map((r) => ({ student: r.student!, rank: r.rank, tier: r.tier })),
    [resolved],
  );
  const oshiById = useMemo(() => new Map(resolved.map((r) => [r.id, r])), [resolved]);
  const { sr, ssr } = app.settings;
  // 配布先を先に計算し、テイラーメイド仕分けは同じ結果から作る
  const routes = useMemo(
    () => routeGifts(dataset.gifts, rankedOshi, dataset.commonFavorTags, { sr, ssr }),
    [dataset, rankedOshi, sr, ssr],
  );
  const tailor = useMemo(() => classifyRoutes(routes, ssr.policy), [routes, ssr.policy]);
  return { studentsById, resolved, rankedOshi, oshiById, tailor, routes };
}
