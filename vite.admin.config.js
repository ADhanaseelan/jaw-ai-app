import { defineConfig, mergeConfig } from 'vite';
import { resolve } from 'node:path';
import base from './vite.config.js';

// Keep the verified User App entry (index.html) completely unchanged.
export default defineConfig(context => mergeConfig(base(context), {
  build: { rollupOptions: { input: resolve(import.meta.dirname, 'index-admin.html') } },
}));
