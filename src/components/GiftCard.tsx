// テイラーメイド仕分けの贈り物カード

import type { Student } from '../data/types.ts';
import type { TailorItem } from '../domain/tailorMade.ts';
import { GiftIcon, StudentIcon } from './Icons.tsx';
import { LevelBadge } from './LevelBadge.tsx';

interface Props {
  item: TailorItem;
  studentsById: Map<number, Student>;
}

export function GiftCard({ item, studentsById }: Props) {
  const { gift, best, verdict, qualifiedCount, all } = item;
  const bestStudent = best ? studentsById.get(best.studentId) : undefined;
  return (
    <article className={`gift-card gift-card--${verdict} gift-card--${gift.rarity.toLowerCase()}`}>
      <header className="gift-card__head">
        <GiftIcon gift={gift} size={64} />
        <div className="gift-card__title">
          <h4 className="gift-card__name">{gift.name}</h4>
          <span className={`rarity rarity--${gift.rarity.toLowerCase()}`}>{gift.rarity}</span>
        </div>
      </header>
      {best && bestStudent ? (
        <div className="gift-card__best">
          <StudentIcon student={bestStudent} size={36} decorative />
          <span className="gift-card__best-name">
            <span className="visually-hidden">{verdict === 'tailorOk' ? '参考: 推しの最大値 ' : '最良の推し '}</span>
            {bestStudent.name}
          </span>
          <LevelBadge favor={best.favor} level={best.level} />
        </div>
      ) : (
        <p className="gift-card__none">推しが未選択です</p>
      )}
      {verdict === 'keep' && <p className="gift-card__meta">しきい値以上の推し: {qualifiedCount} 人</p>}
      {verdict === 'tailorOk' && best && <p className="gift-card__meta">推しの最大値（参考）: +{best.favor}</p>}
      {all.length > 0 && (
        <details className="gift-card__details">
          <summary>全推しの好感度（{all.length} 人）</summary>
          <ul className="favor-list">
            {all.map((o) => {
              const s = studentsById.get(o.studentId);
              return (
                <li key={o.studentId} className="favor-list__row">
                  <span className="favor-list__name">{s?.name ?? o.studentId}</span>
                  <LevelBadge favor={o.favor} level={o.level} compact />
                </li>
              );
            })}
          </ul>
        </details>
      )}
    </article>
  );
}
