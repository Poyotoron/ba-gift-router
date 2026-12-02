// ヘッダのロゴマーク（public/favicon.svg と同じ図案）
// シアンの角丸正方形に、白いリング（光輪）と、贈り物の箱を表すダイヤと十字のリボンを重ねたオリジナルの図案

import { useId } from 'react';

export function BrandMark({ size = 28 }: { size?: number }) {
  const gradientId = `${useId()}-bg`;
  return (
    <svg className="brand__mark" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#12B6F0" />
          <stop offset="1" stopColor="#56D4FF" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="7" fill={`url(#${gradientId})`} />
      <ellipse cx="16" cy="8.2" rx="7.2" ry="2.6" fill="none" stroke="#fff" strokeWidth="2.2" />
      <path d="M4 19.5h4.5M23.5 19.5H28" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M16 12.5 23 19.5 16 26.5 9 19.5Z" fill="#fff" />
      <path d="M16 12.5v14M9 19.5h14" stroke="#12B6F0" strokeWidth="1.6" />
      <path d="M25.5 3.5l.7 1.6 1.6.7-1.6.7-.7 1.6-.7-1.6-1.6-.7 1.6-.7z" fill="#fff" />
    </svg>
  );
}
