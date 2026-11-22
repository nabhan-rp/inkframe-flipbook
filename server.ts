import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { createApiApp } from './src/server/app.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function stripViteWebSocketClient(code: string): string {
  return code
    .replaceAll('console.debug("[vite] connecting...");', '/* vite hmr disabled */')
    .replaceAll("console.debug('[vite] connecting...');", '/* vite hmr disabled */')
    .replaceAll('await wsTransport.connect(handlers);', 'return;')
    .replaceAll('transport.connect(createHMRHandler(handleMessage));', '/* vite hmr disabled */')
    .replaceAll('setupForwardConsoleHandler(transport, forwardConsole);', '/* console forward disabled */')
    .replaceAll('wsTransport.send(data);', '/* vite ws disabled */')
    .replaceAll('ws.send(JSON.stringify(data));', 'if (typeof ws !== "undefined" && ws) ws.send(JSON.stringify(data));')
    .replace(/new WebSocket\s*\(/g, '((..._args) => ({ readyState: 3, close() {}, send() {}, addEventListener() {}, removeEventListener() {} }))(');
}

async function startServer() {
  const app = createApiApp();
  const port = Number(process.env.PORT) || 3000;
  const distPath = path.resolve(__dirname, 'dist');
  const hasDistBuild = fs.existsSync(path.join(distPath, 'index.html'));
  const isProd =
    process.env.NODE_ENV === 'production' ||
    (Boolean(process.env.K_SERVICE) && hasDistBuild);

  if (!isProd) {
    const enableHmr = process.env.ENABLE_HMR === 'true' && process.env.DISABLE_HMR !== 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: enableHmr ? true : false,
        ws: enableHmr ? undefined : false,
        watch: enableHmr ? {} : null,
      },
      appType: 'spa',
    });

    if (!enableHmr) {
      app.use(async (req, res, next) => {
        if (req.path === '/@vite/client' || req.path.startsWith('/node_modules/vite/dist/client/')) {
          try {
            const result = await vite.transformRequest(req.originalUrl || '/@vite/client');
            if (!result) return next();
            const patched = stripViteWebSocketClient(result.code);
            res
              .status(200)
              .set({
                'Content-Type': 'application/javascript; charset=utf-8',
                'Cache-Control': 'no-store',
              })
              .end(patched);
            return;
          } catch (err) {
            return next(err);
          }
        }
        next();
      });
    }

    app.use(vite.middlewares);
  } else {
    app.use(
      express.static(distPath, {
        maxAge: '1h',
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          } else if (filePath.includes('/assets/')) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      }),
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(
      `InkFrame Flipbook server listening on http://0.0.0.0:${port} (mode=${isProd ? 'production' : 'development'})`,
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
