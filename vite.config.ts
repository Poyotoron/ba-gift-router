import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vitest/config';
import react from '@vitejs/plugin-react';

// 開発サーバー起動時に同期済みデータがなければ、コンソールに案内を出す
function datasetNotice(): Plugin {
  return {
    name: 'ba-gift-router-dataset-notice',
    configureServer() {
      const datasetPath = resolve(import.meta.dirname, 'public/schaledb/dataset.json');
      if (!existsSync(datasetPath)) {
        console.warn(
          '\n[ba-gift-router] public/schaledb/dataset.json が見つかりません。' +
            '先に `npm run sync`（オフラインなら `npm run sync:offline`）を実行してください。\n',
        );
      }
    },
  };
}

export default defineConfig(({ command }) => ({
  // BASE_PATH があればそれを優先し、なければビルド時だけ公開先のサブパスを使う
  base: process.env.BASE_PATH ?? (command === 'build' ? '/ba-gift-router/' : '/'),
  plugins: [react(), datasetNotice()],
  test: {
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}', 'scripts/**/*.test.ts'],
    restoreMocks: true,
  },
}));
