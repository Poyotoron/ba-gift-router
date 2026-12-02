// 同期スクリプトのテスト用ヘルパー（HTTP をモックする偽の SchaleDB）

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FetchLike } from './http.ts';
import type { Logger } from './run.ts';

export const fixtureStudents = {
  '10000': {
    Id: 10000,
    DefaultOrder: 0,
    Name: 'アル',
    PathName: 'aru',
    School: 'Gehenna',
    Club: 'Kohshinjo68',
    StarGrade: 3,
    IsReleased: [true, true, true],
    FavorItemTags: ['ak', 'aV'],
    FavorItemUniqueTags: ['BD'],
    FavorAlts: [10031],
    SearchTags: [],
    FamilyName: '陸八魔',
    PersonalName: 'アル',
    FamilyNameRuby: 'りくはちま',
    PersonalNameRuby: '',
  },
  '10098': {
    Id: 10098,
    DefaultOrder: 188,
    Name: 'ホシノ（臨戦）',
    PathName: 'hoshino_battle',
    School: 'Abydos',
    Club: 'Countermeasure',
    StarGrade: 3,
    IsReleased: [true, true, true],
    FavorItemTags: ['ak', 'as'],
    FavorItemUniqueTags: ['Gi', 'GJ'],
    StyleId: 0,
    SearchTags: ['臨戦ホシノ'],
    FamilyName: '小鳥遊',
    PersonalName: 'ホシノ',
    FamilyNameRuby: 'たかなし',
    PersonalNameRuby: '',
  },
  '10099': {
    Id: 10099,
    DefaultOrder: 189,
    Name: 'ホシノ（臨戦）',
    PathName: 'hoshino_battle_dealer',
    School: 'Abydos',
    Club: 'Countermeasure',
    StarGrade: 3,
    IsReleased: [true, true, false],
    FavorItemTags: ['ak', 'as'],
    FavorItemUniqueTags: ['Gi', 'GJ'],
    StyleId: 1,
  },
  '20000': {
    Id: 20000,
    DefaultOrder: 300,
    Name: 'ミジッソウ',
    PathName: 'unreleased',
    School: 'ETC',
    Club: 'Emptyclub',
    StarGrade: 1,
    IsReleased: [false, true, false],
    FavorItemTags: ['aJ'],
    FavorItemUniqueTags: ['zz'],
  },
};

export const fixtureItems = {
  '5000': {
    Id: 5000,
    IsReleased: [true, true, true],
    Category: 'Favor',
    Rarity: 'SR',
    Quality: 3,
    Tags: ['K', 'DV', 'aK', 'ap'],
    ExpValue: 20,
    Craftable: [true, true, true],
    Icon: 'item_icon_favor_0',
    Name: 'ウェーブキャットの枕',
    Desc: 'テスト用',
  },
  '5100': {
    Id: 5100,
    IsReleased: [true, true, true],
    Category: 'Favor',
    Rarity: 'SSR',
    Quality: 4,
    Tags: ['K', 'Dv', 'BC', 'ak'],
    ExpValue: 60,
    Craftable: [true, true, true],
    Icon: 'item_icon_favor_lv2_0',
    Name: 'レースの枕',
    Desc: 'テスト用',
  },
  '5200': {
    Id: 5200,
    IsReleased: [false, true, true],
    Category: 'Favor',
    Rarity: 'SR',
    Quality: 3,
    Tags: ['K'],
    ExpValue: 20,
    Icon: 'item_icon_favor_future',
    Name: '未実装の贈り物',
    Desc: '',
  },
  '1': {
    Id: 1,
    IsReleased: [true, true, true],
    Category: 'Material',
    Rarity: 'N',
    Icon: 'item_icon_material',
    Name: '素材',
  },
};

export const fixtureConfig = { Regions: [{ Name: 'Jp' }], CommonFavorItemTags: ['BC', 'Bc', 'ew'] };

export interface FakeResource {
  body: string | Uint8Array;
  etag?: string;
  contentType?: string;
}

export interface FakeServer {
  resources: Map<string, FakeResource>;
  /** URL ごとの残りの強制エラー応答 */
  failures: Map<string, Array<number | 'network'>>;
  requests: Array<{ url: string; headers: Headers }>;
  offline: boolean;
  fetch: FetchLike;
}

export const ORIGIN = 'https://schaledb.com/';

export function createFakeServer(): FakeServer {
  const server: FakeServer = {
    resources: new Map(),
    failures: new Map(),
    requests: [],
    offline: false,
    fetch: async (input, init) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      server.requests.push({ url, headers });
      if (server.offline) throw new TypeError('fetch failed');
      const queue = server.failures.get(url);
      const forced = queue?.shift();
      if (forced === 'network') throw new TypeError('fetch failed');
      if (typeof forced === 'number') {
        return new Response('error', { status: forced, headers: forced === 429 ? { 'Retry-After': '1' } : {} });
      }
      const resource = server.resources.get(url.split('?')[0]!);
      if (!resource) return new Response('not found', { status: 404 });
      if (resource.etag && headers.get('If-None-Match') === resource.etag) {
        return new Response(null, { status: 304, headers: { ETag: resource.etag } });
      }
      const responseHeaders: Record<string, string> = {
        'Content-Type': resource.contentType ?? 'application/json',
      };
      if (resource.etag) responseHeaders.ETag = resource.etag;
      const body = typeof resource.body === 'string' ? resource.body : new Uint8Array(resource.body);
      return new Response(body, { status: 200, headers: responseHeaders });
    },
  };
  return server;
}

/** 生徒と贈り物のフィクスチャを、SchaleDB と同じ URL で配信する */
export function seedSchaleDb(
  server: FakeServer,
  data: { students?: unknown; items?: unknown; config?: unknown } = {},
) {
  const set = (path: string, body: unknown, etag: string) =>
    server.resources.set(ORIGIN + path, { body: JSON.stringify(body), etag });
  set('data/jp/students.min.json', data.students ?? fixtureStudents, '"s1"');
  set('data/jp/items.min.json', data.items ?? fixtureItems, '"i1"');
  set('data/config.min.json', data.config ?? fixtureConfig, '"c1"');
  for (const path of [
    'images/student/icon/10000.webp',
    'images/student/icon/10098.webp',
    'images/student/icon/20000.webp',
    'images/item/icon/item_icon_favor_0.webp',
    'images/item/icon/item_icon_favor_lv2_0.webp',
  ]) {
    server.resources.set(ORIGIN + path, {
      body: new TextEncoder().encode(`webp:${path}`),
      etag: `"${path}"`,
      contentType: 'image/webp',
    });
  }
}

export function isImageRequest(url: string): boolean {
  return url.startsWith(`${ORIGIN}images/`);
}

export async function makeTempRoot(): Promise<{ root: string; cleanup: () => Promise<void> }> {
  const root = await mkdtemp(join(tmpdir(), 'ba-gift-router-sync-'));
  return { root, cleanup: () => rm(root, { recursive: true, force: true }) };
}

export function silentLogger(): Logger & { warnings: string[]; infos: string[] } {
  const warnings: string[] = [];
  const infos: string[] = [];
  return {
    warnings,
    infos,
    info: (m) => infos.push(m),
    warn: (m) => warnings.push(m),
  };
}

export const noSleep = async () => undefined;
