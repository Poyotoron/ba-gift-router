// 同期スクリプトとアプリの両方で使う、正規化済みデータセットの型定義

export type Rarity = 'SR' | 'SSR';

export interface Student {
  /** SchaleDB の生徒 ID */
  id: number;
  /** 日本版の表示名（衣装違いの表記を含む） */
  name: string;
  pathName: string;
  school: string;
  club: string;
  starGrade: number;
  /** 日本版で実装済みかどうか */
  released: boolean;
  favorTags: string[];
  favorUniqueTags: string[];
  /** 検索に使う文字列（名前、姓名、読み仮名、SchaleDB の検索タグ） */
  searchKeys: string[];
  /** schaledb/ からの相対パス（例: images/student/icon/10000.webp） */
  icon: string;
  /** SchaleDB の DefaultOrder（実装順。0 始まり） */
  defaultOrder: number;
  /** 名前順の並べ替えに使う読み（ひらがな）。同じ生徒の別衣装は同じ値になる */
  sortKey: string;
}

export interface Gift {
  /** SchaleDB のアイテム ID */
  id: number;
  name: string;
  desc: string;
  rarity: Rarity;
  quality: number;
  /** 反応段階「普通」での好感度上昇量 */
  expValue: number;
  tags: string[];
  /** schaledb/ からの相対パス（例: images/item/icon/item_icon_favor_0.webp） */
  icon: string;
  /** 日本版で製造（クラフト）により入手できるか */
  craftable: boolean;
}

export interface Dataset {
  schemaVersion: 1;
  source: {
    name: 'SchaleDB';
    url: string;
    region: 'jp';
  };
  /** 全生徒に共通で一致する贈り物タグ */
  commonFavorTags: string[];
  students: Student[];
  gifts: Gift[];
  generatedAt: string;
}

export interface VersionInfo {
  schemaVersion: 1;
  contentHash: string;
  datasetHash: string;
  imagesHash: string;
  imageCount: number;
  imagesFailed: number;
  /** 取得できなかった画像の相対パス（ソート済み） */
  failedImages: string[];
  generatedAt: string;
}
