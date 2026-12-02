// 表示用のラベル（SchaleDB の学園キーを日本語名に対応付ける）

const SCHOOL_LABELS: Record<string, string> = {
  Abydos: 'アビドス',
  Gehenna: 'ゲヘナ',
  Millennium: 'ミレニアム',
  Trinity: 'トリニティ',
  Hyakkiyako: '百鬼夜行',
  Shanhaijing: '山海経',
  RedWinter: 'レッドウィンター',
  Valkyrie: 'ヴァルキューレ',
  Arius: 'アリウス',
  SRT: 'SRT',
  Highlander: 'ハイランダー',
  WildHunt: 'ワイルドハント',
  Odyssey: 'オデュッセイア',
  Tokiwadai: '常盤台',
  Sakugawa: '柵川',
  ETC: 'その他',
};

export function schoolLabel(key: string): string {
  return SCHOOL_LABELS[key] ?? key;
}

/** 表示と絞り込みでは「その他」にまとめる学園（コラボ生徒の学園） */
const GROUPED_INTO_ETC = new Set(['Tokiwadai', 'Sakugawa']);

/** 表示と絞り込みに使う学園キー。コラボ生徒の学園は ETC（その他）にまとめる */
export function schoolGroup(key: string): string {
  return GROUPED_INTO_ETC.has(key) ? 'ETC' : key;
}

/** 学園の並び順（未知の学園は末尾にキー順で並べる） */
export function schoolOrder(keys: Iterable<string>): string[] {
  const known = Object.keys(SCHOOL_LABELS);
  return [...new Set(keys)].sort((a, b) => {
    const ia = known.indexOf(a);
    const ib = known.indexOf(b);
    if (ia === -1 && ib === -1) return a.localeCompare(b);
    if (ia === -1) return 1;
    if (ib === -1) return -1;
    return ia - ib;
  });
}

/** 検索用に文字列を正規化する（全角半角の統一、小文字化、ひらがなをカタカナに） */
export function normalizeForSearch(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60))
    .replace(/[\s・（）()]/g, '');
}
