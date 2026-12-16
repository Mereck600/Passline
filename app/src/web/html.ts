/** Auto-escaping HTML templates and shared layout components. */

export class SafeHtml {
  constructor(public readonly value: string) {}
  toString() {
    return this.value;
  }
}

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ESC[c]!);

type Val = SafeHtml | string | number | boolean | null | undefined | Val[];

function render(v: Val): string {
  if (v === null || v === undefined || v === false || v === true) return '';
  if (v instanceof SafeHtml) return v.value;
  if (Array.isArray(v)) return v.map(render).join('');
  return escape(String(v));
}

export function html(strings: TemplateStringsArray, ...values: Val[]): SafeHtml {
  let out = strings[0]!;
  for (let i = 0; i < values.length; i++) out += render(values[i]!) + strings[i + 1]!;
  return new SafeHtml(out);
}

export const raw = (s: string) => new SafeHtml(s);

export interface Viewer {
  name: string;
  email: string;
  orgName: string;
  csrf: string;
}

const ASSET_VERSION = '13';

function head(title: string, opts: { noindex?: boolean; description?: string } = {}) {
  return html`<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#f6f5f1">
<meta name="description" content="${opts.description ?? 'Passline keeps tariff surcharges accurate, documented and unwound on time.'}">
${opts.noindex ? raw('<meta name="robots" content="noindex, nofollow">') : ''}
<title>${title}</title>
<link rel="icon" href="/static/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/static/app.css?v=${ASSET_VERSION}">
<script src="/static/app.js?v=${ASSET_VERSION}" defer></script>`;
}

export function brandMark() {
  return raw(
    `<svg class="mark" width="22" height="22" viewBox="0 0 22 22" aria-hidden="true"><rect x="1" y="1" width="20" height="20" rx="4" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M5 8h12M5 12h12M5 16h7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`,
  );
}

export function plainPage(title: string, body: SafeHtml, opts: { noindex?: boolean; bodyClass?: string; description?: string } = {}) {
  return `<!doctype html><html lang="en"><head>${head(title, opts)}</head><body class="${escape(opts.bodyClass ?? '')}">${body}</body></html>`;
}

const NAV = [
  ['/app', 'Overview'],
  ['/app/catalog', 'Catalog'],
  ['/app/measures', 'Measures'],
  ['/app/feed', 'Rate Feed'],
  ['/app/schedules', 'Schedules'],
  ['/app/refunds', 'Refunds'],
  ['/app/settings', 'Settings'],
  ['/app/developers', 'API'],
] as const;

export function appPage(viewer: Viewer, active: string, title: string, body: SafeHtml, flash?: Flash | null) {
  const nav = NAV.map(
    ([href, label]) =>
      html`<a href="${href}" ${active === href ? raw('aria-current="page"') : ''}>${label}</a>`,
  );
  return plainPage(
    `${title} · Passline`,
    html`<a class="skip" href="#main">Skip to content</a>
<header class="topbar">
  <div class="topbar-inner">
    <a class="brand" href="/app">${brandMark()}<span>Passline</span></a>
    <nav class="mainnav" aria-label="Primary">${nav}</nav>
    <div class="who">
      <a class="who-help" href="/docs">Help</a>
      <span class="who-org" translate="no">${viewer.orgName}</span>
      <form method="post" action="/logout">${csrfField(viewer.csrf)}<button class="linkish" type="submit">Sign Out</button></form>
    </div>
  </div>
</header>
<main id="main" class="wrap" tabindex="-1">
${flash ? flashBanner(flash) : ''}
${body}
</main>`,
    { noindex: true, bodyClass: 'app' },
  );
}

export interface Flash {
  kind: 'ok' | 'error' | 'info';
  text: string;
}

export const flashBanner = (f: Flash) =>
  html`<div class="flash flash-${f.kind}" role="${f.kind === 'error' ? 'alert' : 'status'}" aria-live="polite">${f.text}</div>`;

export const csrfField = (token: string) => html`<input type="hidden" name="_csrf" value="${token}">`;

export function pageHead(eyebrow: string, title: string, actions?: SafeHtml, lede?: string) {
  return html`<div class="pagehead">
  <div>
    <p class="eyebrow">${eyebrow}</p>
    <h1>${title}</h1>
    ${lede ? html`<p class="lede">${lede}</p>` : ''}
  </div>
  ${actions ? html`<div class="actions">${actions}</div>` : ''}
</div>`;
}

/** A labelled figure. Use `text: true` for word values (names, statuses), which may wrap; figures never do. */
export function stat(label: string, value: string, note?: string | SafeHtml, tone?: 'over' | 'under' | 'ok', opts: { text?: boolean } = {}) {
  return html`<div class="stat ${tone ? `stat-${tone}` : ''}">
  <p class="eyebrow">${label}</p>
  <p class="stat-value ${opts.text ? 'stat-text' : 'num'}">${value}</p>
  ${note ? html`<p class="stat-note">${note}</p>` : ''}
</div>`;
}

export const chip = (tone: string, text: string) => html`<span class="chip chip-${tone}">${text}</span>`;

export function field(
  label: string,
  name: string,
  value: string | number,
  opts: {
    type?: string;
    hint?: string;
    error?: string;
    required?: boolean;
    autocomplete?: string;
    inputmode?: string;
    placeholder?: string;
    spellcheck?: boolean;
    maxlength?: number;
    min?: string;
    step?: string;
    pattern?: string;
  } = {},
) {
  const id = `f-${name}`;
  const describedBy = [opts.hint ? `${id}-hint` : '', opts.error ? `${id}-err` : ''].filter(Boolean).join(' ');
  return html`<div class="field ${opts.error ? 'has-error' : ''}">
  <label for="${id}">${label}</label>
  <input id="${id}" name="${name}" type="${opts.type ?? 'text'}" value="${String(value)}"
    autocomplete="${opts.autocomplete ?? 'off'}"
    ${opts.inputmode ? html`inputmode="${opts.inputmode}"` : ''}
    ${opts.placeholder ? html`placeholder="${opts.placeholder}"` : ''}
    ${opts.spellcheck === false ? raw('spellcheck="false"') : ''}
    ${opts.maxlength ? html`maxlength="${opts.maxlength}"` : ''}
    ${opts.min !== undefined ? html`min="${opts.min}"` : ''}
    ${opts.step ? html`step="${opts.step}"` : ''}
    ${opts.pattern ? html`pattern="${opts.pattern}"` : ''}
    ${opts.required ? raw('required') : ''}
    ${describedBy ? html`aria-describedby="${describedBy}"` : ''}
    ${opts.error ? raw('aria-invalid="true"') : ''}>
  ${opts.hint ? html`<p class="hint" id="${id}-hint">${opts.hint}</p>` : ''}
  ${opts.error ? html`<p class="err" id="${id}-err">${opts.error}</p>` : ''}
</div>`;
}
