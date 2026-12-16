import { html, escape, raw, plainPage, type SafeHtml } from '../html.js';
import { siteHeader, siteFooter } from './public.js';
import { DOCS, sectionText, type DocArticle } from './docs-content.js';

const GROUPS = [...new Set(DOCS.map((d) => d.group))];

function searchForm(q = '', id = 'docs-q') {
  return html`<form class="docs-search" method="get" action="/docs/search" role="search">
  <label class="sr-only" for="${id}">Search the documentation</label>
  <input id="${id}" name="q" type="search" value="${q}" placeholder="Search the docs…" autocomplete="off" maxlength="100">
  <button class="btn btn-sm" type="submit">Search</button>
</form>`;
}

function navList(current?: DocArticle) {
  return GROUPS.map(
    (g) => html`<div class="docs-nav-group">
  <p class="eyebrow">${g}</p>
  <ul>${DOCS.filter((d) => d.group === g).map(
    (d) => html`<li><a href="/docs/${d.slug}" ${current?.slug === d.slug ? raw('aria-current="page"') : ''}>${d.title}</a>${
      current?.slug === d.slug
        ? html`<ul class="docs-nav-sections">${d.sections.map((s) => html`<li><a href="#${s.id}">${s.title}</a></li>`)}</ul>`
        : ''
    }</li>`,
  )}</ul>
</div>`,
  );
}

function sidebar(current?: DocArticle, q = '') {
  return html`<nav class="docs-sidebar" aria-label="Documentation">
  ${searchForm(q, 'docs-q-side')}
  <p class="docs-nav-home"><a href="/docs" ${current ? '' : raw('aria-current="page"')}>Documentation home</a></p>
  ${navList(current)}
</nav>
<details class="docs-mobile-nav">
  <summary>Browse the documentation</summary>
  <nav aria-label="Documentation, compact">
    ${searchForm(q, 'docs-q-mobile')}
    <p class="docs-nav-home"><a href="/docs">Documentation home</a></p>
    ${navList(current)}
  </nav>
</details>`;
}

export interface DocsViewOpts {
  signedIn?: boolean;
}

function docsPage(title: string, description: string, body: SafeHtml, opts: DocsViewOpts, current?: DocArticle, q = '') {
  return plainPage(
    title,
    html`<a class="skip" href="#main">Skip to content</a>
${siteHeader('docs', !!opts.signedIn)}
<div class="wrap docs">
  ${sidebar(current, q)}
  <main id="main" class="docs-main" tabindex="-1">${body}</main>
</div>
${siteFooter()}`,
    { bodyClass: 'site docs-page', description },
  );
}

export function docsIndexView(opts: DocsViewOpts = {}) {
  const body = html`<header class="docs-head">
  <p class="eyebrow">Documentation</p>
  <h1>Passline documentation</h1>
  <p class="lede">Everything you need to import your catalog, track tariff measures, publish surcharge schedules your customers can check, and keep them right when tariffs change.</p>
</header>
<section class="docs-start" aria-labelledby="start-h">
  <h2 id="start-h">New to Passline?</h2>
  <p>Start with <a href="/docs/getting-started#quick-start">the 15-minute quick start</a>. It takes you from an empty workspace to a published schedule with a customer link.</p>
</section>
${GROUPS.map(
  (g) => html`<section class="docs-group" aria-labelledby="g-${slugify(g)}">
  <h2 id="g-${slugify(g)}">${g}</h2>
  <ul class="docs-cards">${DOCS.filter((d) => d.group === g).map(
    (d) => html`<li><a href="/docs/${d.slug}"><span class="docs-card-title">${d.title}</span><span class="docs-card-text">${d.summary}</span></a></li>`,
  )}</ul>
</section>`,
)}`;
  return docsPage('Documentation · Passline', 'How to use Passline: import your catalog, manage tariff measures, publish surcharge schedules and monitor drift.', body, opts);
}

export function docArticleView(a: DocArticle, opts: DocsViewOpts = {}) {
  const i = DOCS.indexOf(a);
  const prev = DOCS[i - 1];
  const next = DOCS[i + 1];
  const body = html`<article class="docs-article">
  <header class="docs-head">
    <p class="eyebrow"><a href="/docs">Documentation</a> <span aria-hidden="true">/</span> ${a.group}</p>
    <h1>${a.title}</h1>
    <p class="lede">${a.summary}</p>
  </header>
  ${a.sections.length > 2
    ? html`<nav class="docs-toc" aria-labelledby="toc-h"><p class="eyebrow" id="toc-h">On this page</p><ol>${a.sections.map(
        (s) => html`<li><a href="#${s.id}">${s.title}</a></li>`,
      )}</ol></nav>`
    : ''}
  ${a.sections.map(
    (s) => html`<section class="docs-section" aria-labelledby="${s.id}">
    <h2 id="${s.id}">${s.title} <a class="docs-anchor" href="#${s.id}" aria-label="Link to ${s.title}">#</a></h2>
    ${s.body}
  </section>`,
  )}
  <nav class="docs-pager" aria-label="Previous and next pages">
    ${prev ? html`<a class="docs-pager-prev" href="/docs/${prev.slug}"><span class="eyebrow">Previous</span><span>${prev.title}</span></a>` : html`<span></span>`}
    ${next ? html`<a class="docs-pager-next" href="/docs/${next.slug}"><span class="eyebrow">Next</span><span>${next.title}</span></a>` : ''}
  </nav>
</article>`;
  return docsPage(`${a.title} · Passline documentation`, a.summary, body, opts, a);
}

export interface SearchHit {
  article: DocArticle;
  sectionId: string;
  sectionTitle: string;
  snippet: SafeHtml;
}

/** Case-insensitive search over titles and section text. All words must appear in the section. */
export function searchDocs(query: string, limit = 30): SearchHit[] {
  const words = query.toLowerCase().split(/\s+/).filter((w) => w.length > 1).slice(0, 8);
  if (!words.length) return [];
  const hits: (SearchHit & { score: number })[] = [];
  for (const a of DOCS) {
    for (const s of a.sections) {
      const text = sectionText(s);
      const hay = `${a.title} ${s.title} ${text}`.toLowerCase();
      if (!words.every((w) => hay.includes(w))) continue;
      const titleHay = `${a.title} ${s.title}`.toLowerCase();
      const score = words.reduce((n, w) => n + (titleHay.includes(w) ? 10 : 0) + Math.min(5, hay.split(w).length - 1), 0);
      hits.push({ article: a, sectionId: s.id, sectionTitle: s.title, snippet: snippet(text, words), score });
    }
  }
  return hits.sort((x, y) => y.score - x.score).slice(0, limit);
}

function snippet(text: string, words: string[]): SafeHtml {
  const lower = text.toLowerCase();
  const at = Math.max(0, Math.min(...words.map((w) => lower.indexOf(w)).filter((n) => n >= 0)));
  const start = Math.max(0, at - 60);
  const end = Math.min(text.length, start + 220);
  const cut = (start > 0 ? '…' : '') + text.slice(start, end) + (end < text.length ? '…' : '');
  // Split the plain text on the query words, then escape each piece: matches never land inside an entity.
  const pattern = new RegExp(`(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
  return raw(cut.split(pattern).map((part, i) => (i % 2 ? `<mark>${escape(part)}</mark>` : escape(part))).join(''));
}

export function docsSearchView(q: string, hits: SearchHit[], opts: DocsViewOpts = {}) {
  const body = html`<header class="docs-head">
  <p class="eyebrow"><a href="/docs">Documentation</a></p>
  <h1>${q ? `Search results for “${q}”` : 'Search the documentation'}</h1>
  ${q ? html`<p class="lede" role="status">${hits.length ? `${hits.length} ${hits.length === 1 ? 'section matches' : 'sections match'}.` : 'No sections match. Try fewer or different words, such as “import”, “drift” or “rounding”.'}</p>` : ''}
</header>
${searchForm(q, 'docs-q-main')}
${hits.length
  ? html`<ol class="docs-results">${hits.map(
      (h) => html`<li><a href="/docs/${h.article.slug}#${h.sectionId}"><span class="docs-card-title">${h.sectionTitle}</span><span class="muted small">${h.article.title}</span></a><p>${h.snippet}</p></li>`,
    )}</ol>`
  : ''}`;
  return docsPage(q ? `Search: ${q} · Passline documentation` : 'Search · Passline documentation', 'Search the Passline documentation.', body, opts, undefined, q);
}

function slugify(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}
