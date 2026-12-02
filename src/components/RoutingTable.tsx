// 配布一覧タブ: 贈り物基準と生徒基準の切替、並べ替え

import { useMemo, useState } from 'react';
import type { Student } from '../data/types.ts';
import { sortGifts, type SortableGift } from '../domain/giftSort.ts';
import type { OshiFavor } from '../domain/oshiFavor.ts';
import type { ResolvedOshi } from '../domain/priority.ts';
import { groupByAssignee, strategyText, type RouteResult } from '../domain/routing.ts';
import type { Settings } from '../state/migrate.ts';
import { GiftSortSelect } from './GiftSortSelect.tsx';
import { GiftIcon, StudentIcon } from './Icons.tsx';
import { LevelBadge, TierChip } from './LevelBadge.tsx';
import { UnassignedStatus } from './UnassignedStatus.tsx';

type ViewMode = 'gift' | 'student';

interface Props {
  routes: RouteResult[];
  settings: Settings;
  studentsById: Map<number, Student>;
  oshiById: Map<number, ResolvedOshi<Student>>;
}

const routeSortable = (r: RouteResult): SortableGift => ({ gift: r.gift, assigneeRank: r.assignee?.rank ?? null });

export function RoutingTable({ routes, settings, studentsById, oshiById }: Props) {
  const [mode, setMode] = useState<ViewMode>('gift');
  const sort = settings.giftSort;

  const sorted = useMemo(() => sortGifts(routes, sort, routeSortable), [routes, sort]);
  // 生徒カードの並び（ランク順）は変えず、カード内の贈り物だけを並べ替える
  const grouped = useMemo(
    () =>
      groupByAssignee(routes).map((g) => ({
        ...g,
        gifts: sortGifts(g.gifts, sort, (x) => ({ gift: x.gift, assigneeRank: g.rank })),
      })),
    [routes, sort],
  );
  const unassigned = useMemo(() => sorted.filter((r) => !r.assignee), [sorted]);

  const person = (o: OshiFavor, size = 36) => {
    const s = studentsById.get(o.studentId);
    const tier = oshiById.get(o.studentId)?.tier;
    return (
      <span className="person">
        {s && <StudentIcon student={s} size={size} decorative />}
        <span className="person__name">{s?.name ?? o.studentId}</span>
        {tier && <TierChip tier={tier} />}
        <LevelBadge favor={o.favor} level={o.level} compact />
      </span>
    );
  };

  return (
    <div className="routing">
      <div className="routing__controls">
        <div className="segmented" role="group" aria-label="表示の切替">
          <button type="button" aria-pressed={mode === 'gift'} onClick={() => setMode('gift')}>
            贈り物基準
          </button>
          <button type="button" aria-pressed={mode === 'student'} onClick={() => setMode('student')}>
            生徒基準
          </button>
        </div>
        <GiftSortSelect />
        <span className="routing__strategy">
          配布方針: SR {strategyText(settings.sr)}／SSR {strategyText(settings.ssr)}
        </span>
      </div>

      {mode === 'gift' ? (
        <table className="routing-table">
          <thead>
            <tr>
              <th scope="col">贈り物</th>
              <th scope="col">レアリティ</th>
              <th scope="col">配布先</th>
              <th scope="col">次点候補</th>
              <th scope="col">ボーナス差分</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((r) => (
              <tr key={r.gift.id} className={r.assignee ? '' : 'is-unassigned'}>
                <td data-label="贈り物">
                  <span className="gift-cell">
                    <GiftIcon gift={r.gift} size={48} />
                    <span>{r.gift.name}</span>
                  </span>
                </td>
                <td data-label="レアリティ">
                  <span className={`rarity rarity--${r.gift.rarity.toLowerCase()}`}>{r.gift.rarity}</span>
                </td>
                <td data-label="配布先">
                  {r.assignee ? person(r.assignee) : <UnassignedStatus route={r} studentsById={studentsById} />}
                </td>
                <td data-label="次点候補">
                  {r.runnersUp.length > 0 ? (
                    <ol className="runners">
                      {r.runnersUp.map((o) => (
                        <li key={o.studentId}>{person(o, 28)}</li>
                      ))}
                    </ol>
                  ) : (
                    <span className="muted">—</span>
                  )}
                </td>
                <td data-label="ボーナス差分">
                  {r.assignee ? <span className="bonus">+{r.assignee.bonus}</span> : <span className="muted">—</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="by-student">
          {grouped.length === 0 && <p className="empty">配布先が決まった贈り物はありません。</p>}
          {grouped.map((g) => {
            const s = studentsById.get(g.studentId);
            const tier = oshiById.get(g.studentId)?.tier;
            return (
              <section key={g.studentId} className="by-student__card">
                <h3 className="by-student__head">
                  {s && <StudentIcon student={s} size={44} decorative />}
                  <span>{s?.name}</span>
                  {tier && <TierChip tier={tier} />}
                  <span className="by-student__count">{g.gifts.length} 件</span>
                </h3>
                <ul className="by-student__gifts">
                  {g.gifts.map((x) => (
                    <li key={x.gift.id}>
                      <GiftIcon gift={x.gift} size={40} />
                      <span className="by-student__gift-name">{x.gift.name}</span>
                      <LevelBadge favor={x.favor} level={x.level} />
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
          {unassigned.length > 0 && (
            <section className="by-student__card by-student__card--none">
              <h3 className="by-student__head">配布先なし（{unassigned.length} 件）</h3>
              <ul className="by-student__gifts">
                {unassigned.map((r) => (
                  <li key={r.gift.id}>
                    <GiftIcon gift={r.gift} size={40} />
                    <span className="by-student__gift-name">{r.gift.name}</span>
                    <UnassignedStatus route={r} studentsById={studentsById} />
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
