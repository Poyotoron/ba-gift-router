// 公開先のサブパス（import.meta.env.BASE_URL）を前に付けたアセット URL を作る。
// ルート "/" から始まる URL を直接書かないよう、実行時に参照するファイルは必ずここを通す。

export function assetUrl(path: string): string {
  const base = import.meta.env.BASE_URL;
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return normalizedBase + path.replace(/^\/+/, '');
}

/** 同期済みデータ（public/schaledb/ 以下）の URL */
export function schaleAssetUrl(relativePath: string): string {
  return assetUrl(`schaledb/${relativePath}`);
}
