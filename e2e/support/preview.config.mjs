// Playwright web server #2: `vite preview` of the built web app, proxying /api to the E2E API
// (the app's own config targets :3000). No `vite` import so it loads from outside apps/web.
import { fileURLToPath } from 'node:url';

import { API_PORT, WEB_PORT } from './env.mjs';

export default {
  root: fileURLToPath(new URL('../../apps/web', import.meta.url)),
  logLevel: 'warn',
  preview: {
    host: '127.0.0.1',
    port: WEB_PORT,
    strictPort: true,
    proxy: { '/api': { target: `http://127.0.0.1:${String(API_PORT)}`, changeOrigin: true } },
  },
};
