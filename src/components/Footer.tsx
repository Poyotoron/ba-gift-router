const DATE_FORMAT = new Intl.DateTimeFormat('ja-JP', {
  timeZone: 'Asia/Tokyo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** データ取得日を日本時間の日付（YYYY/MM/DD）にする。読めない値なら null */
export function formatFetchedDate(iso: string | undefined): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : DATE_FORMAT.format(date);
}

export function Footer({ generatedAt }: { generatedAt?: string }) {
  const formatted = formatFetchedDate(generatedAt);
  return (
    <footer className="footer">
      <p>
        データ出典:{' '}
        <a href="https://schaledb.com/" target="_blank" rel="noopener noreferrer">
          SchaleDB
        </a>
        {formatted && <span>（データ取得日: {formatted}）</span>}
      </p>
      <p>このサイトは非公式のファンツールです。</p>
    </footer>
  );
}
