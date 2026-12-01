// SchaleDB 差分同期の CLI エントリポイント
//
// 使い方
//   tsx scripts/sync-schaledb.ts [--offline] [--revalidate-images] [--prune]
//                                [--baseline-url <url>] [--report <path>] [--github-output]
//
// 終了コードは 0（正常終了。変更の有無は問わない）と 1（使えるデータがない致命的エラー）のみ。

import { resolve } from 'node:path';
import { writeFileAtomic } from './sync/fsutil.ts';
import { writeGithubOutput } from './sync/report.ts';
import { FatalSyncError, runSync } from './sync/run.ts';

export interface CliArgs {
  offline: boolean;
  revalidateImages: boolean;
  prune: boolean;
  baselineUrl?: string;
  reportPath?: string;
  githubOutput: boolean;
}

export function parseArgs(argv: string[], env: NodeJS.ProcessEnv = process.env): CliArgs {
  const args: CliArgs = { offline: false, revalidateImages: false, prune: false, githubOutput: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    const [flag, inline] = arg.includes('=') ? [arg.slice(0, arg.indexOf('=')), arg.slice(arg.indexOf('=') + 1)] : [arg, undefined];
    const value = () => {
      if (inline !== undefined) return inline;
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) throw new Error(`${flag} には値が必要です`);
      i += 1;
      return next;
    };
    switch (flag) {
      case '--offline':
        args.offline = true;
        break;
      case '--revalidate-images':
        args.revalidateImages = true;
        break;
      case '--prune':
        args.prune = true;
        break;
      case '--baseline-url':
        args.baselineUrl = value();
        break;
      case '--report':
        args.reportPath = value();
        break;
      case '--github-output':
        args.githubOutput = true;
        break;
      default:
        throw new Error(`不明なオプションです: ${arg}`);
    }
  }
  if (args.baselineUrl === undefined && env.BASELINE_URL) args.baselineUrl = env.BASELINE_URL;
  return args;
}

async function main(): Promise<number> {
  let args: CliArgs;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
  const root = process.cwd();
  try {
    const { report } = await runSync({
      root,
      offline: args.offline,
      revalidateImages: args.revalidateImages,
      prune: args.prune,
      baselineUrl: args.baselineUrl,
    });
    if (args.reportPath) {
      await writeFileAtomic(resolve(root, args.reportPath), `${JSON.stringify(report, null, 2)}\n`);
    }
    if (args.githubOutput) await writeGithubOutput(report);
    return 0;
  } catch (error) {
    if (error instanceof FatalSyncError) {
      console.error(`error: ${error.message}`);
    } else {
      console.error(error);
    }
    return 1;
  }
}

// テストから parseArgs だけを読み込んだときは実行しない
const invokedDirectly = process.argv[1] !== undefined && /sync-schaledb\.ts$/.test(process.argv[1]);
if (invokedDirectly) {
  main().then((code) => {
    process.exitCode = code;
  });
}
