// テイラーメイド仕分けの贈り物カード
// 配布先は配布一覧と同じ計算結果（配布方針を反映した順）を表示する

import type { Student } from '../data/types.ts';
import type { OshiFavor } from '../domain/oshiFavor.ts';
import type { ResolvedOshi } from '../domain/priority.ts';
import type { TailorItem } from '../domain/tailorMade.ts';
import { GiftIcon, StudentIcon } from './Icons.tsx';
import { LevelBadge, TierChip } from './LevelBadge.tsx';
import { UnassignedStatus } from './UnassignedStatus.tsx';

interface Props {
  item: TailorItem;
  studentsById: Map<number, Student>;
  oshiById: Map<number, ResolvedOshi<Student>>;
}

/** しきい値以上の推しを配布方針の順に先に並べ、残りを好感度の降順で続ける */
function detailRows(item: TailorItem): Array<{ oshi: OshiFavor; qualified: boolean }> {
  const qualifiedIds = new Set(item.route.candidates.map((o) => o.studentId));
  return [
    ...item.route.candidates.map((oshi) => ({ oshi, qualified: true })),
    ...item.route.all.filter((o) => !qualifiedIds.has(o.studentId)).map((oshi) => ({ oshi, qualified: false })),
  ];
}

export function GiftCard({ item, studentsById, oshiById }: Props) {
  const { gift, verdict, route } = item;
  const { assignee, runnersUp, reference, all } = route;

  const featured = (o: OshiFavor, hiddenLabel: string) => {
    const s = studentsById.get(o.studentId);
    const tier = oshiById.get(o.studentId)?.tier;
    return (
      <div className="gift-card__best">
        {s && <StudentIcon student={s} size={36} decorative />}
        <span className="gift-card__best-name">
          <span className="visually-hidden">{hiddenLabel}</span>
          {s?.name ?? o.studentId}
        </span>
        {tier && <TierChip tier={tier} />}
        <LevelBadge favor={o.favor} level={o.level} />
      </div>
    );
  };

  let main;
  if (all.length === 0) {
    main = <p className="gift-card__none">推しが未選択です</p>;
  } else if (assignee) {
    main = featured(assignee, '配布先 ');
  } else if (verdict === 'tailorOk') {
    main = reference ? featured(reference, '参考: 推しの最大値 ') : null;
  } else {
    main = (
      <div className="gift-card__status">
        <UnassignedStatus route={route} studentsById={studentsById} />
      </div>
    );
  }

  return (
    <article className={`gift-card gift-card--${verdict} gift-card--${gift.rarity.toLowerCase()}`}>
      <header className="gift-card__head">
        <GiftIcon gift={gift} size={64} />
        <div className="gift-card__title">
          <h4 className="gift-card__name">{gift.name}</h4>
          <span className={`rarity rarity--${gift.rarity.toLowerCase()}`}>{gift.rarity}</span>
        </div>
      </header>
      {main}
      {assignee && runnersUp.length > 0 && (
        <p className="gift-card__runners">
          次点: {runnersUp.map((o) => studentsById.get(o.studentId)?.name ?? o.studentId).join('、')}
        </p>
      )}
      {verdict === 'keep' && <p className="gift-card__meta">しきい値以上の推し: {route.candidates.length} 人</p>}
      {verdict === 'tailorOk' && reference && <p className="gift-card__meta">推しの最大値（参考）: +{reference.favor}</p>}
      {all.length > 0 && (
        <details className="gift-card__details">
          <summary>全推しの好感度（{all.length} 人）</summary>
          <ul className="favor-list">
            {detailRows(item).map(({ oshi, qualified }) => {
              const s = studentsById.get(oshi.studentId);
              return (
                <li key={oshi.studentId} className={`favor-list__row${qualified ? ' favor-list__row--qualified' : ''}`}>
                  <span className="favor-list__name">
                    {s?.name ?? oshi.studentId}
                    {qualified && <span className="visually-hidden">（しきい値以上）</span>}
                  </span>
                  <LevelBadge favor={oshi.favor} level={oshi.level} compact />
                </li>
              );
            })}
          </ul>
        </details>
      )}
    </article>
  );
}
