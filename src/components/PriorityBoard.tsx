// 優先度ボード: 4 つのティアの列。ドラッグ＆ドロップ（マウス・タッチ・キーボード）と、
// ボタンやセレクトによる代替操作の両方で並べ替えられる。

import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useDroppable,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useEffect, useRef, useState } from 'react';
import type { Student } from '../data/types.ts';
import {
  canMoveDown,
  canMoveUp,
  findStudent,
  moveDown,
  moveUp,
  removeStudent,
  setTier,
  TIER_LABELS,
  TIERS,
  type Tier,
  type Tiers,
} from '../domain/priority.ts';
import { useStore } from '../state/store.ts';
import {
  decideDragEnd,
  itemKey,
  parseItem,
  pointerAwareCollision,
  previewOnDragOver,
  resolveTarget,
  TIER_PREFIX,
} from './dragLogic.ts';
import { StudentIcon, UnknownStudentIcon } from './Icons.tsx';

interface Props {
  studentsById: Map<number, Student>;
}

export function PriorityBoard({ studentsById }: Props) {
  const { state, edit, dispatch } = useStore();
  const tiers = state.app.tiers;
  // ドラッグ中だけ使う仮の並び（ドロップで確定、キャンセルで破棄）
  const [draft, setDraft] = useState<Tiers | null>(null);
  const [activeId, setActiveId] = useState<number | null>(null);
  /** ドラッグ開始時の並び。ドラッグ中に外部で並びが変わったかの判定に使う */
  const startTiersRef = useRef<Tiers | null>(null);
  /** ドラッグ開始時の tiersVersion。確定時に渡し、途中で並びが変わっていれば reducer 側で無視させる */
  const dragStartTiersVersionRef = useRef<number | null>(null);
  const view = draft ?? tiers;

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const nameOf = (id: number) => studentsById.get(id)?.name ?? `不明な生徒 (ID: ${id})`;
  const describe = (tiersNow: Tiers, id: number) => {
    const pos = findStudent(tiersNow, id);
    return pos ? `${TIER_LABELS[pos.tier]}の ${pos.index + 1} 番目` : '';
  };

  const commit = (update: (t: Tiers) => Tiers) =>
    edit((app) => {
      const next = update(app.tiers);
      return next === app.tiers ? app : { ...app, tiers: next };
    });

  const resetDrag = () => {
    startTiersRef.current = null;
    dragStartTiersVersionRef.current = null;
    setDraft(null);
    setActiveId(null);
  };

  // ドラッグ中に別タブとの同期などで並びが変わったら、仮の並びを捨てる
  useEffect(() => {
    if (startTiersRef.current !== null && startTiersRef.current !== tiers) {
      setDraft(null);
    }
  }, [tiers]);

  const onDragStart = ({ active }: DragStartEvent) => {
    startTiersRef.current = tiers;
    dragStartTiersVersionRef.current = state.tiersVersion;
    setActiveId(parseItem(active.id));
    setDraft(tiers);
  };

  const onDragOver = ({ active, over }: DragOverEvent) => {
    if (startTiersRef.current !== tiers) return;
    // 別のティアに入ったら、その場で仮の並びに移しておく
    setDraft((current) => previewOnDragOver(current ?? tiers, active.id, over?.id ?? null));
  };

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    const startTiers = startTiersRef.current;
    const expectedTiersVersion = dragStartTiersVersionRef.current ?? undefined;
    const decision = startTiers
      ? decideDragEnd({
          activeKey: active.id,
          overKey: over?.id ?? null,
          preview: draft ?? startTiers,
          startTiers,
          latestTiers: tiers,
        })
      : ({ type: 'cancel', reason: 'unknown' } as const);
    resetDrag();
    if (decision.type === 'move') {
      // 最新の状態に対して「どの生徒をどこへ」だけを適用する
      dispatch({ type: 'moveOshi', id: decision.id, tier: decision.tier, index: decision.index, expectedTiersVersion });
    }
  };

  const onDragCancel = () => {
    resetDrag();
  };

  const announcements: Announcements = {
    onDragStart: ({ active }) => {
      const id = parseItem(active.id);
      return id === null ? undefined : `${nameOf(id)}を持ち上げました。${describe(tiers, id)}にいます。`;
    },
    onDragOver: ({ active, over }) => {
      const id = parseItem(active.id);
      if (id === null) return undefined;
      if (!over) return `${nameOf(id)}はドロップできる場所の外にあります。`;
      const to = resolveTarget(view, over.id);
      return to ? `${nameOf(id)}を${TIER_LABELS[to.tier]}の ${to.index + 1} 番目へ移動中です。` : undefined;
    },
    onDragEnd: ({ active, over }) => {
      const id = parseItem(active.id);
      if (id === null) return undefined;
      if (!over) return `${nameOf(id)}を元の位置に戻しました。`;
      const to = resolveTarget(view, over.id);
      return to ? `${nameOf(id)}を${TIER_LABELS[to.tier]}の ${to.index + 1} 番目に置きました。` : undefined;
    },
    onDragCancel: ({ active }) => {
      const id = parseItem(active.id);
      return id === null ? undefined : `移動を取り消しました。${nameOf(id)}は元の位置に戻りました。`;
    },
  };

  const total = TIERS.reduce((n, t) => n + view[t].length, 0);

  return (
    <section className="panel board" aria-labelledby="board-heading">
      <h2 id="board-heading" className="panel__title">
        推しの優先度
      </h2>
      <p className="board__help">
        ドラッグ、またはつまみにフォーカスして Space で持ち上げ、矢印キーで移動、Space で確定できます。各カードのボタンでも並べ替えられます。
      </p>
      {total === 0 && <p className="empty">左の一覧から推しの生徒を選んでください。</p>}
      <DndContext
        sensors={sensors}
        collisionDetection={pointerAwareCollision}
        onDragStart={onDragStart}
        onDragOver={onDragOver}
        onDragEnd={onDragEnd}
        onDragCancel={onDragCancel}
        accessibility={{
          announcements,
          screenReaderInstructions: {
            draggable:
              'Space または Enter で持ち上げ、矢印キーで移動し、もう一度 Space または Enter で置きます。Escape で取り消します。',
          },
        }}
      >
        <div className="board__columns">
          {TIERS.map((tier) => (
            <TierColumn
              key={tier}
              tier={tier}
              ids={view[tier]}
              tiers={view}
              studentsById={studentsById}
              onMoveUp={(id) => commit((t) => moveUp(t, id))}
              onMoveDown={(id) => commit((t) => moveDown(t, id))}
              onSetTier={(id, to) => commit((t) => setTier(t, id, to))}
              onRemove={(id) => commit((t) => removeStudent(t, id))}
            />
          ))}
        </div>
        <DragOverlay>
          {activeId !== null ? (
            <div className="oshi-card oshi-card--overlay">
              <CardIdentity id={activeId} student={studentsById.get(activeId) ?? null} />
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>
    </section>
  );
}

interface ColumnProps {
  tier: Tier;
  ids: number[];
  tiers: Tiers;
  studentsById: Map<number, Student>;
  onMoveUp: (id: number) => void;
  onMoveDown: (id: number) => void;
  onSetTier: (id: number, tier: Tier) => void;
  onRemove: (id: number) => void;
}

function TierColumn({ tier, ids, tiers, studentsById, ...handlers }: ColumnProps) {
  const { setNodeRef, isOver } = useDroppable({ id: `${TIER_PREFIX}${tier}` });
  return (
    <div className={`tier-column tier-column--${tier}${isOver ? ' is-over' : ''}`}>
      <h3 className="tier-column__title">
        {TIER_LABELS[tier]} <span className="tier-column__count">{ids.length}</span>
      </h3>
      <SortableContext items={ids.map(itemKey)} strategy={verticalListSortingStrategy}>
        <ol ref={setNodeRef} className="tier-column__list" aria-label={`${TIER_LABELS[tier]}の推し`}>
          {ids.map((id) => (
            <OshiCard key={id} id={id} tier={tier} tiers={tiers} student={studentsById.get(id) ?? null} {...handlers} />
          ))}
          {ids.length === 0 && <li className="tier-column__empty">ここにドロップ</li>}
        </ol>
      </SortableContext>
    </div>
  );
}

function CardIdentity({ id, student }: { id: number; student: Student | null }) {
  return (
    <span className="oshi-card__identity">
      {student ? <StudentIcon student={student} size={40} decorative /> : <UnknownStudentIcon size={40} />}
      <span className="oshi-card__name">{student ? student.name : `不明な生徒 (ID: ${id})`}</span>
    </span>
  );
}

interface CardProps extends Omit<ColumnProps, 'ids' | 'studentsById'> {
  id: number;
  student: Student | null;
}

function OshiCard({ id, tier, tiers, student, onMoveUp, onMoveDown, onSetTier, onRemove }: CardProps) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: itemKey(id),
  });
  const name = student ? student.name : `不明な生徒 (ID: ${id})`;
  return (
    <li
      ref={setNodeRef}
      className={`oshi-card${isDragging ? ' is-dragging' : ''}${student ? '' : ' oshi-card--unknown'}`}
      style={{ transform: CSS.Transform.toString(transform), transition }}
    >
      <button
        type="button"
        ref={setActivatorNodeRef}
        className="oshi-card__handle"
        aria-label={`${name}を並べ替え`}
        {...attributes}
        {...listeners}
      >
        <span aria-hidden="true">⠿</span>
      </button>
      <CardIdentity id={id} student={student} />
      {!student && <span className="oshi-card__note">データにない生徒です。計算には含めません。</span>}
      <span className="oshi-card__actions">
        <button type="button" className="icon-btn" onClick={() => onMoveUp(id)} disabled={!canMoveUp(tiers, id)} aria-label={`${name}を上へ`}>
          ↑
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={() => onMoveDown(id)}
          disabled={!canMoveDown(tiers, id)}
          aria-label={`${name}を下へ`}
        >
          ↓
        </button>
        <select
          className="oshi-card__tier"
          value={tier}
          onChange={(e) => onSetTier(id, e.target.value as Tier)}
          aria-label={`${name}のティア`}
        >
          {TIERS.map((t) => (
            <option key={t} value={t}>
              {TIER_LABELS[t]}
            </option>
          ))}
        </select>
        <button type="button" className="icon-btn icon-btn--danger" onClick={() => onRemove(id)} aria-label={`${name}を推しから外す`}>
          ×
        </button>
      </span>
    </li>
  );
}
