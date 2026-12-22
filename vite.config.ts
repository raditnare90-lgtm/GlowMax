import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import type { IncomingMessage, ServerResponse } from 'node:http';
import analyzeHandler from './api/analyze';

function localApiPlugin(env: Record<string, string>): Plugin {
  const attach = (middlewares: {
    use: (path: string, fn: (req: IncomingMessage, res: ServerResponse) => void) => void;
  }) => {
    middlewares.use('/api/analyze', async (req, res) => {
      if (env.GLOWMAX_PRIMARY_AI_KEY && !process.env.GLOWMAX_PRIMARY_AI_KEY) {
        process.env.GLOWMAX_PRIMARY_AI_KEY = env.GLOWMAX_PRIMARY_AI_KEY;
      }
      if (env.GLOWMAX_FALLBACK_AI_KEY && !process.env.GLOWMAX_FALLBACK_AI_KEY) {
        process.env.GLOWMAX_FALLBACK_AI_KEY = env.GLOWMAX_FALLBACK_AI_KEY;
      }
      await analyzeHandler(req, res);
    });
  };

  return {
    name: 'glowmax-local-api',
    configureServer(server) {
      attach(server.middlewares);
    },
    configurePreviewServer(server) {
      attach(server.middlewares);
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
    base: './',
    plugins: [react(), localApiPlugin(env)],
    server: {
      port: 5173,
      strictPort: false,
    },
  };
});
