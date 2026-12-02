import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Keep the development Origin inside the backend's documented CORS allowlist.
  server: { port: 5173, strictPort: true },
  preview: { port: 5173, strictPort: true },
});
