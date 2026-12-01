// テイラーメイド仕分けタブ

import type { Student } from '../data/types.ts';
import { THRESHOLD_LABELS, type TailorItem, type TailorResult } from '../domain/tailorMade.ts';
import type { Settings } from '../state/migrate.ts';
import { GiftCard } from './GiftCard.tsx';

interface Props {
  tailor: TailorResult;
  settings: Settings;
  studentsById: Map<number, Student>;
  onGoToOshi: () => void;
}

function Grid({ items, studentsById, empty }: { items: TailorItem[]; studentsById: Map<number, Student>; empty: string }) {
  if (items.length === 0) return <p className="empty">{empty}</p>;
  return (
    <div className="gift-grid">
      {items.map((item) => (
        <GiftCard key={item.gift.id} item={item} studentsById={studentsById} />
      ))}
    </div>
  );
}

export function TailorView({ tailor, settings, studentsById, onGoToOshi }: Props) {
  const srKeep = tailor.sr.filter((i) => i.verdict === 'keep');
  const srOk = tailor.sr.filter((i) => i.verdict === 'tailorOk');
  const ssrKeep = tailor.ssr.filter((i) => i.verdict === 'keep');
  const ssrOk = tailor.ssr.filter((i) => i.verdict === 'tailorOk');
  const classify = settings.ssrPolicy === 'classify';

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
      <div className="summary" aria-label="仕分けのサマリー">
        <div className="summary__item summary__item--keep">
          <span className="summary__label">キープ</span>
          <span className="summary__value">{tailor.summary.keep}</span>
        </div>
        <div className="summary__item summary__item--ok">
          <span className="summary__label">テイラーメイド OK</span>
          <span className="summary__value">{tailor.summary.tailorOk}</span>
        </div>
        <p className="summary__note">
          しきい値: {THRESHOLD_LABELS[settings.keepThreshold]}／SSR: {classify ? 'SR と同じしきい値で仕分け' : 'すべてキープ（一覧のみ）'}
        </p>
      </div>

      <section className="tailor__section" aria-labelledby="sr-keep">
        <h3 id="sr-keep" className="section-title section-title--keep">
          SR・キープ（{srKeep.length}）
        </h3>
        <Grid items={srKeep} studentsById={studentsById} empty="キープする SR 贈り物はありません。" />
      </section>
      <section className="tailor__section" aria-labelledby="sr-ok">
        <h3 id="sr-ok" className="section-title section-title--ok">
          SR・テイラーメイド OK（{srOk.length}）
        </h3>
        <Grid items={srOk} studentsById={studentsById} empty="テイラーメイドに回せる SR 贈り物はありません。" />
      </section>

      <section className="tailor__section tailor__section--ssr" aria-labelledby="ssr">
        <h3 id="ssr" className="section-title section-title--ssr">
          SSR 贈り物
        </h3>
        {classify ? (
          <>
            <h4 className="subsection-title">キープ（{ssrKeep.length}）</h4>
            <Grid items={ssrKeep} studentsById={studentsById} empty="キープする SSR 贈り物はありません。" />
            <h4 className="subsection-title">テイラーメイド OK（{ssrOk.length}）</h4>
            <Grid items={ssrOk} studentsById={studentsById} empty="テイラーメイドに回せる SSR 贈り物はありません。" />
          </>
        ) : (
          <>
            <p className="section-note">SSR はテイラーメイドの対象外として、最も相性のよい推しだけを示します。</p>
            <Grid items={tailor.ssr} studentsById={studentsById} empty="SSR 贈り物はありません。" />
          </>
        )}
      </section>
    </div>
  );
}
