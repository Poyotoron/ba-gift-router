// テイラーメイド仕分けの判定（純粋関数）
//
// 配布先の計算結果（RouteResult）から仕分けるため、配布一覧と同じ推しが配布先として表示される。
// キープかテイラーメイド OK かはしきい値だけで決まり、配布方針では変わらない。

import { ruleText, type RarityRule, type RouteResult } from './routing.ts';

/** SSR の扱い（keepAll: 一覧表示のみ、classify: しきい値で仕分け） */
export type SsrPolicy = 'keepAll' | 'classify';

export const SSR_POLICY_LABELS: Record<SsrPolicy, string> = {
  keepAll: 'すべてキープ（一覧のみ）',
  classify: 'しきい値で仕分け',
};

/** 要約で使う短い表記 */
export const SSR_POLICY_SHORT: Record<SsrPolicy, string> = {
  keepAll: 'すべてキープ',
  classify: '仕分け',
};

/** 「すべてキープ・効果大以上・好感度重視」のような SSR のルールの要約 */
export function ssrRuleText(rule: RarityRule & { policy: SsrPolicy }): string {
  return `${SSR_POLICY_SHORT[rule.policy]}・${ruleText(rule)}`;
}

export type TailorVerdict = 'keep' | 'tailorOk' | 'listed';

export interface TailorItem {
  gift: RouteResult['gift'];
  verdict: TailorVerdict;
  /** 配布先の計算結果（配布先・候補・参考の推しを含む） */
  route: RouteResult;
}

export interface TailorResult {
  sr: TailorItem[];
  ssr: TailorItem[];
  summary: { keep: number; tailorOk: number; listed: number };
  noOshi: boolean;
}

/**
 * 各贈り物を「キープ」か「テイラーメイド OK」に仕分ける。
 * しきい値以上の推しがいて配布先が決まればキープ、いなければテイラーメイド OK。
 * SSR は ssrPolicy が keepAll なら一覧表示のみ（listed）とする。
 */
export function classifyRoutes(routes: readonly RouteResult[], ssrPolicy: SsrPolicy): TailorResult {
  // 推しがいれば、どの贈り物でも推し全員の好感度（all）が計算される
  const noOshi = routes.every((r) => r.all.length === 0);
  const sr: TailorItem[] = [];
  const ssr: TailorItem[] = [];
  for (const route of routes) {
    const listOnly = route.gift.rarity === 'SSR' && ssrPolicy === 'keepAll';
    const verdict: TailorVerdict = listOnly ? 'listed' : route.status === 'assigned' ? 'keep' : 'tailorOk';
    const item: TailorItem = { gift: route.gift, verdict, route };
    if (route.gift.rarity === 'SR') sr.push(item);
    else ssr.push(item);
  }
  const summary = { keep: 0, tailorOk: 0, listed: 0 };
  for (const item of [...sr, ...ssr]) summary[item.verdict] += 1;
  return { sr, ssr, summary, noOshi };
}
