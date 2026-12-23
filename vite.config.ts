import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { writeFileSync, mkdirSync } from 'node:fs';

const APP_VERSION = '1.18.1';
const BUILD_ID = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);

export default defineConfig({
  // 動く端末の範囲を、部品の更新前と同じにしておく（古い iPhone でも開けるように。消すと範囲がせまくなる）
  build: { target: ['es2020', 'edge88', 'firefox78', 'chrome87', 'safari14'] },
  define: {
    __APP_VERSION__: JSON.stringify(APP_VERSION),
    __BUILD_ID__: JSON.stringify(BUILD_ID),
  },
  plugins: [
    react(),
    {
      name: 'version-file',
      closeBundle() {
        mkdirSync('dist', { recursive: true });
        writeFileSync('dist/version.json', JSON.stringify({ version: APP_VERSION, build: BUILD_ID }));
      },
    },
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon-v2.png'],
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,svg,woff2}'],
        globIgnores: ['version.json'],
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
        skipWaiting: true,
        clientsClaim: true,
      },
      manifest: {
        name: 'CHARACTER BASE',
        short_name: 'CHARA BASE',
        description: 'オリジナルキャラクターの創作資産スタジオ',
        lang: 'ja',
        start_url: '/',
        display: 'standalone',
        background_color: '#000000',
        theme_color: '#2B2A2E',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
});
