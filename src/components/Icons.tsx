// 生徒・贈り物のアイコン。読み込みに失敗したらプレースホルダを表示する

import { useState } from 'react';
import { schaleAssetUrl } from '../assetUrl.ts';
import type { Gift, Student } from '../data/types.ts';

interface ImgProps {
  src: string;
  alt: string;
  width: number;
  height: number;
  className?: string;
  placeholder: string;
}

export function SafeImg({ src, alt, width, height, className, placeholder }: ImgProps) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <span
        className={`img-placeholder ${className ?? ''}`}
        style={{ width, height }}
        role="img"
        aria-label={alt}
      >
        {placeholder}
      </span>
    );
  }
  return (
    <img
      className={className}
      src={src}
      alt={alt}
      width={width}
      height={height}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
    />
  );
}

export function StudentIcon({ student, size = 48, decorative = false }: { student: Student; size?: number; decorative?: boolean }) {
  return (
    <SafeImg
      className="student-icon"
      src={schaleAssetUrl(student.icon)}
      alt={decorative ? '' : student.name}
      width={size}
      height={size}
      placeholder={student.name.slice(0, 1)}
    />
  );
}

export function GiftIcon({ gift, size = 56 }: { gift: Gift; size?: number }) {
  // 贈り物アイコンは 146x116 の横長
  const height = Math.round((size * 116) / 146);
  return (
    <SafeImg
      className={`gift-icon gift-icon--${gift.rarity.toLowerCase()}`}
      src={schaleAssetUrl(gift.icon)}
      alt=""
      width={size}
      height={height}
      placeholder="?"
    />
  );
}

export function UnknownStudentIcon({ size = 48 }: { size?: number }) {
  return (
    <span className="img-placeholder student-icon" style={{ width: size, height: size }} aria-hidden="true">
      ?
    </span>
  );
}
