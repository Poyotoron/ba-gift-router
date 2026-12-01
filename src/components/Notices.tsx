// 画面上部の非ブロッキング通知

import { useState } from 'react';
import { useStore, type Notice } from '../state/store.ts';

function downloadText(text: string, filename: string) {
  const blob = new Blob([text], { type: 'text/plain' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function CorruptDataActions({ raw }: { raw: string }) {
  const [copied, setCopied] = useState<'idle' | 'ok' | 'failed'>('idle');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(raw);
      setCopied('ok');
    } catch {
      setCopied('failed');
    }
  };
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  return (
    <>
      <button type="button" className="btn btn--small" onClick={() => downloadText(raw, `ba-gift-router-corrupt-${stamp}.txt`)}>
        元のデータを保存
      </button>
      <button type="button" className="btn btn--small" onClick={copy}>
        元のデータをコピー
      </button>
      {copied === 'ok' && <span className="notice__sub">コピーしました</span>}
      {copied === 'failed' && <span className="notice__sub">コピーできませんでした</span>}
    </>
  );
}

function NoticeRow({ notice }: { notice: Notice }) {
  const { dispatch, requestImport } = useStore();
  const prev = notice.prevRestore;
  return (
    <div className={`notice notice--${notice.kind}`}>
      <span className="notice__text">{notice.message}</span>
      {prev && (
        // 直前のバックアップ（:prev）は、確認ダイアログを経てから復元する
        <button type="button" className="btn btn--small" onClick={() => requestImport('prev', prev)}>
          直前のバックアップから復元
        </button>
      )}
      {notice.corruptRaw !== undefined && <CorruptDataActions raw={notice.corruptRaw} />}
      <button
        type="button"
        className="icon-btn"
        aria-label="通知を閉じる"
        onClick={() => dispatch({ type: 'dismissNotice', id: notice.id })}
      >
        ×
      </button>
    </div>
  );
}

export function Notices() {
  const { state } = useStore();
  if (state.notices.length === 0) return null;
  return (
    <div className="notices" role="status" aria-live="polite">
      {state.notices.map((n) => (
        <NoticeRow key={n.id} notice={n} />
      ))}
    </div>
  );
}
