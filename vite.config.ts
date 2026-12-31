import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';
import {openSkpPlugin} from './tools/openSkpPatch';

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss(), openSkpPlugin()],
    // Worker đọc SketchUp có import động nên phải đóng gói dạng ES module
    worker: {
      format: 'es' as const,
      plugins: () => [openSkpPlugin()],
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      allowedHosts: true as const,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
    },
  };
});
