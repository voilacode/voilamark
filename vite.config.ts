import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react-swc';
import tailwindcss from '@tailwindcss/vite';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const fileEnv = loadEnv('development', path.dirname(fileURLToPath(import.meta.url)), '');
const apiPort = process.env.VM_API_PORT || fileEnv.VM_API_PORT || '3020';
const webPort = Number(process.env.VM_WEB_PORT || fileEnv.VM_WEB_PORT || 5173);

export default defineConfig({
  plugins: [react(), tailwindcss()],
  root: 'src/web',
  publicDir: path.resolve(__dirname, 'public'),
  envDir: '../../',
  resolve: { alias: { '@': path.resolve(__dirname, 'src/web') } },
  server: {
    port: webPort,
    strictPort: true,
    // Same-origin API in development so the httpOnly session cookie works without CORS.
    proxy: { '/api': `http://127.0.0.1:${apiPort}`, '/health': `http://127.0.0.1:${apiPort}` },
  },
  build: {
    outDir: path.resolve(__dirname, 'dist/web'),
    emptyOutDir: true,
    sourcemap: false, // never ship source maps
    chunkSizeWarningLimit: 900,
  },
});
