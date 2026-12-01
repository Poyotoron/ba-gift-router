export function Footer({ generatedAt }: { generatedAt?: string }) {
  const formatted = generatedAt
    ? new Date(generatedAt).toLocaleString('ja-JP', { dateStyle: 'medium', timeStyle: 'short' })
    : null;
  return (
    <footer className="footer">
      <p>
        データ出典:{' '}
        <a href="https://schaledb.com/" target="_blank" rel="noopener noreferrer">
          SchaleDB
        </a>
        {formatted && <span>（データ取得日時: {formatted}）</span>}
      </p>
      <p>Blue Archive © NEXON Games / Yostar</p>
      <p>このサイトは非公式のファンツールです。ゲームの運営会社とは関係ありません。</p>
    </footer>
  );
}
