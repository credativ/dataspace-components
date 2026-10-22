// SPDX-License-Identifier: Apache-2.0

import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The base is a placeholder rewritten by the server at serve time to the runtime
// BASE_PATH (see server/src/app.ts renderIndexHtml), so the same build works
// under any reverse-proxy sub-path.
export default defineConfig(({ command }) => ({
  // Prod build bakes a token into asset URLs; the server rewrites it to the
  // runtime BASE_PATH. Dev serves from root.
  base: command === 'build' ? '/__BASE_PATH__/' : '/',
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      // In dev, proxy API calls to the Fastify server.
      '/api': 'http://localhost:3005',
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
  },
}));
