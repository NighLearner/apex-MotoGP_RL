import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const building = process.argv.includes('build');

export default defineConfig({
  define: {
    __BUILD__: JSON.stringify(building ? 'physics-core' : 'dev')
  },
  server: {
    host: '0.0.0.0',
    port: 3000,
    strictPort: true,
    allowedHosts: true
  },
  preview: {
    host: '0.0.0.0',
    port: 3000,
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
