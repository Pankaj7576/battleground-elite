import { defineConfig } from 'vite';

/**
 * BATTLEGROUND ELITE — Vite build config.
 *
 * - `base: './'` keeps every asset path relative so the same bundle works from
 *   `vite preview`, a static file server and the Capacitor Android WebView
 *   (which loads `file:///android_asset/public/index.html`).
 * - Target is ES2022: supported by every Chromium WebView shipping on
 *   Android 10+, while still allowing modern syntax.
 */
export default defineConfig({
  base: './',
  server: {
    host: '0.0.0.0',
    port: 5173,
  },
  preview: {
    host: '0.0.0.0',
    port: 4173,
  },
  build: {
    target: 'es2022',
    outDir: 'dist',
    assetsDir: 'assets',
    sourcemap: false,
    // Keep the APK small: one JS + one CSS chunk for the Phase 0 scaffold.
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        manualChunks: {
          three: ['three'],
        },
      },
    },
  },
});
