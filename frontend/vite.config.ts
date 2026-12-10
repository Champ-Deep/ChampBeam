import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath, URL } from 'node:url'

export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  plugins: [react(), tailwindcss()],
  // axios stays (upload progress in api/files.ts and intranet/api.ts, interceptors in api/client.ts; fetch has no upload progress).
  // Own chunks so the entry shrinks and these cache across app deploys.
  build: {
    rollupOptions: {
      output: {
        manualChunks: (id) =>
          id.includes('/node_modules/axios/') ? 'axios'
          : /\/node_modules\/(react-router|react-router-dom)\//.test(id) ? 'router'
          : undefined,
      },
    },
  },
  server: {
    port: 5173,
    // Local `wrangler dev` (worker/.dev.vars.example). Same origin, so the session cookie and CSRF origin check work.
    proxy: { '/api': 'http://127.0.0.1:8799' },
  },
})
