// テイラーメイド仕分けタブ

import { Fragment, useMemo, type ReactNode } from 'react';
import type { Student } from '../data/types.ts';
import { sortGifts } from '../domain/giftSort.ts';
import type { ResolvedOshi } from '../domain/priority.ts';
import { ruleText } from '../domain/routing.ts';
import { ssrRuleText, type TailorItem, type TailorResult } from '../domain/tailorMade.ts';
import type { Settings } from '../state/migrate.ts';
import { GiftCard } from './GiftCard.tsx';
import { GiftSortSelect } from './GiftSortSelect.tsx';

interface Props {
  tailor: TailorResult;
  settings: Settings;
  studentsById: Map<number, Student>;
  oshiById: Map<number, ResolvedOshi<Student>>;
  onGoToOshi: () => void;
}

interface GridProps {
  items: TailorItem[];
  studentsById: Map<number, Student>;
  oshiById: Map<number, ResolvedOshi<Student>>;
  empty: string;
}

function Grid({ items, studentsById, oshiById, empty }: GridProps) {
  if (items.length === 0) return <p className="empty">{empty}</p>;
  return (
    <div className="gift-grid">
      {items.map((item) => (
        <GiftCard key={item.gift.id} item={item} studentsById={studentsById} oshiById={oshiById} />
      ))}
    </div>
  );
}

/** 「SR: 効果大以上・好感度重視／SSR: すべてキープ・効果大以上・好感度重視」のような設定の要約 */
export function settingsSummary(settings: Settings): string {
  const { sr, ssr } = settings;
  return `SR: ${ruleText(sr)}／SSR: ${ssrRuleText(ssr)}`;
}

export function TailorView({ tailor, settings, studentsById, oshiById, onGoToOshi }: Props) {
  const sort = settings.giftSort;
  const classify = settings.ssr.policy === 'classify';

  // 各セクション内のカードだけを並べ替える（キープ／テイラーメイド OK の区分は変えない）
  const sections = useMemo(() => {
    const sorted = (items: TailorItem[]) =>
      sortGifts(items, sort, (i) => ({ gift: i.gift, assigneeRank: i.route.assignee?.rank ?? null }));
    const pick = (items: TailorItem[], verdict: TailorItem['verdict']) => sorted(items.filter((i) => i.verdict === verdict));
    return {
      srOk: pick(tailor.sr, 'tailorOk'),
      srKeep: pick(tailor.sr, 'keep'),
      ssrOk: pick(tailor.ssr, 'tailorOk'),
      ssrKeep: pick(tailor.ssr, 'keep'),
      ssrAll: sorted(tailor.ssr),
    };
  }, [tailor, sort]);

  const gridProps = { studentsById, oshiById };

  const srSection: ReactNode = (
    <Fragment key="sr">
      <section className="tailor__section" aria-labelledby="sr-ok">
        <h3 id="sr-ok" className="section-title section-title--ok">
          SR・テイラーメイド OK（{sections.srOk.length}）
        </h3>
        <Grid items={sections.srOk} {...gridProps} empty="テイラーメイドに回せる SR 贈り物はありません。" />
      </section>
      <section className="tailor__section" aria-labelledby="sr-keep">
        <h3 id="sr-keep" className="section-title section-title--keep">
          SR・キープ（{sections.srKeep.length}）
        </h3>
        <Grid items={sections.srKeep} {...gridProps} empty="キープする SR 贈り物はありません。" />
      </section>
    </Fragment>
  );

  const ssrSection: ReactNode = (
    <section key="ssr" className="tailor__section tailor__section--ssr" aria-labelledby="ssr">
      <h3 id="ssr" className="section-title section-title--ssr">
        SSR 贈り物
      </h3>
      {classify ? (
        <>
          <h4 className="subsection-title">テイラーメイド OK（{sections.ssrOk.length}）</h4>
          <Grid items={sections.ssrOk} {...gridProps} empty="テイラーメイドに回せる SSR 贈り物はありません。" />
          <h4 className="subsection-title">キープ（{sections.ssrKeep.length}）</h4>
          <Grid items={sections.ssrKeep} {...gridProps} empty="キープする SSR 贈り物はありません。" />
        </>
      ) : (
        <>
          <p className="section-note">SSR はテイラーメイドの対象外として、配布方針に沿った配布先を示します。</p>
          <Grid items={sections.ssrAll} {...gridProps} empty="SSR 贈り物はありません。" />
        </>
      )}
    </section>
  );

  return (
    <div className="tailor">
      {tailor.noOshi && (
        <div className="callout" role="status">
          {classify
            ? '推しが選ばれていないため、すべての贈り物をテイラーメイド OK としています。'
            : '推しが選ばれていないため、すべての SR 贈り物をテイラーメイド OK としています。'}
          <button type="button" className="btn btn--small" onClick={onGoToOshi}>
            推しを選ぶ
          </button>
        </div>
      )}
      <div className="tailor__toolbar">
        <GiftSortSelect />
      </div>
      <div className="summary" aria-label="仕分けのサマリー">
        <div className="summary__item summary__item--ok">
          <span className="summary__label">テイラーメイド OK</span>
          <span className="summary__value">{tailor.summary.tailorOk}</span>
        </div>
        <div className="summary__item summary__item--keep">
          <span className="summary__label">キープ</span>
          <span className="summary__value">{tailor.summary.keep}</span>
        </div>
        <p className="summary__note">{settingsSummary(settings)}</p>
      </div>
      {sort === 'rarityDesc' ? [ssrSection, srSection] : [srSection, ssrSection]}
    </div>
  );
}
