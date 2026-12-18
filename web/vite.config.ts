/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// base './': relative asset and data URLs, so the same build runs under FastAPI, `vite preview` or any static host.
export default defineConfig({
  plugins: [react()],
  base: './',
  server: { host: '127.0.0.1', port: 5173, proxy: { '/api': 'http://127.0.0.1:8502' } },
  // No proxy in preview: it serves the static snapshot, so /api/health must not reach (or miss) a backend.
  preview: { proxy: {} },
  // The lazy 3D chunk is about 930 kB: R3F's extend(THREE) pulls in all of three, so it cannot be tree-shaken.
  build: { outDir: 'dist', chunkSizeWarningLimit: 1000 },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
