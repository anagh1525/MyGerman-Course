import { defineConfig } from 'vite';
import { resolve } from 'node:path';

// Three pages: sign-in (/), dashboard and the course.
export default defineConfig({
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      input: {
        index: resolve(import.meta.dirname, 'index.html'),
        dashboard: resolve(import.meta.dirname, 'dashboard.html'),
        course: resolve(import.meta.dirname, 'course.html'),
      },
    },
  },
});
