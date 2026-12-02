// 配布先がない贈り物の状態と、参考になる推し（推しの中で最大の好感度）の表示

import type { Student } from '../data/types.ts';
import type { RouteResult } from '../domain/routing.ts';

export const STATUS_TEXT: Record<Exclude<RouteResult['status'], 'assigned'>, string> = {
  toTailor: 'テイラーメイドへ',
  anyone: '誰に渡しても同じ',
  noneQualified: 'しきい値以上の推しなし',
  noOshi: '推しが未選択',
};

export function UnassignedStatus({ route, studentsById }: { route: RouteResult; studentsById: Map<number, Student> }) {
  const text = STATUS_TEXT[route.status as keyof typeof STATUS_TEXT];
  const ref = route.reference;
  return (
    <span className="status">
      <strong className={`status__text status__text--${route.status}`}>{text}</strong>
      {ref && route.status !== 'noOshi' && (
        <span className="status__ref">
          参考: {studentsById.get(ref.studentId)?.name ?? ref.studentId} +{ref.favor}
        </span>
      )}
    </span>
  );
}
