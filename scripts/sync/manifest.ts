// キャッシュの manifest.json の読み書きと検証

import { readFile } from 'node:fs/promises';
import { writeFileAtomic } from './fsutil.ts';

export type EntryStatus = 'ok' | 'failed';

export interface ManifestEntry {
  url: string;
  etag?: string;
  lastModified?: string;
  sha256?: string;
  size?: number;
  fetchedAt: string;
  status: EntryStatus;
  error?: string;
}

export interface Manifest {
  version: 1;
  updatedAt: string;
  entries: Record<string, ManifestEntry>;
}

export function emptyManifest(now: string = new Date().toISOString()): Manifest {
  return { version: 1, updatedAt: now, entries: {} };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

/** 1 件分のエントリを検証する。形が崩れていれば null を返し、そのエントリは未取得として扱う */
export function validateEntry(value: unknown): ManifestEntry | null {
  if (!isRecord(value)) return null;
  const { url, fetchedAt, status } = value;
  if (typeof url !== 'string' || typeof fetchedAt !== 'string') return null;
  if (status !== 'ok' && status !== 'failed') return null;
  const entry: ManifestEntry = { url, fetchedAt, status };
  const etag = optionalString(value.etag);
  const lastModified = optionalString(value.lastModified);
  const sha256 = optionalString(value.sha256);
  const error = optionalString(value.error);
  if (etag !== undefined) entry.etag = etag;
  if (lastModified !== undefined) entry.lastModified = lastModified;
  if (sha256 !== undefined) entry.sha256 = sha256;
  if (typeof value.size === 'number') entry.size = value.size;
  if (error !== undefined) entry.error = error;
  // 取得済みなのにハッシュがないエントリは信用しない
  if (status === 'ok' && sha256 === undefined) return null;
  return entry;
}

/** JSON テキストからマニフェストを復元する。壊れた部分は捨てて読める部分だけを残す */
export function parseManifest(text: string): Manifest {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return emptyManifest();
  }
  if (!isRecord(raw) || raw.version !== 1 || !isRecord(raw.entries)) return emptyManifest();
  const entries: Record<string, ManifestEntry> = {};
  for (const [key, value] of Object.entries(raw.entries)) {
    const entry = validateEntry(value);
    if (entry) entries[key] = entry;
  }
  return {
    version: 1,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date(0).toISOString(),
    entries,
  };
}

export async function readManifest(path: string): Promise<Manifest> {
  try {
    return parseManifest(await readFile(path, 'utf8'));
  } catch {
    return emptyManifest();
  }
}

export async function writeManifest(path: string, manifest: Manifest): Promise<void> {
  // キー順を固定して差分を読みやすくする
  const sorted: Record<string, ManifestEntry> = {};
  for (const key of Object.keys(manifest.entries).sort()) sorted[key] = manifest.entries[key]!;
  await writeFileAtomic(path, `${JSON.stringify({ ...manifest, entries: sorted }, null, 2)}\n`);
}
