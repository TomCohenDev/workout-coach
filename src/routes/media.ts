import { existsSync } from 'node:fs';
import path from 'node:path';
import fastifyStatic from '@fastify/static';
import type { FastifyInstance } from 'fastify';

/** /media/* from the data folder (immutable file names), and the built web app with an SPA fallback. */
export async function registerStatic(app: FastifyInstance, mediaDir: string, webDir: string): Promise<void> {
  await app.register(fastifyStatic, {
    root: path.resolve(mediaDir),
    prefix: '/media/',
    decorateReply: false,
    setHeaders: (res) => {
      res.header('Cache-Control', 'private, max-age=31536000, immutable');
      // Generated SVGs are served from our own origin: never let one run script, even if opened directly.
      res.header('Content-Security-Policy', "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'");
      res.header('X-Content-Type-Options', 'nosniff');
    },
  });
  const web = path.resolve(webDir);
  if (existsSync(web)) {
    await app.register(fastifyStatic, {
      root: web,
      prefix: '/',
      setHeaders: (res, file) => {
        if (file.endsWith('index.html') || file.endsWith('sw.js') || file.endsWith('version.json')) res.header('Cache-Control', 'no-cache');
      },
    });
    app.setNotFoundHandler((req, reply) => {
      if (req.method === 'GET' && !req.url.startsWith('/api/') && !req.url.startsWith('/media/')) return reply.type('text/html').sendFile('index.html');
      return reply.code(404).send({ error: 'Not found' });
    });
  }
}
