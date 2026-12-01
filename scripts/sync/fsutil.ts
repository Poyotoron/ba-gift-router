// ファイル操作の補助（一時ファイル経由のアトミックな書き込み、パスの検証など）

import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';

let tmpCounter = 0;

/**
 * 同じディレクトリの一時ファイルに書いてから rename で置き換える。
 * 書き込みに失敗した場合は一時ファイルを消し、元のファイルには手を付けない。
 */
export async function writeFileAtomic(path: string, data: string | Uint8Array): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  tmpCounter += 1;
  const tmp = `${path}.${process.pid}.${tmpCounter}.tmp`;
  try {
    await writeFile(tmp, data);
    await renameWithRetry(tmp, path);
  } catch (error) {
    await rm(tmp, { force: true }).catch(() => undefined);
    throw error;
  }
}

const RETRYABLE_RENAME_CODES = new Set(['EPERM', 'EACCES', 'EBUSY']);

/**
 * 失敗したら再試行する rename。Windows ではウイルス対策ソフトやインデクサが作成直後のファイルを
 * 一時的に開いていて、rename が EPERM などで失敗することがあるため、少し待って再試行する。
 */
export async function renameWithRetry(from: string, to: string, attempts = 10): Promise<void> {
  for (let i = 0; ; i += 1) {
    try {
      await rename(from, to);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (i >= attempts - 1 || !code || !RETRYABLE_RENAME_CODES.has(code)) throw error;
      await new Promise((r) => setTimeout(r, 20 * (i + 1)));
    }
  }
}

export async function fileExists(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

export function sha256Hex(data: string | Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

/** ファイルの SHA-256 を返す。読めなければ null */
export async function fileSha256(path: string): Promise<string | null> {
  try {
    return sha256Hex(await readFile(path));
  } catch {
    return null;
  }
}

/**
 * baseDir の中に収まる相対パスだけを絶対パスに変換する。
 * ".." や絶対パスでディレクトリの外を指す場合は例外を投げる。
 */
export function resolveInside(baseDir: string, relPath: string): string {
  const base = resolve(baseDir);
  const full = resolve(base, relPath);
  const rel = relative(base, full);
  if (rel === '' || isAbsolute(rel) || rel === '..' || rel.startsWith(`..${sep}`)) {
    throw new Error(`ディレクトリの外を指すパスです: ${relPath}`);
  }
  return full;
}
