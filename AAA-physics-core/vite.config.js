import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const building = process.argv.includes('build');

export default defineConfig({
  define: {
    __BUILD__: JSON.stringify(building ? 'physics-core' : 'dev')
  },
  server: {
    host: true,
    port: 5391,
    strictPort: true,
    allowedHosts: true
  },
  preview: {
    host: true,
    port: 5392,
    strictPort: true,
    allowedHosts: true
  },
  build: {
    target: 'es2022',
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url))
      }
    }
  }
});
