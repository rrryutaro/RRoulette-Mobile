import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { VitePWA } from 'vite-plugin-pwa';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { execSync } from 'node:child_process';

const __dirname = dirname(fileURLToPath(import.meta.url));

// バージョン管理: semver の {MAJOR}.{MINOR}.{PATCH}
// 開発段階は -dev.{BUILD_NUM} を付与 (BUILD_NUM = git rev-list --count HEAD)
// リリース時は IS_DEV を false に切り替え
const APP_VERSION = '0.9.1';
const IS_DEV = false;

let GIT_HASH = 'nogit';
try {
  GIT_HASH = execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim();
} catch {
  // git が無い環境でもビルドできるようフォールバック
}
// ビルド番号: 累計のデプロイ回数。
//   - CI (GitHub Actions) では GITHUB_RUN_NUMBER (ワークフロー実行通算番号) を使用。
//     デプロイのたびに自動的に +1 され、消えない累計番号になる。
//   - ローカル dev では git の総コミット数を代用 (環境依存だが累計の意味を保つ)。
//   - BUILD_NUMBER 環境変数があればそれを最優先 (手動上書き)。
let BUILD_NUM = '0';
if (process.env.BUILD_NUMBER) {
  BUILD_NUM = process.env.BUILD_NUMBER;
} else if (process.env.GITHUB_RUN_NUMBER) {
  BUILD_NUM = process.env.GITHUB_RUN_NUMBER;
} else {
  try {
    BUILD_NUM = execSync('git rev-list --count HEAD', { encoding: 'utf8' }).trim();
  } catch {
    // git が無い環境
  }
}
const BUILD_TIME = new Date()
  .toISOString()
  .slice(0, 16)
  .replace('T', ' ');

// 表示用: dev は v{ver}-dev.{build}、release は v{ver}
const APP_VERSION_DISPLAY = IS_DEV
  ? `v${APP_VERSION}-dev.${BUILD_NUM}`
  : `v${APP_VERSION}`;

// GitHub Pages base path. リポジトリ名と一致させる。
const BASE = '/RRoulette-Mobile/';

// IndexedDB 名 (dev リポジトリ / 公開リポジトリでデータを分離するため別名にする)
const APP_DB_NAME = 'rroulette-mobile';

export default defineConfig({
  base: BASE,
  define: {
    __APP_VERSION__: JSON.stringify(APP_VERSION_DISPLAY),
    __APP_VERSION_RAW__: JSON.stringify(APP_VERSION),
    __BUILD_NUM__: JSON.stringify(BUILD_NUM),
    __IS_DEV__: JSON.stringify(IS_DEV),
    __GIT_HASH__: JSON.stringify(GIT_HASH),
    __BUILD_TIME__: JSON.stringify(BUILD_TIME),
    __APP_DB_NAME__: JSON.stringify(APP_DB_NAME),
  },
  resolve: {
    alias: {
      $lib: resolve(__dirname, 'src/lib'),
    },
  },
  plugins: [
    svelte(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'icons/*.png', 'sounds/*.wav'],
      manifest: {
        name: 'RRoulette (Mobile)',
        short_name: 'RRouletteM',
        description: 'スマートフォン向けルーレット PWA',
        theme_color: '#e94560',
        background_color: '#1a1a1a',
        display: 'standalone',
        orientation: 'any',
        scope: BASE,
        start_url: BASE,
        lang: 'ja',
        icons: [
          {
            src: 'icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any'
          },
          {
            src: 'icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any'
          },
          {
            src: 'icons/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable'
          }
        ]
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,wav}'],
        // wav は容量大きめなので runtime cache でも対応
        runtimeCaching: [
          {
            urlPattern: ({ request }) => request.destination === 'audio',
            handler: 'CacheFirst',
            options: {
              cacheName: 'audio-cache',
              expiration: { maxEntries: 20, maxAgeSeconds: 60 * 60 * 24 * 30 }
            }
          }
        ]
      },
      devOptions: {
        enabled: false
      }
    })
  ],
  build: {
    target: 'es2022',
    sourcemap: true
  },
  server: {
    host: true,
    port: 5173
  }
});
