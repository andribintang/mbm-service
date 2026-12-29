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
        },
      },
    },
  },
});
