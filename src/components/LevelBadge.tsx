import { LEVEL_LABELS, type FavorLevel } from '../domain/favor.ts';
import { TIER_LABELS, type Tier } from '../domain/priority.ts';

/** 反応段階ごとに色分けした好感度バッジ */
export function LevelBadge({ favor, level, compact = false }: { favor: number; level: FavorLevel; compact?: boolean }) {
  return (
    <span className={`level-badge level-${level}`} title={LEVEL_LABELS[level]}>
      <span className="level-badge__favor">+{favor}</span>
      {!compact && <span className="level-badge__label">{LEVEL_LABELS[level]}</span>}
    </span>
  );
}

export function TierChip({ tier }: { tier: Tier }) {
  return <span className={`tier-chip tier-chip--${tier}`}>{TIER_LABELS[tier]}</span>;
}
