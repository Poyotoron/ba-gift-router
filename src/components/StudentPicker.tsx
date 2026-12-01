// 生徒ピッカー: 検索、学園フィルタ、「選択中のみ」切替、クリックで推しの追加・解除

import { useDeferredValue, useMemo, useState } from 'react';
import { normalizeForSearch, schoolLabel, schoolOrder } from '../data/labels.ts';
import type { Student } from '../data/types.ts';
import { addStudent, removeStudent, type Tier } from '../domain/priority.ts';
import { useStore } from '../state/store.ts';
import { StudentIcon } from './Icons.tsx';
import { TierChip } from './LevelBadge.tsx';

interface Props {
  students: Student[];
  oshiTier: Map<number, Tier>;
}

export function StudentPicker({ students, oshiTier }: Props) {
  const { state, edit } = useStore();
  const showUnreleased = state.app.settings.showUnreleased;
  const [query, setQuery] = useState('');
  const [school, setSchool] = useState('');
  const [selectedOnly, setSelectedOnly] = useState(false);
  const deferredQuery = useDeferredValue(query);

  const searchIndex = useMemo(
    () => new Map(students.map((s) => [s.id, s.searchKeys.map(normalizeForSearch).join('\n')])),
    [students],
  );
  const schools = useMemo(() => schoolOrder(students.map((s) => s.school)), [students]);

  const visible = useMemo(() => {
    const q = normalizeForSearch(deferredQuery);
    return students.filter((s) => {
      if (!showUnreleased && !s.released && !oshiTier.has(s.id)) return false;
      if (school && s.school !== school) return false;
      if (selectedOnly && !oshiTier.has(s.id)) return false;
      if (q && !searchIndex.get(s.id)!.includes(q)) return false;
      return true;
    });
  }, [students, deferredQuery, school, selectedOnly, showUnreleased, oshiTier, searchIndex]);

  const toggle = (id: number) => {
    edit((app) => {
      const tiers = oshiTier.has(id) ? removeStudent(app.tiers, id) : addStudent(app.tiers, id);
      return tiers === app.tiers ? app : { ...app, tiers };
    });
  };

  return (
    <section className="panel picker" aria-labelledby="picker-heading">
      <h2 id="picker-heading" className="panel__title">
        生徒を選ぶ
      </h2>
      <div className="picker__filters">
        <label className="field field--grow">
          <span className="field__label">名前・読みで検索</span>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="例: ホシノ、水着、りくはちま"
          />
        </label>
        <label className="field">
          <span className="field__label">学園</span>
          <select value={school} onChange={(e) => setSchool(e.target.value)}>
            <option value="">すべて</option>
            {schools.map((key) => (
              <option key={key} value={key}>
                {schoolLabel(key)}
              </option>
            ))}
          </select>
        </label>
        <label className="toggle">
          <input type="checkbox" checked={selectedOnly} onChange={(e) => setSelectedOnly(e.target.checked)} />
          <span>選択中のみ</span>
        </label>
      </div>
      <p className="picker__count" aria-live="polite">
        {visible.length} 人を表示中（推し {oshiTier.size} 人）
      </p>
      <ul className="picker__grid">
        {visible.map((s) => {
          const tier = oshiTier.get(s.id);
          return (
            <li key={s.id} className="picker__item">
              <button
                type="button"
                className={`student-tile${tier ? ' is-selected' : ''}`}
                aria-pressed={tier !== undefined}
                onClick={() => toggle(s.id)}
                title={tier ? `${s.name}を推しから外す` : `${s.name}を推しに追加`}
              >
                <StudentIcon student={s} size={56} decorative />
                <span className="student-tile__name">{s.name}</span>
                {!s.released && <span className="student-tile__note">未実装</span>}
                {tier && <TierChip tier={tier} />}
              </button>
            </li>
          );
        })}
      </ul>
      {visible.length === 0 && <p className="empty">条件に合う生徒がいません。</p>}
    </section>
  );
}
