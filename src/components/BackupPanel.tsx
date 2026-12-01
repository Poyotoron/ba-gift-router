// 設定ドロワー内の「バックアップ」セクション
// JSON のエクスポート・インポート、バックアップコードのコピーと貼り付けによる復元

import { useRef, useState } from 'react';
import { buildRestoreUrl, decodeBackupCode, encodeBackupCode } from '../state/backupCode.ts';
import { migrateState, toPersisted } from '../state/migrate.ts';
import { useStore } from '../state/store.ts';

function todayStamp(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}${m}${d}`;
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function BackupPanel() {
  const { state, requestImport, dispatch } = useStore();
  const [code, setCode] = useState('');
  const [message, setMessage] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const exportJson = () => {
    const data = toPersisted(state.app, state.preserved, new Date().toISOString());
    const blob = new Blob([`${JSON.stringify(data, null, 2)}\n`], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ba-gift-router-backup-${todayStamp()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMessage('JSON ファイルを書き出しました。');
  };

  const importJson = async (file: File) => {
    try {
      const parsed: unknown = JSON.parse(await file.text());
      requestImport('file', migrateState(parsed));
      setMessage('');
    } catch {
      dispatch({ type: 'notify', notice: { kind: 'warning', message: 'JSON ファイルを読み込めませんでした。' } });
    }
  };

  const copyCode = async () => {
    const text = encodeBackupCode(state.app);
    setCode(text);
    setMessage((await copyText(text)) ? 'バックアップコードをコピーしました。' : '下の欄のコードを手動でコピーしてください。');
  };

  const copyUrl = async () => {
    const base = window.location.origin + window.location.pathname;
    const url = buildRestoreUrl(base, state.app);
    setMessage((await copyText(url)) ? '復元用 URL をコピーしました。' : 'コピーできませんでした。');
  };

  const restoreCode = () => {
    const decoded = decodeBackupCode(code);
    if (!decoded.ok) {
      setMessage(decoded.error);
      return;
    }
    setMessage('');
    requestImport('code', decoded.result);
  };

  return (
    <details className="backup">
      <summary>バックアップ</summary>
      <div className="backup__body">
        <p className="backup__note">
          推しと設定はこのブラウザに保存されます。ブラウザのデータ削除に備えて、ときどき書き出しておくと安心です。
        </p>
        <div className="backup__row">
          <button type="button" className="btn btn--small" onClick={exportJson}>
            JSON を書き出す
          </button>
          <button type="button" className="btn btn--small" onClick={() => fileRef.current?.click()}>
            JSON を読み込む
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void importJson(file);
              e.target.value = '';
            }}
          />
        </div>
        <div className="backup__row">
          <button type="button" className="btn btn--small" onClick={copyCode}>
            バックアップコードをコピー
          </button>
          <button type="button" className="btn btn--small" onClick={copyUrl}>
            復元用 URL をコピー
          </button>
        </div>
        <label className="field">
          <span className="field__label">バックアップコード</span>
          <textarea rows={3} value={code} onChange={(e) => setCode(e.target.value)} placeholder="BAGR1. から始まるコードを貼り付け" spellCheck={false} />
        </label>
        <button type="button" className="btn btn--small" onClick={restoreCode} disabled={code.trim() === ''}>
          コードから復元
        </button>
        {message && (
          <p className="backup__message" role="status">
            {message}
          </p>
        )}
      </div>
    </details>
  );
}
