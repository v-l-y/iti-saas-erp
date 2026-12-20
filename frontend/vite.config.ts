import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

// The API is served at /api in production (Nginx strips /api and forwards to Fastify).
// Locally Vite proxies /api to the backend on port 3000; the E2E test overrides the target.
const apiTarget = process.env.VITE_API_PROXY_TARGET ?? 'http://localhost:3000';

const proxy = {
  '/api': {
    target: apiTarget,
    changeOrigin: true,
    rewrite: (path: string) => path.replace(/^\/api/, ''),
  },
};

export default defineConfig({
  plugins: [vue()],
  server: { port: 5173, proxy },
  preview: { port: 4173, proxy },
});
