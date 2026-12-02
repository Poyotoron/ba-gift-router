// 名前順の並べ替えに使う読みのキー（同期スクリプトとアプリの両方で使う）

/**
 * NFKC で正規化し、カタカナをひらがなに変え、空白と記号（＊・括弧など）を取り除く。
 * 長音「ー」は残す。
 */
export function toKanaKey(text: string): string {
  return text
    .normalize('NFKC')
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .replace(/[\s＊*・･（）()]/g, '');
}

/** ひらがなと長音「ー」だけでできているか */
export function isKanaKey(key: string): boolean {
  return /^[ぁ-ゖー]*$/.test(key);
}
