import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { gzipSync } from 'node:zlib';
import { sendHtml } from '../../app.js';
import { DOCS, docBySlug } from '../views/docs-content.js';
import { docsIndexView, docArticleView, docsSearchView, searchDocs } from '../views/docs.js';
import { centerMessage } from '../views/public.js';
import { html } from '../html.js';

/** Public user documentation. Content is static, so every page is rendered and gzipped once at startup. */
export async function docsRoutes(app: FastifyInstance) {
  // Two variants per page: the header differs for signed-in visitors (Back to Dashboard instead of Sign In).
  type Page = { html: string; gz: Buffer };
  const pages = { out: new Map<string, Page>(), in: new Map<string, Page>() };
  for (const signedIn of [false, true]) {
    const m = signedIn ? pages.in : pages.out;
    const put = (key: string, page: string) => m.set(key, { html: page, gz: gzipSync(page, { level: 9 }) });
    put('', docsIndexView({ signedIn }));
    for (const a of DOCS) put(a.slug, docArticleView(a, { signedIn }));
  }
  const variant = (req: FastifyRequest) => (req.session ? pages.in : pages.out);

  app.get('/docs', async (req, reply) => send(req, reply, variant(req).get('')!));

  app.get('/docs/search', async (req, reply) => {
    const raw = (req.query as Record<string, unknown>).q;
    const q = (typeof raw === 'string' ? raw : '').trim().slice(0, 100);
    cacheHeaders(req, reply);
    return reply.type('text/html; charset=utf-8').send(docsSearchView(q, searchDocs(q), { signedIn: !!req.session }));
  });

  app.get('/docs/:slug', async (req, reply) => {
    const slug = (req.params as { slug: string }).slug;
    const page = docBySlug.has(slug) ? variant(req).get(slug) : undefined;
    if (!page)
      return sendHtml(reply, centerMessage('Page not found', html`That documentation page doesn’t exist. <a href="/docs">Go to the documentation home</a>.`), 404);
    return send(req, reply, page);
  });

  function send(req: FastifyRequest, reply: FastifyReply, page: { html: string; gz: Buffer }) {
    cacheHeaders(req, reply);
    reply.type('text/html; charset=utf-8');
    if (/\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''))) return reply.header('content-encoding', 'gzip').send(page.gz);
    return reply.send(page.html);
  }

  /** Signed-out pages are shareable; signed-in pages carry a personalised header, so shared caches must not keep them. */
  function cacheHeaders(req: FastifyRequest, reply: FastifyReply) {
    reply.header('cache-control', req.session ? 'private, no-cache' : 'public, max-age=300').header('vary', 'accept-encoding, cookie');
  }
}
