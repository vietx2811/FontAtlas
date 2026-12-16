import path from 'path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '');
  return {
    server: {
      port: 3000,
      host: '0.0.0.0',
      proxy: {
        // Sidecar cũ: bỏ qua module nguồn UX/api/*.ts(x) để Vite tự phục vụ.
        '^/api/(?!.*\\.tsx?(\\?|$))': {
          target: 'http://localhost:8000',
          changeOrigin: true,
        }
      }
    },
    plugins: [react(), tailwindcss()],
    define: {
      // Tay cầm QA native: chỉ bản debug (Tauri CLI đặt TAURI_ENV_DEBUG khi build --debug).
      'import.meta.env.VITE_FA_QA': JSON.stringify(process.env.TAURI_ENV_DEBUG === 'true' ? '1' : ''),
      'process.env.API_KEY': JSON.stringify(env.GEMINI_API_KEY),
      'process.env.GEMINI_API_KEY': JSON.stringify(env.GEMINI_API_KEY)
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      }
    }
  };
});
