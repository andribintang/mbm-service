import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    outDir: 'dist/client',
    chunkSizeWarningLimit: 2000,
    rollupOptions: {
      output: {
        // Pustaka dipisah dari kode aplikasi: setelah update, perangkat tidak perlu mengunduhnya lagi
        manualChunks(id) {
          if (/node_modules\/(react|react-dom|scheduler)\//.test(id)) return 'react';
          if (/node_modules\/(recharts|d3-[^/]+|victory-vendor|@reduxjs|react-redux|immer|reselect|es-toolkit|decimal\.js-light|use-sync-external-store|eventemitter3|tiny-invariant)\//.test(id)) return 'charts';
        },
      },
    },
  },
});
