import { defineConfig } from 'vite'; import react from '@vitejs/plugin-react'; import { VitePWA } from 'vite-plugin-pwa';
export default defineConfig({
  base: './', plugins: [react(), VitePWA({
    registerType: 'prompt', injectRegister: false, includeAssets: ['icono.svg', 'icono-180.png'],
    manifest: { name: 'Atril: piano desde cero', short_name: 'Atril', description: 'Aprende piano con tus canciones', lang: 'es', start_url: './', scope: './', display: 'standalone', orientation: 'any', background_color: '#fbfcfc', theme_color: '#4d6a7f', icons: [{ src: 'icono-192.png', sizes: '192x192', type: 'image/png' }, { src: 'icono-512.png', sizes: '512x512', type: 'image/png' }, { src: 'icono-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }] },
    workbox: { globPatterns: ['**/*.{js,css,html,svg,png,woff2,mp3}', 'catalogo/indice.json'], globIgnores: ['**/*.woff'], maximumFileSizeToCacheInBytes: 6e6, navigateFallback: 'index.html', runtimeCaching: [{ urlPattern: /\/catalogo\/.*\.json$/, handler: 'CacheFirst', options: { cacheName: 'piezas', expiration: { maxEntries: 800 } } }] },
  })],
  worker: { format: 'es' }, build: { target: ['es2022', 'safari16.4'], chunkSizeWarningLimit: 1500 }, test: { include: ['tests/**/*.test.ts'] },
} as any);
