import { html, raw, plainPage, brandMark, field, csrfField, type SafeHtml } from '../html.js';
import { fmtCents, fmtBp, fmtDate, fmtInt } from '../../domain/money.js';
import type { Schedule, ScheduleLine, Org } from '../../repo/repo.js';
import type { BasisItem } from '../../domain/engine.js';

/** Marketing header. Signed-in visitors (on public pages such as /docs) get a way back to the app instead of sign-in links. */
export function siteHeader(active = '', signedIn = false) {
  const docs = html`<a href="/docs" ${active === 'docs' ? raw('aria-current="page"') : ''}>Docs</a>`;
  return html`<header class="site-header">
  <div class="wrap site-header-inner">
    <a class="brand" href="${signedIn ? '/app' : '/'}">${brandMark()}<span>Passline</span></a>
    <nav aria-label="Site">
      ${signedIn
        ? html`${docs}
      <a class="btn btn-primary btn-sm" href="/app">Back to Dashboard</a>`
        : html`<a href="/#how">How It Works</a>
      <a href="/#pricing">Pricing</a>
      ${docs}
      <a href="/login">Sign In</a>
      <a class="btn btn-primary btn-sm" href="/signup">Start Free Trial</a>`}
    </nav>
  </div>
</header>`;
}

export function siteFooter() {
  return html`<footer class="site-footer">
  <div class="wrap footer-inner">
    <p>${brandMark()} <span>Passline. Tariff surcharge ledger for B2B distributors. <a href="/docs">Documentation</a></span></p>
    <p class="muted">Passline helps you document pricing decisions. It is not legal or customs-brokerage advice; confirm rates with your licensed broker.</p>
  </div>
</footer>`;
}

export interface SampleRow {
  sku: string;
  description: string;
  hts: string;
  origin: string;
  surcharge: number;
  basis: string;
}

export function landingView(sample: SampleRow[], asOf: string) {
  const rows = sample.map(
    (r) => html`<tr>
      <td class="mono" translate="no">${r.sku}</td>
      <td class="clip">${r.description}</td>
      <td class="mono">${r.origin}</td>
      <td class="num">${fmtCents(r.surcharge)}</td>
      <td class="basis-cell">${r.basis}</td>
    </tr>`,
  );
  return plainPage(
    'Passline: tariff surcharges your customers can check',
    html`<a class="skip" href="#main">Skip to content</a>
${siteHeader()}
<main id="main">
  <section class="hero wrap">
    <div class="hero-copy">
      <p class="eyebrow">For B2B distributors and importers</p>
      <h1>Tariff surcharges your customers can check, and that unwind on time.</h1>
      <p class="lede">Passline calculates a per-SKU surcharge from the duties actually in force, publishes a dated notice with its legal basis, and flags the day a rate change makes your price wrong in either direction.</p>
      <div class="hero-actions">
        <a class="btn btn-primary" href="/signup">Start 30-Day Free Trial</a>
        <a class="btn" href="#how">See How It Works</a>
      </div>
      <p class="fine">No card required. Import a CSV and publish your first schedule in under 15 minutes.</p>
    </div>
    <figure class="hero-figure" aria-labelledby="sample-cap">
      <div class="doc">
        <div class="doc-head">
          <div><p class="eyebrow">Surcharge schedule · v4</p><p class="doc-title">Harbor &amp; Pine Industrial Supply</p></div>
          <p class="doc-date">Effective<br><strong>${fmtDate(asOf)}</strong></p>
        </div>
        <div class="table-scroll">
        <table class="ledger compact">
          <thead><tr><th scope="col">SKU</th><th scope="col">Item</th><th scope="col">Origin</th><th scope="col" class="num">Per unit</th><th scope="col">Basis</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
        </div>
      </div>
      <figcaption id="sample-cap">Live output from the sample catalog and the starter measure library, as of ${fmtDate(asOf)}.</figcaption>
    </figure>
  </section>

  <section class="band">
    <div class="wrap">
      <h2>Your costs move every few weeks. Your price list moves once a quarter.</h2>
      <div class="facts">
        <div class="fact"><p class="fact-num">$306k</p><p>Average extra tariffs paid per small-business importer in one year, across about 236,000 firms. <a href="https://www.americanprogress.org/article/in-the-first-year-president-trumps-tariffs-have-cost-small-business-importers-306000-on-average/">Center for American Progress</a></p></div>
        <div class="fact"><p class="fact-num">5%</p><p>Share of distributors that show a tariff surcharge on the invoice. Most bury it in landed cost, where nobody can audit or unwind it. <a href="https://www.supplychain247.com/article/tariffs-increase-distributors-naw-mdm-survey/erp">DSG survey of 128 distributors</a></p></div>
        <div class="fact"><p class="fact-num">3 → 1</p><p>“Your costs changed in 3 places during 2Q26. Your pricing changed once.” <a href="https://www.mdm.com/article/featured/featured-main/research-your-costs-changed-in-3-places-during-2q26-your-pricing-changed-once/">Modern Distribution Management</a></p></div>
        <div class="fact"><p class="fact-num">150 days</p><p>The life of the Section 122 surcharge, which expired on July 24, 2026. Anyone still billing it afterwards was over-charging. <a href="https://www.ttnews.com/articles/trump-tariffs-expire-july-24">Transport Topics</a></p></div>
      </div>
    </div>
  </section>

  <section class="wrap how" id="how">
    <h2>How it works</h2>
    <ol class="steps">
      <li>
        <p class="step-n">01</p>
        <div><h3>Import your catalog</h3><p>Paste or upload a CSV of SKUs with HTS code, country of origin, customs value, sell price and annual volume. Passline maps common ERP export headers automatically.</p></div>
      </li>
      <li>
        <p class="step-n">02</p>
        <div><h3>Match the measures in force</h3><p>Each SKU is matched against Section 301, 232 and 122 actions and any measures you add, with effective dates and stacking rules (for example, 232 goods excluded from 301 forced-labor duties). Every number traces back to a cited source.</p></div>
      </li>
      <li>
        <p class="step-n">03</p>
        <div><h3>Publish a dated schedule</h3><p>Pick a pass-through percentage, review what changed since the last version, and publish. Customers get a link to a clean notice showing the per-unit surcharge and why. Your ERP gets a CSV.</p></div>
      </li>
      <li>
        <p class="step-n">04</p>
        <div><h3>Catch drift the day it happens</h3><p>When a measure expires, starts or changes, Passline shows which surcharges are now too high (refund and trust risk) or too low (margin leak), and what each costs per year.</p></div>
      </li>
    </ol>
  </section>

  <section class="band band-sunk" id="pricing">
    <div class="wrap">
      <h2>Pricing</h2>
      <p class="lede">Every plan includes the measure library, drift monitoring and unlimited customer notices. Billed monthly, cancel anytime.</p>
      <div class="table-scroll">
      <table class="pricing">
        <thead><tr><th scope="col"><span class="sr-only">Feature</span></th><th scope="col">Starter<br><span class="price">$79</span><span class="per">/mo</span></th><th scope="col">Growth<br><span class="price">$249</span><span class="per">/mo</span></th><th scope="col">Pro<br><span class="price">$599</span><span class="per">/mo</span></th></tr></thead>
        <tbody>
          <tr><th scope="row">Active SKUs</th><td>500</td><td>5,000</td><td>25,000</td></tr>
          <tr><th scope="row">Team members</th><td>2</td><td>10</td><td>Unlimited</td></tr>
          <tr><th scope="row">Customer notice links</th><td>Unlimited</td><td>Unlimited</td><td>Unlimited</td></tr>
          <tr><th scope="row">ERP-ready CSV export</th><td>Yes</td><td>Yes</td><td>Yes</td></tr>
          <tr><th scope="row">Drift alerts by email</th><td>Weekly</td><td>Daily</td><td>Daily</td></tr>
          <tr><th scope="row">Refund pass-back worksheet</th><td>—</td><td>Yes</td><td>Yes</td></tr>
          <tr><th scope="row">Broker and multi-entity workspaces</th><td>—</td><td>—</td><td>Yes</td></tr>
        </tbody>
      </table>
      </div>
      <p><a class="btn btn-primary" href="/signup">Start 30-Day Free Trial</a></p>
    </div>
  </section>

  <section class="wrap faq">
    <h2>Questions distributors ask</h2>
    <details><summary>Where do the tariff rates come from?</summary><p>Each workspace starts with a curated library of US measures that cites its source, such as USTR or CBP notices. You can edit any measure or add your own, for example a supplier-specific rate your broker confirmed. Rates are dated, so past schedules always show the basis that applied at the time.</p></details>
    <details><summary>Is this legal or customs advice?</summary><p>No. Passline documents your pricing decisions and keeps them consistent with the measures you track. Classification and duty liability stay with your licensed customs broker.</p></details>
    <details><summary>Do I need an ERP integration?</summary><p>No. Import a CSV, then export the schedule as CSV for your ERP’s price-list import. Direct connectors for QuickBooks, NetSuite and Business Central are on the roadmap.</p></details>
    <details><summary>What happens when a tariff is struck down or refunded?</summary><p>The measure’s end date closes its window, drift monitoring flags every SKU still carrying the surcharge, and the overview estimates the refundable duties so you can decide what to pass back to customers.</p></details>
  </section>
</main>
${siteFooter()}`,
    { bodyClass: 'site' },
  );
}

export function authView(
  kind: 'login' | 'signup',
  csrf: string,
  values: Record<string, string> = {},
  errors: Record<string, string> = {},
  formError?: string,
  next = '',
) {
  const isLogin = kind === 'login';
  const body = html`<a class="skip" href="#main">Skip to content</a>
<main class="auth" id="main">
  <a class="brand" href="/">${brandMark()}<span>Passline</span></a>
  <div class="auth-card">
    <h1>${isLogin ? 'Sign in' : 'Start your free trial'}</h1>
    <p class="muted">${isLogin ? 'Welcome back.' : '30 days, no card. You can load a sample catalog to explore first.'}</p>
    ${formError ? html`<div class="flash flash-error" role="alert">${formError}</div>` : ''}
    <form method="post" action="/${kind}" novalidate data-submit-once>
      ${csrfField(csrf)}
      ${isLogin && next ? html`<input type="hidden" name="next" value="${next}">` : ''}
      ${isLogin
        ? ''
        : html`${field('Company name', 'org', values.org ?? '', { autocomplete: 'organization', required: true, error: errors.org, maxlength: 120 })}
               ${field('Your name', 'name', values.name ?? '', { autocomplete: 'name', required: true, error: errors.name, maxlength: 120 })}`}
      ${field('Work email', 'email', values.email ?? '', { type: 'email', autocomplete: 'email', required: true, spellcheck: false, error: errors.email, placeholder: 'you@company.com', maxlength: 254 })}
      ${field('Password', 'password', '', {
        type: 'password',
        autocomplete: isLogin ? 'current-password' : 'new-password',
        required: true,
        error: errors.password,
        hint: isLogin ? undefined : 'At least 10 characters.',
        maxlength: 200,
      })}
      <button class="btn btn-primary btn-block" type="submit">${isLogin ? 'Sign In' : 'Create Workspace'}</button>
    </form>
    <p class="muted switch">${isLogin ? html`New to Passline? <a href="/signup">Start a free trial</a>` : html`Already have an account? <a href="/login">Sign in</a>`}</p>
  </div>
</main>`;
  return plainPage(isLogin ? 'Sign in · Passline' : 'Start free trial · Passline', body, { bodyClass: 'site auth-page' });
}

export interface NoticeChanges {
  prevVersion: number;
  up: number;
  down: number;
  added: number;
  removed: number;
  measuresAdded: string[];
  measuresRemoved: string[];
}

/** Summarise what changed between two schedule versions, for the customer notice. */
export function noticeChanges(prevVersion: number, prev: ScheduleLine[], cur: ScheduleLine[]): NoticeChanges {
  const before = new Map(prev.map((l) => [l.sku.toLowerCase(), l.surcharge_cents]));
  const after = new Set(cur.map((l) => l.sku.toLowerCase()));
  let up = 0, down = 0, added = 0;
  for (const l of cur) {
    const b = before.get(l.sku.toLowerCase());
    if (b === undefined) { if (l.surcharge_cents > 0) added++; }
    else if (l.surcharge_cents > b) up++;
    else if (l.surcharge_cents < b) down++;
  }
  const removed = prev.filter((l) => !after.has(l.sku.toLowerCase()) && l.surcharge_cents > 0).length;
  const names = (ls: ScheduleLine[]) => {
    const m = new Map<string, string>();
    for (const l of ls) for (const b of JSON.parse(l.basis_json) as BasisItem[]) m.set(b.code, b.name);
    return m;
  };
  const pm = names(prev), cm = names(cur);
  return {
    prevVersion, up, down, added, removed,
    measuresAdded: [...cm].filter(([k]) => !pm.has(k)).map(([, n]) => n),
    measuresRemoved: [...pm].filter(([k]) => !cm.has(k)).map(([, n]) => n),
  };
}

function changesBlock(c: NoticeChanges) {
  const parts: string[] = [];
  if (c.down) parts.push(`${fmtInt(c.down)} ${c.down === 1 ? 'item' : 'items'} went down`);
  if (c.up) parts.push(`${fmtInt(c.up)} went up`);
  if (c.added) parts.push(`${fmtInt(c.added)} newly carry a surcharge`);
  if (c.removed) parts.push(`${fmtInt(c.removed)} no longer listed`);
  return html`<section class="notice-changes" aria-labelledby="changes-h">
  <h2 id="changes-h">What changed since version ${c.prevVersion}</h2>
  <p>${parts.length ? parts.join(', ') + '.' : 'No surcharge amounts changed.'}</p>
  ${c.measuresRemoved.length ? html`<p><strong>No longer applied:</strong> ${c.measuresRemoved.join('; ')}.</p>` : ''}
  ${c.measuresAdded.length ? html`<p><strong>Newly applied:</strong> ${c.measuresAdded.join('; ')}.</p>` : ''}
</section>`;
}

export function noticeView(org: Org, s: Schedule, lines: ScheduleLine[], token: string, changes: NoticeChanges | null = null) {
  const superseded = s.status === 'superseded';
  const withSurcharge = lines.filter((l) => l.surcharge_cents > 0);
  const rows = withSurcharge.map((l) => {
    const basis = JSON.parse(l.basis_json) as BasisItem[];
    return html`<tr>
      <td class="mono" translate="no">${l.sku}</td>
      <td>${l.description}</td>
      <td class="mono">${l.hts.replace(/^(\d{4})(\d{2})(\d{2})?(\d{2})?$/, (_m, a, b, c, d) => [a, b, c, d].filter(Boolean).join('.'))}</td>
      <td class="mono">${l.origin}</td>
      <td class="num">${fmtCents(l.surcharge_cents)}</td>
      <td><ul class="basis">${basis.map(
        (b) => html`<li><a href="${b.source_url}" rel="noopener">${b.name}</a>: ${fmtBp(b.rate_bp)} <span class="muted">since ${fmtDate(b.effective_from)}</span></li>`,
      )}</ul></td>
    </tr>`;
  });
  const body = html`<main class="notice wrap" id="main">
  ${superseded ? html`<div class="flash flash-info" role="status">This schedule has been superseded by a newer version. Ask ${org.name} for the current link.</div>` : ''}
  <header class="notice-head">
    <div>
      <p class="eyebrow">Tariff surcharge schedule · version ${s.version}</p>
      <h1 translate="no">${org.name}</h1>
      <p class="lede">The surcharges below recover additional US import duties (beyond normal MFN duty) that apply to these items. Each line lists the measures it is based on. The surcharge is ${fmtBp(s.pass_through_bp)} of the duty per unit.</p>
    </div>
    <dl class="notice-meta">
      <div><dt>Effective</dt><dd>${fmtDate(s.effective_date)}</dd></div>
      <div><dt>Published</dt><dd>${s.published_at ? fmtDate(s.published_at.slice(0, 10)) : '—'}</dd></div>
      <div><dt>Items with surcharge</dt><dd class="num">${fmtInt(withSurcharge.length)} of ${fmtInt(lines.length)}</dd></div>
    </dl>
  </header>
  ${s.note ? html`<p class="notice-note">${s.note}</p>` : ''}
  ${changes ? changesBlock(changes) : ''}
  <p class="noprint actions-inline"><a class="btn btn-sm" href="/n/${token}.csv" download>Download CSV</a> <button class="btn btn-sm" type="button" data-print>Print or Save as PDF</button></p>
  ${withSurcharge.length
    ? html`<div class="table-scroll"><table class="ledger">
    <thead><tr><th scope="col">SKU</th><th scope="col">Item</th><th scope="col">HTS</th><th scope="col">Origin</th><th scope="col" class="num">Surcharge per unit</th><th scope="col">Basis</th></tr></thead>
    <tbody>${rows}</tbody></table></div>`
    : html`<p class="empty">No items on this schedule carry a tariff surcharge.</p>`}
  <footer class="notice-foot muted">
    <p>Items not listed carry no tariff surcharge on this schedule. Surcharges are recalculated when the cited measures change; a new version supersedes this one.</p>
    <p>Prepared with Passline. Questions about this schedule should go to ${org.name}.</p>
  </footer>
</main>`;
  return plainPage(`Tariff surcharge schedule v${s.version}: ${org.name}`, body, { noindex: true, bodyClass: 'notice-page' });
}

export function centerMessage(title: string, text: string | SafeHtml) {
  return plainPage(title, html`<main class="center-card" id="main"><h1>${title}</h1><p>${text}</p></main>`, { noindex: true });
}

