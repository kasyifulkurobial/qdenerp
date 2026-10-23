import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import vuetify from 'vite-plugin-vuetify';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig({
  plugins: [
    vue(),
    vuetify({ autoImport: true }),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  // The shared contracts package is linked from the workspace and compiled to CommonJS; process it like a
  // dependency so its runtime constants (e.g. the licensed feature catalog) can be imported.
  optimizeDeps: {
    include: ['@nusa-erp/core-manifest'],
  },
  build: {
    commonjsOptions: {
      include: [/core-manifest/, /node_modules/],
    },
  },
  server: {
    port: 3000,
    host: true,
  },
});
