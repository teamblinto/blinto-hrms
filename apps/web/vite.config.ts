import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  build: {
    sourcemap: true,
    target: 'es2022',
  },
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    host: true,
    port: 5173,
    proxy: {
      '/api': {
        changeOrigin: true,
        // Target the IPv4 loopback explicitly to match the API's 0.0.0.0 bind.
        // `localhost` resolves to ::1 first, and any unrelated process holding
        // [::1]:3000 (Docker Desktop and WSL port forwarding both do this) will
        // accept the connection and never answer, so the proxy returns 502 while
        // the API is perfectly healthy on IPv4.
        target: 'http://127.0.0.1:3000',
      },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
  },
});
