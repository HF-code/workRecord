import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  root: 'docs/prototypes/personal-workbench',
  base: './',
  plugins: [react()],
  server: { host: '127.0.0.1', port: 5187, strictPort: true },
  build: {
    outDir: 'D:/工作/创意/build/personal-workbench-prototype',
    emptyOutDir: false,
    chunkSizeWarningLimit: 1500,
  },
});
