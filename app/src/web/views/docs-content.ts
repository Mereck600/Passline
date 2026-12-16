/**
 * User documentation for the public /docs section.
 *
 * Every rule stated here mirrors the code it describes (csv.ts, engine.ts, routes/app.ts, refunds.ts).
 * The worked examples are re-computed by tests/unit/docs.test.ts, so a change to the engine that makes
 * a number here wrong fails the build.
 */
import { html, type SafeHtml } from '../html.js';
import { API_DOCS } from './docs-api.js';

export interface DocSection {
  id: string;
  title: string;
  body: SafeHtml;
}

export interface DocArticle {
  slug: string;
  group: string;
  title: string;
  summary: string;
  sections: DocSection[];
}

const note = (body: SafeHtml | string) => html`<aside class="callout"><p class="callout-label">Note</p><div>${body}</div></aside>`;
const tip = (body: SafeHtml | string) => html`<aside class="callout callout-tip"><p class="callout-label">Tip</p><div>${body}</div></aside>`;
const warn = (body: SafeHtml | string) =>
  html`<aside class="callout callout-warn"><p class="callout-label">Important</p><div>${body}</div></aside>`;
const ui = (label: string) => html`<span class="ui">${label}</span>`;
const path = (...parts: string[]) => html`<span class="ui-path">${parts.map((p, i) => html`${i ? html`<span aria-hidden="true"> › </span>` : ''}${ui(p)}`)}</span>`;

export const DOCS: DocArticle[] = [
  // ── Start here ────────────────────────────────────────────────────
  {
    slug: 'getting-started',
    group: 'Start here',
    title: 'Getting started',
    summary: 'What Passline does, what you need, and how to publish your first surcharge schedule in about 15 minutes.',
    sections: [
      {
        id: 'what-passline-does',
        title: 'What Passline does',
        body: html`<p>Passline works out a defensible per-SKU tariff surcharge from the US duties in force on a given date. It keeps a dated record of every surcharge you publish, and it tells you when a surcharge has become wrong.</p>
<p>It does four jobs:</p>
<ol>
  <li><strong>Calculate.</strong> Each SKU is matched against the tariff measures in your workspace (Section 301, Section 232, Section 122 and any you add) by HTS code, country of origin and date. Stacking rules decide which measures combine.</li>
  <li><strong>Publish.</strong> You freeze the results into a versioned <a href="/docs/schedules">surcharge schedule</a> with an effective date. Customers get a link to a clean notice that shows the surcharge and the legal basis for it, never your costs or margins.</li>
  <li><strong>Monitor.</strong> When a measure starts, ends or changes, Passline compares your live schedule with what today's measures justify. It flags every SKU where you are now <a href="/docs/drift">over-collecting or under-recovering</a>, with the dollar effect per year.</li>
  <li><strong>Unwind.</strong> When a tariff is struck down and refunded, the <a href="/docs/refunds">refund pass-back worksheet</a> estimates how much your surcharges collected under it, by schedule version and SKU.</li>
</ol>
${note(html`<p>Passline documents your pricing decisions. It is not legal or customs-brokerage advice. Your licensed customs broker remains responsible for classification and duty liability.</p>`)}`,
      },
      {
        id: 'what-you-need',
        title: 'What you need before you start',
        body: html`<p>For each SKU you want to surcharge, you need five facts, usually available from your ERP or your broker's entry records:</p>
<table class="doc-table">
  <thead><tr><th scope="col">Field</th><th scope="col">Example</th><th scope="col">Where to find it</th></tr></thead>
  <tbody>
    <tr><td>SKU</td><td class="mono">FB-HX-0516</td><td>Your item number</td></tr>
    <tr><td>HTS code</td><td class="mono">7318.15.2065</td><td>Commercial invoice, entry summary (CBP Form 7501) or your broker</td></tr>
    <tr><td>Country of origin</td><td class="mono">CN</td><td>Two-letter ISO code from the entry summary</td></tr>
    <tr><td>Unit customs value</td><td class="mono">6.40</td><td>Entered value per selling unit, in US dollars</td></tr>
    <tr><td>Unit sell price</td><td class="mono">18.90</td><td>Your price list</td></tr>
  </tbody>
</table>
<p>Annual units sold is optional. Without it, surcharges are still correct, but the yearly dollar estimates for drift and refunds show as zero.</p>`,
      },
      {
        id: 'quick-start',
        title: 'Quick start: your first schedule',
        body: html`<ol class="doc-steps">
  <li><p><strong>Create a workspace.</strong> Go to <a href="/signup">Start free trial</a> and enter your company name, your name, your work email and a password of at least 10 characters. The trial runs 30 days and needs no card.</p></li>
  <li><p><strong>Load data.</strong> On the ${ui('Overview')} page, choose ${ui('Load Sample Catalog')} to explore with 36 example SKUs, or ${ui('Import CSV')} to bring your own. See <a href="/docs/importing">Import your catalog</a>.</p></li>
  <li><p><strong>Check the measures.</strong> Open ${ui('Measures')}. Your workspace starts with a copy of the starter library of US measures. Confirm the rates and dates with your broker, and edit or add any that apply to you. See <a href="/docs/measures">Tariff measures</a>.</p></li>
  <li><p><strong>Review the catalog.</strong> Open ${ui('Catalog')}. Each SKU shows its additional duty per unit and the surcharge those measures justify. Open any SKU to see exactly which measures applied.</p></li>
  <li><p><strong>Draft a schedule.</strong> Open ${ui('Schedules')}, pick an effective date and a pass-through percentage, and choose ${ui('Calculate Draft')}. Review the up, down and new counts.</p></li>
  <li><p><strong>Publish and share.</strong> Choose ${ui('Publish Version 1')}. Copy the customer link from ${ui('Share with customers')} and send it with your price update. Use ${ui('Export CSV for ERP')} to load the new surcharges into your billing system.</p></li>
</ol>
${tip(html`<p>Use the sample catalog first. It includes SKUs that hit every stacking rule, so you can see how Section 232 goods are excluded from the forced-labor duty, and how expired measures stop applying.</p>`)}`,
      },
      {
        id: 'navigating',
        title: 'Finding your way around',
        body: html`<p>Once you are signed in, the top bar has six pages:</p>
<dl class="doc-dl">
  <dt>Overview</dt><dd>Your annual tariff exposure, how much of it the live schedule recovers, the SKUs drifting the most, measures starting or ending in the next 60 days, refundable duties and recent activity.</dd>
  <dt>Catalog</dt><dd>Every SKU with its duty, live surcharge, justified surcharge and drift status. Search, filter, add, import and export.</dd>
  <dt>Measures</dt><dd>The tariff measures the engine applies, with their scope, rates and date windows.</dd>
  <dt>Schedules</dt><dd>Every published, superseded and draft schedule, and the form to draft a new one.</dd>
  <dt>Refunds</dt><dd>The refund pass-back worksheet for measures marked refundable.</dd>
  <dt>Settings</dt><dd>Company name, default pass-through, rounding, drift threshold, team and activity log.</dd>
</dl>`,
      },
    ],
  },
  {
    slug: 'concepts',
    group: 'Start here',
    title: 'Key concepts',
    summary: 'The terms Passline uses, from HTS codes to justified surcharges and drift.',
    sections: [
      {
        id: 'glossary',
        title: 'Glossary',
        body: html`<dl class="doc-dl">
  <dt id="term-sku">SKU</dt><dd>One item you sell. SKU codes are unique within a workspace and are matched without regard to upper or lower case.</dd>
  <dt id="term-hts">HTS code</dt><dd>The Harmonized Tariff Schedule number that classifies the item on import. Passline stores 6 to 10 digits and ignores dots, so <span class="mono">7318.15.2065</span> and <span class="mono">7318152065</span> are the same.</dd>
  <dt id="term-origin">Country of origin</dt><dd>The two-letter ISO country code where the item was made, such as <span class="mono">CN</span>, <span class="mono">VN</span> or <span class="mono">MX</span>. Tariffs follow origin, not the country you shipped from.</dd>
  <dt id="term-unit-value">Unit customs value</dt><dd>The entered value of one selling unit, in US dollars. Ad valorem duties are a percentage of this value.</dd>
  <dt id="term-measure">Measure</dt><dd>One tariff action with a rate, a scope (HTS prefixes and origins), a date window and a legal authority, such as "Section 301 China, Lists 1–3, 25%".</dd>
  <dt id="term-authority">Authority</dt><dd>The law a measure is issued under, such as <em>Section 232</em>. Stacking rules refer to authorities.</dd>
  <dt id="term-stacking">Stacking rule</dt><dd>A rule that one measure does not apply when another authority already applies to the same line. In Passline this is the measure's ${ui('Not stacked with')} field.</dd>
  <dt id="term-additional-duty">Additional duty</dt><dd>The duty from your tracked measures on top of normal (MFN) duty. Passline surcharges only this additional duty.</dd>
  <dt id="term-pass-through">Pass-through</dt><dd>The share of the additional duty you recover from customers. 100% recovers all of it; 50% recovers half. Values from 0% to 150% are accepted.</dd>
  <dt id="term-justified">Justified surcharge</dt><dd>What today's measures support for a SKU, using your workspace's default pass-through and rounding.</dd>
  <dt id="term-live">Live surcharge</dt><dd>What your currently published schedule charges for the SKU.</dd>
  <dt id="term-schedule">Schedule</dt><dd>A frozen, versioned copy of every SKU's surcharge and its basis on an effective date. Each schedule is a <em>draft</em>, <em>published</em> (live) or <em>superseded</em>.</dd>
  <dt id="term-drift">Drift</dt><dd>The gap between the live surcharge and the justified surcharge. See <a href="/docs/drift">Monitor drift</a>.</dd>
  <dt id="term-notice">Customer notice</dt><dd>The public, read-only page for a published schedule, opened by a private link you share with customers.</dd>
  <dt id="term-refundable">Refundable measure</dt><dd>A measure that has been invalidated and whose duties importers can recover, such as the IEEPA tariffs struck down on February 20, 2026.</dd>
</dl>`,
      },
      {
        id: 'how-it-fits',
        title: 'How the pieces fit together',
        body: html`<p>Your <strong>catalog</strong> and your <strong>measures</strong> produce a justified surcharge for every SKU. That calculation runs continuously, so it always reflects today's date.</p>
<p>A <strong>schedule</strong> is a snapshot of that calculation on an effective date. Once published, it never changes, even if you later edit a SKU or a measure. That is what makes it an audit record.</p>
<p><strong>Drift</strong> is the difference between the snapshot your customers are paying (the live schedule) and the continuous calculation. When drift appears, you draft and publish a new version, and the cycle repeats.</p>`,
      },
    ],
  },

  // ── Set up ────────────────────────────────────────────────────────
  {
    slug: 'importing',
    group: 'Set up your workspace',
    title: 'Import your catalog',
    summary: 'CSV columns, accepted header names, validation rules, limits and how re-imports update existing SKUs.',
    sections: [
      {
        id: 'steps',
        title: 'Import a CSV',
        body: html`<ol class="doc-steps">
  <li><p>Go to ${path('Catalog', 'Import CSV')}.</p></li>
  <li><p>Choose a CSV file or paste the CSV text into the box. To start from a correct layout, choose ${ui('Download Template')}.</p></li>
  <li><p>Choose ${ui('Import SKUs')}. If every row is valid, you return to the catalog with a message such as "Import complete: 120 added, 14 updated."</p></li>
  <li><p>If any row has a problem, nothing is imported. The page lists each problem by line number so you can fix the file and try again.</p></li>
</ol>
${note(html`<p>An import is all-or-nothing. A file with one bad row imports no rows, so your catalog is never left half-updated.</p>`)}`,
      },
      {
        id: 'columns',
        title: 'Columns',
        body: html`<p>The first row must be a header row. Column order does not matter, and header names are not case-sensitive. Passline recognises these names:</p>
<div class="table-scroll"><table class="doc-table">
  <thead><tr><th scope="col">Field</th><th scope="col">Required</th><th scope="col">Accepted header names</th><th scope="col">Rules</th></tr></thead>
  <tbody>
    <tr><td>SKU</td><td>Yes</td><td class="mono">sku, item, item number, item_no, part number, part</td><td>1 to 64 characters. Must be unique in the file, ignoring case.</td></tr>
    <tr><td>Description</td><td>No</td><td class="mono">description, desc, name, item description, product</td><td>Up to 200 characters are kept.</td></tr>
    <tr><td>HTS code</td><td>Yes</td><td class="mono">hts, hts code, hts_code, htsus, hs code, tariff code</td><td>6 to 10 digits. Dots and spaces are ignored.</td></tr>
    <tr><td>Origin</td><td>Yes</td><td class="mono">origin, country of origin, coo, country</td><td>Two-letter ISO code, such as CN. Lower case is accepted.</td></tr>
    <tr><td>Unit value</td><td>Yes</td><td class="mono">unit value, customs value, unit_value, unit cost, cost, entered value</td><td>US dollars, zero or more. A <span class="mono">$</span> sign and thousands commas are accepted.</td></tr>
    <tr><td>Unit price</td><td>Yes</td><td class="mono">unit price, price, sell price, unit_price, list price</td><td>US dollars, zero or more.</td></tr>
    <tr><td>Annual units</td><td>No</td><td class="mono">annual units, annual_units, units per year, annual volume, volume, qty</td><td>Whole number, zero or more. Empty means 0.</td></tr>
  </tbody>
</table></div>
<p>Columns with other names are ignored, so you can import an ERP export without deleting extra columns.</p>
<p>Example file:</p>
<pre class="code"><code>sku,description,hts,origin,unit value,unit price,annual units
ABC-100,"Hex bolt, grade 8, box of 100",7318.15.2065,CN,6.40,18.90,4200
ABC-200,Aluminum ladder 8 ft,7616.99.5190,VN,41.00,119.00,300</code></pre>
${tip(html`<p>Wrap any value that contains a comma in double quotes, as in the first row above. Spreadsheet programs do this for you when they save as CSV.</p>`)}`,
      },
      {
        id: 'updates',
        title: 'Re-importing and updating SKUs',
        body: html`<p>Importing is safe to repeat. Rows are matched to existing SKUs by SKU code, ignoring case:</p>
<ul>
  <li>A SKU that does not exist yet is <strong>added</strong>.</li>
  <li>A SKU that already exists is <strong>updated</strong> with the file's values.</li>
  <li>SKUs that are not in the file are <strong>left alone</strong>. Importing never deletes anything.</li>
</ul>
<p>To keep Passline in step with your ERP, export the same report each week and import it. To remove discontinued SKUs, delete them from the catalog (see <a href="/docs/catalog#edit-delete">Edit or delete a SKU</a>).</p>
<p>Updating a SKU changes its justified surcharge immediately. It does not change any published schedule.</p>`,
      },
      {
        id: 'limits',
        title: 'Limits',
        body: html`<ul>
  <li>Up to 25,000 SKU rows per import. Split larger files and import them one after another.</li>
  <li>Your plan sets the number of active SKUs in the workspace: 500 on Starter, 5,000 on Growth and 25,000 on Pro.</li>
  <li>Files must be UTF-8 or plain ASCII CSV. Excel's "CSV UTF-8" format works.</li>
</ul>`,
      },
      {
        id: 'sample',
        title: 'The sample catalog',
        body: html`<p>${ui('Load Sample Catalog')} on the Overview page adds 36 SKUs from a fictional industrial supplier: fasteners, electrical, plumbing, aluminum and furniture items from 10 countries. It is designed to exercise every measure in the starter library.</p>
<p>Loading it never overwrites a SKU you already have with the same code. You can delete sample SKUs at any time.</p>`,
      },
      {
        id: 'errors',
        title: 'Import error messages',
        body: html`<div class="table-scroll"><table class="doc-table">
  <thead><tr><th scope="col">Message</th><th scope="col">What to do</th></tr></thead>
  <tbody>
    <tr><td>Missing column(s): …</td><td>A required column could not be found. Rename the header to one of the <a href="#columns">accepted names</a>, or start from the template.</td></tr>
    <tr><td>Add a header row and at least one SKU row.</td><td>The file is empty or has only one line.</td></tr>
    <tr><td>SKU … appears twice</td><td>Two rows share a SKU code (ignoring case). Remove or rename one.</td></tr>
    <tr><td>HTS must have 6–10 digits</td><td>The code is too short or too long once dots are removed. Use at least the 6-digit subheading.</td></tr>
    <tr><td>Origin must be a 2-letter country code (e.g. CN)</td><td>Replace country names such as "China" with ISO codes.</td></tr>
    <tr><td>Unit value must be a non-negative amount</td><td>The value is empty, negative or not a number. Remove text such as "USD".</td></tr>
    <tr><td>Annual units must be a whole number</td><td>Remove decimals. Leave the cell empty if you don't know.</td></tr>
    <tr><td>Split the file: imports are limited to 25,000 rows.</td><td>Import the file in parts.</td></tr>
  </tbody>
</table></div>`,
      },
    ],
  },
  {
    slug: 'catalog',
    group: 'Set up your workspace',
    title: 'Work with your catalog',
    summary: 'Search and filter SKUs, read a SKU’s duty stack, add, edit, delete and export.',
    sections: [
      {
        id: 'columns',
        title: 'Reading the catalog',
        body: html`<p>The ${ui('Catalog')} page lists every SKU, 100 per page. For each SKU you see:</p>
<dl class="doc-dl">
  <dt>Unit value</dt><dd>The customs value you entered.</dd>
  <dt>Duty / unit</dt><dd>The additional duty from all measures that apply today.</dd>
  <dt>Live surcharge</dt><dd>What your published schedule charges. Blank if nothing is published.</dd>
  <dt>Justified</dt><dd>What today's measures support at your default pass-through and rounding.</dd>
  <dt>Status</dt><dd>${ui('In line')}, ${ui('Over-collecting')}, ${ui('Under-recovering')} or ${ui('Not on schedule')}. See <a href="/docs/drift#statuses">drift statuses</a>.</dd>
</dl>`,
      },
      {
        id: 'search',
        title: 'Search and filter',
        body: html`<p>The ${ui('Search')} box matches:</p>
<ul>
  <li>any part of a SKU code or description, such as <span class="mono">bolt</span>;</li>
  <li>an exact origin code, such as <span class="mono">VN</span>;</li>
  <li>the start of an HTS code, when you type 4 or more digits, such as <span class="mono">7318</span> or <span class="mono">7318.15</span>.</li>
</ul>
<p>The ${ui('Status')} menu narrows the list to ${ui('Any drift')}, one drift status, or ${ui('Has additional duty')} (SKUs where at least one measure applies). Choose ${ui('Apply Filters')}; choose ${ui('Clear')} to show everything again.</p>`,
      },
      {
        id: 'sku-page',
        title: 'The SKU page and its duty stack',
        body: html`<p>Select a SKU code to open its page. The ${ui('Duty stack')} panel shows every measure that applies today, its rate and the duty per unit it adds. Measures that matched but were removed by a stacking rule are listed under it as not stacked, with the authority that removed them.</p>
<p>The page also shows the surcharge on the live schedule and the justified surcharge, so you can see at a glance why a SKU is drifting.</p>
${tip(html`<p>If a SKU shows no additional duty when you expected some, check its HTS code and origin first. Then check the scope of the measure you expected on the ${ui('Measures')} page. Most surprises come from an HTS prefix that doesn't cover the code.</p>`)}`,
      },
      {
        id: 'add',
        title: 'Add a SKU by hand',
        body: html`<p>Choose ${path('Catalog', 'Add SKU')}, fill in the same fields as the <a href="/docs/importing#columns">import columns</a> and choose ${ui('Save SKU')}. Passline won't accept a SKU code that already exists.</p>`,
      },
      {
        id: 'edit-delete',
        title: 'Edit or delete a SKU',
        body: html`<p>Open the SKU, change any field in ${ui('Details')} and choose ${ui('Save Changes')}. The justified surcharge updates as soon as you save.</p>
<p>To delete, choose ${ui('Delete SKU')} at the bottom of the SKU page and confirm. Published schedules keep their copy of the line, so customer notices and history are unaffected.</p>`,
      },
      {
        id: 'export',
        title: 'Export the catalog',
        body: html`<p>${path('Catalog', 'Export CSV')} downloads every SKU with its unit value, unit price, annual units, duty per unit, justified surcharge, live surcharge and drift status. Use it for analysis in a spreadsheet or to share with your broker.</p>
${note(html`<p>Exported text that begins with <span class="mono">=</span>, <span class="mono">+</span>, <span class="mono">-</span> or <span class="mono">@</span> is prefixed with an apostrophe so spreadsheet programs don't run it as a formula.</p>`)}`,
      },
    ],
  },
  {
    slug: 'measures',
    group: 'Set up your workspace',
    title: 'Tariff measures',
    summary: 'How measures are scoped by HTS, origin and date, how stacking rules work, and how to add or edit one.',
    sections: [
      {
        id: 'library',
        title: 'The starter library',
        body: html`<p>Each new workspace gets its own copy of the current measure library from the <a href="/docs/rate-feed">rate feed</a>. Each measure cites its source, such as a USTR or CBP notice. Because the copy is yours, editing a measure never affects another company, and a feed update never changes your rates without you knowing: it waits on the ${ui('Rate Feed')} page for you to review.</p>
<p>In the measures list, a ${ui('Feed')} tag marks measures that come from the feed. ${ui('Custom')} marks measures you added yourself; the feed never touches those.</p>
${warn(html`<p>Treat the starter library as a starting point. Rates, product scope and exclusions change often, and the library cannot know your specific entries. Have your licensed customs broker confirm the measures that apply to your goods before you publish.</p>`)}
<p>The ${ui('Status')} column shows ${ui('In force')} for measures active today, ${ui('Scheduled')} for those that start later and ${ui('Ended')} for those whose end date has passed. Ended measures stay in the list because past schedules depend on them.</p>`,
      },
      {
        id: 'fields',
        title: 'Measure fields',
        body: html`<div class="table-scroll"><table class="doc-table">
  <thead><tr><th scope="col">Field</th><th scope="col">Meaning</th><th scope="col">Example</th></tr></thead>
  <tbody>
    <tr><td>Code</td><td>A short unique identifier, 2 to 40 letters, digits, dots or dashes.</td><td class="mono">S301-CN-L3</td></tr>
    <tr><td>Name</td><td>Shown to customers on the notice. Use the official name.</td><td>Section 301 China, Lists 1–3</td></tr>
    <tr><td>Legal authority</td><td>The law the measure is issued under. Stacking rules match on this.</td><td>Section 301</td></tr>
    <tr><td>Rate (%)</td><td>Ad valorem rate on the unit customs value, from 0 to 1000.</td><td>25 or 7.5</td></tr>
    <tr><td>HTS prefixes</td><td>Comma-separated, each 2 to 10 digits. Empty applies to every HTS code.</td><td class="mono">8471, 7318.15</td></tr>
    <tr><td>Origins</td><td>Comma-separated ISO codes, or <span class="mono">*</span> for all countries.</td><td class="mono">CN, VN</td></tr>
    <tr><td>Not stacked with</td><td>Authorities whose presence on the same SKU removes this measure.</td><td>Section 232</td></tr>
    <tr><td>Effective from</td><td>First day the measure applies.</td><td>2026-07-25</td></tr>
    <tr><td>Effective to</td><td>Last day it applies. Empty means open-ended.</td><td>2026-07-24</td></tr>
    <tr><td>Refundable</td><td>Tick when the measure has been invalidated and its duties can be recovered.</td><td>IEEPA tariffs</td></tr>
    <tr><td>Source URL</td><td>Link to the official notice. Customers see it on the notice.</td><td class="mono">https://ustr.gov/…</td></tr>
  </tbody>
</table></div>`,
      },
      {
        id: 'matching',
        title: 'How a measure is matched to a SKU',
        body: html`<p>A measure applies to a SKU on a date when all three are true:</p>
<ol>
  <li><strong>Date.</strong> The date falls on or after ${ui('Effective from')}, and on or before ${ui('Effective to')} if there is one. Both days are included.</li>
  <li><strong>Origin.</strong> The SKU's origin is in ${ui('Origins')}, or ${ui('Origins')} is <span class="mono">*</span>.</li>
  <li><strong>HTS.</strong> The SKU's HTS code starts with one of the ${ui('HTS prefixes')}, or there are none. A prefix of <span class="mono">7318</span> covers <span class="mono">7318.15.2065</span> and every other code in heading 7318.</li>
</ol>`,
      },
      {
        id: 'stacking',
        title: 'Stacking rules',
        body: html`<p>By default, every matching measure applies and their duties add up. Some tariff actions say they don't apply to goods already covered by another action. Model this with ${ui('Not stacked with')}.</p>
<p>After matching, Passline collects the authorities of all matching measures. A measure is then removed if any authority in its ${ui('Not stacked with')} list is among them. A measure is never removed by another measure of its own authority.</p>
<p>Example from the starter library: the Section 301 forced-labor duty (10%) lists <em>Section 232</em> under ${ui('Not stacked with')}. For a Chinese steel bolt, Section 232 steel applies, so the forced-labor duty is removed. For a Chinese plastic part, no Section 232 measure applies, so the forced-labor duty stays.</p>
${tip(html`<p>Matching is not case-sensitive, but the spelling must agree. If a measure's authority is "Section 232", write "Section 232" in other measures' ${ui('Not stacked with')} fields, not "S232".</p>`)}`,
      },
      {
        id: 'add-edit',
        title: 'Add, edit or end a measure',
        body: html`<ul>
  <li><strong>Add:</strong> choose ${path('Measures', 'Add Measure')}, fill in the fields and save. Every SKU is re-evaluated immediately.</li>
  <li><strong>Change a rate:</strong> if the old rate was in force for a period you have published schedules for, don't overwrite it. Set the old measure's ${ui('Effective to')} to the day before the change and add a new measure with the new rate from the change date. This keeps your history accurate.</li>
  <li><strong>End a measure:</strong> set ${ui('Effective to')} to its last day. From the next day, SKUs stop carrying it and any live surcharge that included it will show as over-collecting.</li>
  <li><strong>Delete:</strong> use ${ui('Delete Measure')} only for a measure added by mistake. Published schedules keep the basis they were built with.</li>
</ul>
<p>Every change is recorded in the activity log with the old and new rate and dates.</p>`,
      },
      {
        id: 'scenarios',
        title: 'Planning for proposed tariffs',
        body: html`<p>You can add a measure that hasn't been enacted yet, with a future ${ui('Effective from')} date, to see its effect. The starter library includes one such scenario, a proposed excess-capacity action. It does nothing until its start date, but it appears in ${ui('Coming up in 60 days')} on the Overview as the date approaches.</p>
<p>To price a scenario today, draft a schedule with the scenario's effective date. Then discard the draft once you have read the totals. Delete the scenario measure if the action is not adopted.</p>`,
      },
    ],
  },

  // ── Price and publish ─────────────────────────────────────────────
  {
    slug: 'rate-feed',
    group: 'Set up your workspace',
    title: 'The rate feed',
    summary: 'How Passline keeps your measures current: reviewing feed updates, their catalog impact, automatic updates and Federal Register notices.',
    sections: [
      {
        id: 'overview',
        title: 'What the rate feed does',
        body: html`<p>Tariff rates, scopes and dates change often. The rate feed is a maintained list of US tariff measures that Passline checks on a schedule (every 6 hours by default). When a measure in the feed is added, changed or withdrawn, Passline compares it with your workspace and lists the difference on the ${ui('Rate Feed')} page.</p>
<p>Nothing in your workspace changes until you accept an update, unless you have turned on <a href="#auto">automatic updates</a>. When updates are waiting, a banner on the Overview tells you how many.</p>
${note(html`<p>The feed tells you a rate changed. It doesn’t change your published schedule. After you accept an update, Passline re-evaluates every SKU and <a href="/docs/drift">drift</a> shows which surcharges to correct in your next schedule.</p>`)}`,
      },
      {
        id: 'updates',
        title: 'Kinds of update',
        body: html`<div class="table-scroll"><table class="doc-table">
  <thead><tr><th scope="col">Update</th><th scope="col">What happened</th><th scope="col">What accepting does</th></tr></thead>
  <tbody>
    <tr><td>${ui('Changed')}</td><td>The feed’s rate, scope, dates, stacking rule, source or notes differ from your copy.</td><td>Replaces your values with the feed’s. A table shows each field in your workspace next to the feed’s value.</td></tr>
    <tr><td>${ui('New measure')}</td><td>The feed lists a measure you don’t have.</td><td>Adds it to your measures. If you already have a custom measure with the same code, accepting overwrites it with the feed’s values and links it to the feed.</td></tr>
    <tr><td>${ui('Withdrawn')}</td><td>The measure was removed from the feed, usually because it was entered in error or replaced by one with a new code.</td><td>Deletes it from your workspace. Published schedules keep their history.</td></tr>
  </tbody>
</table></div>
<p>A measure that ends on schedule is not withdrawn. Its ${ui('Effective to')} date is set instead, and it stays in your list because past schedules depend on it.</p>`,
      },
      {
        id: 'impact',
        title: 'Reading the catalog impact',
        body: html`<p>Each update shows how many SKUs it changes and how much their justified surcharges move per year at your current annual volumes, using your workspace pass-through and rounding. For example:</p>
<blockquote class="example"><p>Section 301 List 4A rises from 7.5% to 15%. One SKU, a steel-toe boot from China with a unit value of $24.00 and 900 units a year, carries $1.80 of List 4A duty today and $3.60 after the change. At 100% pass-through: <strong>1 SKU changes today: justified surcharges move +$1,620 a year.</strong></p></blockquote>
<p>The comparison is made today, or on the measure’s start date if it starts later, so an announced future increase shows its full effect. When no SKU is affected, the update says so. The impact is an estimate from your catalog data, not your entry records.</p>`,
      },
      {
        id: 'review',
        title: 'Accepting or ignoring updates',
        body: html`<ol class="doc-steps">
  <li>Open ${ui('Rate Feed')} in the top navigation, or choose ${ui('Review Updates')} on the Overview banner.</li>
  <li>Read each update and its catalog impact. Choose ${ui('Open your measure')} to see your full copy.</li>
  <li>Choose ${ui('Accept Change')}, ${ui('Add Measure')} or ${ui('Remove Measure')} to apply it, or ${ui('Ignore')} to leave your measure as it is.</li>
  <li>To apply everything at once, choose ${ui('Accept All')}. This includes withdrawals.</li>
</ol>
<p>Ignoring an update hides that version of it. If the feed changes the same measure again later, the new change appears as a fresh update. Every accept and ignore is recorded in the <a href="/docs/settings#activity">activity log</a>.</p>`,
      },
      {
        id: 'local-edits',
        title: 'Your own edits',
        body: html`<p>You can edit any measure, including ones from the feed, for example to narrow its HTS scope after your broker confirms an exclusion. The feed won’t overwrite your edit. If the feed later changes that measure, the update compares the feed’s new values with your edited ones, so you can decide which to keep.</p>
<p>If you delete a feed measure, it doesn’t come back as a new measure on the next check. It is offered again only if the feed changes it.</p>`,
      },
      {
        id: 'auto',
        title: 'Automatic updates',
        body: html`<p>In ${path('Settings', 'Rate feed updates')} you can choose ${ui('Apply new and changed measures automatically')}. New and changed measures are then applied as soon as the feed delivers them, and recorded in the activity log as made by System.</p>
${warn(html`<p>Withdrawn measures always wait for a person, even with automatic updates on, because accepting one deletes a measure. Automatic updates change your measures and therefore your drift figures, but they never publish a schedule.</p>`)}`,
      },
      {
        id: 'notices',
        title: 'Federal Register notices',
        body: html`<p>The ${ui('Rate Feed')} page also lists recent documents published in the Federal Register by USTR, CBP, the Bureau of Industry and Security and the White House. Each links to the official document and shows its publication date, type and, when known, its effective date.</p>
<p>Three filters sit above the list:</p>
<ul>
  <li><strong>${ui('Tariff actions')}</strong> (the default) shows notices about tariff actions such as Section 301, Section 232, IEEPA or additional duties. Routine paperwork, such as information-collection requests, broker exam dates and user-fee changes, is hidden.</li>
  <li><strong>${ui('Mention my SKUs')}</strong> shows tariff actions that name a country or HTS code your catalog carries. A tag shows how many of your SKUs match, for example ${ui('3 of your SKUs · CN')}. When a notice names both countries and HTS codes, a SKU must match both.</li>
  <li><strong>${ui('All')}</strong> shows everything collected, including the hidden paperwork.</li>
</ul>
<p>Matching reads the notice’s title and summary, so it can miss products described only in a notice’s annex, and it can’t tell which products a notice covers if it names neither a country nor an HTS code. Treat a match as a prompt to read the notice, not a ruling.</p>
<p>Notices are early warnings. Passline doesn’t change measures from them, because a notice usually needs interpretation before it becomes a rate. If a notice affects your products before the feed reflects it, <a href="/docs/measures#add-edit">edit the measure</a> yourself.</p>`,
      },
      {
        id: 'email',
        title: 'Email notifications',
        body: html`<p>After each feed check, Passline emails everyone in the workspace who has notifications on, if something is new for that workspace:</p>
<ul>
  <li>updates waiting for review, each with its catalog impact;</li>
  <li>updates applied automatically, if <a href="#auto">automatic updates</a> are on;</li>
  <li>new tariff notices that mention your SKUs.</li>
</ul>
<p>You get at most one email per check, and never the same one twice. If nothing has changed since the last email, none is sent. Notifications are on by default for every user. Turn them off in ${path('Settings', 'Email notifications')}, or choose ${ui('unsubscribe')} at the bottom of any email. ${ui('Send Test Email')} in the same panel checks that email reaches you, and the panel lists your recent emails with their delivery status.</p>`,
      },
      {
        id: 'checks',
        title: 'Checks and failures',
        body: html`<p>The ${ui('Check history')} panel lists recent checks with their result. Choose ${ui('Check Now')} to run one straight away; checks are limited to one a minute.</p>
<ul>
  <li><strong>OK.</strong> The feed was read; the counts show how many measures were new, changed or withdrawn in it.</li>
  <li><strong>Partial.</strong> The feed was read but Federal Register notices couldn’t be fetched. Your measures are unaffected.</li>
  <li><strong>Failed.</strong> The feed couldn’t be read or didn’t pass validation. Passline rejects the whole feed and keeps its last good copy, so a bad or empty feed can never remove your measures.</li>
</ul>`,
      },
    ],
  },
  {
    slug: 'calculations',
    group: 'Price and publish',
    title: 'How surcharges are calculated',
    summary: 'The exact steps from unit value to surcharge, including rounding, with worked examples.',
    sections: [
      {
        id: 'formula',
        title: 'The calculation',
        body: html`<p>For each SKU on a given date, Passline:</p>
<ol>
  <li>finds the measures that <a href="/docs/measures#matching">match</a> the SKU and survive the <a href="/docs/measures#stacking">stacking rules</a>;</li>
  <li>works out the duty for each measure as <em>unit value × rate</em>, rounded to the nearest cent (half a cent rounds up);</li>
  <li>adds those duties to get the <strong>additional duty per unit</strong>;</li>
  <li>multiplies the additional duty by the <strong>pass-through</strong> percentage;</li>
  <li>rounds the result <strong>up</strong> to your rounding increment (nearest cent, 5¢, 10¢, 25¢ or whole dollar). Rounding is always up, so you never recover less than your pass-through.</li>
</ol>
<p>A SKU with no additional duty always has a surcharge of $0.00.</p>
<p>Money is stored in whole cents and rates in hundredths of a percent, so results never pick up floating-point errors.</p>`,
      },
      {
        id: 'example-stack',
        title: 'Worked example: a stacked duty',
        body: html`<p>A grade 8 hex bolt, HTS <span class="mono">7318.15.2065</span>, made in China, unit value $6.40, priced on December 15, 2026 with the starter library:</p>
<div class="table-scroll"><table class="doc-table">
  <thead><tr><th scope="col">Measure</th><th scope="col">Outcome</th><th scope="col" class="num">Duty</th></tr></thead>
  <tbody>
    <tr><td>Section 232 steel derivatives, 50%</td><td>Applies (heading 7318, all origins)</td><td class="num">$3.20</td></tr>
    <tr><td>Section 301 China, Lists 1–3, 25%</td><td>Applies (heading 7318, China)</td><td class="num">$1.60</td></tr>
    <tr><td>Section 301 forced-labor framework, 10%</td><td>Removed: not stacked with Section 232</td><td class="num">—</td></tr>
    <tr><td>IEEPA China tariff, 10%</td><td>Ended February 20, 2026</td><td class="num">—</td></tr>
  </tbody>
  <tfoot><tr><th scope="row" colspan="2">Additional duty per unit</th><td class="num">$4.80</td></tr></tfoot>
</table></div>
<ul>
  <li>At 100% pass-through and nearest-cent rounding, the surcharge is <strong>$4.80</strong>.</li>
  <li>At 80% pass-through and 25¢ rounding: $4.80 × 80% = $3.84, rounded up to <strong>$4.00</strong>.</li>
</ul>`,
      },
      {
        id: 'policy',
        title: 'Which pass-through and rounding apply',
        body: html`<ul>
  <li><strong>Schedules</strong> use the pass-through you enter when drafting, and your workspace rounding.</li>
  <li><strong>Justified surcharges</strong> on the Catalog and Overview use the workspace default pass-through and rounding from ${ui('Settings')}.</li>
</ul>
${warn(html`<p>Keep the default pass-through equal to the pass-through you publish. If you publish at 80% while the default is 100%, every dutiable SKU shows as under-recovering, because it is being compared with a 100% target.</p>`)}`,
      },
      {
        id: 'what-is-not-included',
        title: 'What the calculation leaves out',
        body: html`<ul>
  <li>Normal (MFN) duty, which is already in your landed cost.</li>
  <li>Specific duties charged per kilogram or per item rather than as a percentage. Convert them to an equivalent percentage of unit value if you need to include them.</li>
  <li>Merchandise processing and harbor maintenance fees.</li>
  <li>Exclusions granted for a specific product. Remove the SKU's HTS code from the measure's scope by listing narrower prefixes, or add a SKU-specific measure.</li>
</ul>`,
      },
    ],
  },
  {
    slug: 'schedules',
    group: 'Price and publish',
    title: 'Draft and publish schedules',
    summary: 'Draft a schedule, review the changes, publish it, and export it for your ERP.',
    sections: [
      {
        id: 'lifecycle',
        title: 'Draft, published and superseded',
        body: html`<p>Every schedule has a version number and one of three statuses:</p>
<dl class="doc-dl">
  <dt>${html`<span class="chip chip-under">Draft</span>`}</dt><dd>A calculated schedule you can review and discard. A workspace has at most one draft; calculating a new one replaces it.</dd>
  <dt>${html`<span class="chip chip-ok">Published</span>`}</dt><dd>The live schedule. Its surcharges are what drift is measured against, and its customer link is active. There is only one at a time.</dd>
  <dt>${html`<span class="chip chip-neutral">Superseded</span>`}</dt><dd>A schedule that was live before the current one. It is kept forever, and its customer link still opens, with a banner saying a newer version exists.</dd>
</dl>`,
      },
      {
        id: 'draft',
        title: 'Draft a schedule',
        body: html`<ol class="doc-steps">
  <li><p>Go to ${ui('Schedules')}. Under ${ui('Draft a new schedule')}, enter:</p>
    <ul>
      <li><strong>Effective date</strong>: the measures in force on this date are used. It can be in the past or future, for example the day a new tariff takes effect.</li>
      <li><strong>Pass-through (%)</strong>: from 0 to 150. It starts at your workspace default.</li>
      <li><strong>Note</strong> (optional, up to 600 characters): shown at the top of the customer notice, for example "Section 122 surcharge removed from July 25."</li>
    </ul></li>
  <li><p>Choose ${ui('Calculate Draft')}. Passline calculates every SKU in the catalog and opens the draft.</p></li>
</ol>`,
      },
      {
        id: 'review',
        title: 'Review the changes',
        body: html`<p>The draft compares itself with the live schedule. The summary line counts SKUs whose surcharge goes ${html`<span class="chip chip-over">up</span>`}, goes ${html`<span class="chip chip-ok">down</span>`}, is ${html`<span class="chip chip-under">new</span>`} (not on the live schedule) or is unchanged. The table shows the current and new surcharge for every SKU.</p>
<p>Before publishing, check:</p>
<ul class="checklist">
  <li>The counts match what you expected from the tariff change.</li>
  <li>The largest increases are explained by a measure you know about. Open the SKU to see its duty stack.</li>
  <li>The note tells customers why prices moved.</li>
</ul>
<p>If something is wrong, fix the SKU or measure, then calculate the draft again. Or choose ${ui('Discard Draft')}.</p>`,
      },
      {
        id: 'publish',
        title: 'Publish',
        body: html`<p>Choose ${ui('Publish Version N')} and confirm. In one step, Passline:</p>
<ul>
  <li>marks the previous live schedule as superseded;</li>
  <li>makes this version live and creates its private customer link;</li>
  <li>records the publication in the activity log.</li>
</ul>
<p>A published schedule can't be edited or deleted. To change a surcharge, publish a new version. This is deliberate: customers and auditors can rely on any version they were sent.</p>`,
      },
      {
        id: 'erp',
        title: 'Load surcharges into your ERP',
        body: html`<p>On a published schedule, ${ui('Export CSV for ERP')} downloads one row per SKU with these columns:</p>
<pre class="code"><code>sku,description,hts,origin,duty_per_unit,surcharge_per_unit,effective_date,schedule_version</code></pre>
<p>Map <span class="mono">sku</span> and <span class="mono">surcharge_per_unit</span> to your ERP's price-list or surcharge-line import. Amounts are in US dollars with two decimals. Most distributors bill the surcharge as a separate invoice line, so customers can see it and you can remove it cleanly later.</p>`,
      },
    ],
  },
  {
    slug: 'customer-notices',
    group: 'Price and publish',
    title: 'Share notices with customers',
    summary: 'What customers see on the notice, how links work, and how to announce a new version.',
    sections: [
      {
        id: 'what-customers-see',
        title: 'What customers see',
        body: html`<p>The customer notice is a read-only page that needs no account. It shows:</p>
<ul>
  <li>your company name, the schedule version, effective date and publication date;</li>
  <li>your note, if you wrote one;</li>
  <li>from version 2 on, a <strong>What changed since version N</strong> box that counts items that went up, went down, newly carry a surcharge or are no longer listed, and names measures newly applied or no longer applied;</li>
  <li>every SKU with a surcharge: SKU, description, HTS code, origin, surcharge per unit, and each measure it is based on with its rate, start date and a link to the official source.</li>
</ul>
<p>Customers can download the notice as CSV or print it or save it as PDF.</p>
${note(html`<p>The notice never shows your unit customs value, sell price, volume, margin or the duty you paid. SKUs with no surcharge are left off.</p>`)}`,
      },
      {
        id: 'links',
        title: 'How links work',
        body: html`<ul>
  <li>Each published version gets its own long, random link. Copy it from ${ui('Share with customers')} on the schedule page with ${ui('Copy Link')}.</li>
  <li>Anyone with the link can open it, so share it the way you share a price list. Notice pages ask search engines not to index them.</li>
  <li>Old links keep working after you publish a new version. They show a banner telling the reader that the schedule has been superseded and to ask you for the current link.</li>
  <li>If a link is mistyped or invalid, the reader sees "Schedule not found".</li>
</ul>`,
      },
      {
        id: 'announcing',
        title: 'Announcing a new version',
        body: html`<p>A short email with the link works best. For example:</p>
<blockquote class="example"><p>Subject: Tariff surcharge update, effective July 25, 2026</p>
<p>The Section 122 surcharge expired on July 24, so we have removed it from your pricing. Some items now carry the new Section 301 duty. Our updated surcharge schedule (version 3) lists every affected item, its surcharge and the legal basis: [link]</p>
<p>Surcharges appear as a separate line on your invoices. Questions? Reply to this email.</p></blockquote>`,
      },
    ],
  },

  // ── Monitor ───────────────────────────────────────────────────────
  {
    slug: 'drift',
    group: 'Monitor and unwind',
    title: 'Monitor drift',
    summary: 'What over-collecting and under-recovering mean, how the threshold works, and what to do about drift.',
    sections: [
      {
        id: 'why',
        title: 'Why drift matters',
        body: html`<p>Tariffs change more often than price lists. When a measure ends, a surcharge that still includes it over-charges customers, which damages trust and can create refund claims. When a measure starts or rises, an old surcharge under-recovers and the difference comes out of your margin.</p>
<p>Passline checks every SKU against today's measures each time you open a page, so drift shows up the day a measure starts or ends.</p>`,
      },
      {
        id: 'statuses',
        title: 'Drift statuses',
        body: html`<dl class="doc-dl">
  <dt>${html`<span class="chip chip-ok">In line</span>`}</dt><dd>The live surcharge matches the justified surcharge, or the difference is below your drift threshold.</dd>
  <dt>${html`<span class="chip chip-over">Over-collecting</span>`}</dt><dd>The live surcharge is higher than today's measures justify, by at least the threshold.</dd>
  <dt>${html`<span class="chip chip-under">Under-recovering</span>`}</dt><dd>The live surcharge is lower than justified, by at least the threshold. A SKU missing from the live schedule counts as a $0.00 surcharge.</dd>
  <dt>${html`<span class="chip chip-under">Not on schedule</span>`}</dt><dd>Nothing has been published yet, and this SKU carries additional duty.</dd>
</dl>`,
      },
      {
        id: 'threshold',
        title: 'The drift threshold',
        body: html`<p>Small differences, such as a few cents from rounding, aren't worth a new price list. The <strong>drift threshold</strong> in ${ui('Settings')} sets how big a difference must be, as a share of the SKU's sell price, before it counts. The default is 0.5%.</p>
<p>A difference counts when <em>|live − justified| ÷ unit price ≥ threshold</em>. For a SKU priced at $25.00, the default threshold is $0.125, so a 10¢ difference is in line and a 13¢ difference is drift.</p>
<p>Set the threshold to 0% to flag every difference of a cent or more.</p>`,
      },
      {
        id: 'example',
        title: 'Worked example: a tariff expires',
        body: html`<p>A wooden office chair made in Mexico, HTS <span class="mono">9403.60</span>, unit value $10.00, price $25.00, 2,000 sold a year. In June 2026 you published a schedule that included the Section 122 surcharge (10%), so the live surcharge is $1.00.</p>
<p>Section 122 expired on July 24, 2026. From July 25, no measure in the starter library applies to a Mexican chair, so the justified surcharge is $0.00.</p>
<ul>
  <li>Difference per unit: $1.00, which is 4% of the price and above the 0.5% threshold.</li>
  <li>Status: ${html`<span class="chip chip-over">Over-collecting</span>`}</li>
  <li>Δ year: $1.00 × 2,000 = <strong>$2,000</strong> a year over-collected.</li>
</ul>
<p>Publishing a new version with an effective date of July 25 brings the SKU back in line.</p>`,
      },
      {
        id: 'overview',
        title: 'Reading the Overview',
        body: html`<p>The four figures at the top of the Overview are annual amounts at your current volumes:</p>
<dl class="doc-dl">
  <dt>Annual tariff exposure</dt><dd>Additional duty across all SKUs at today's rates.</dd>
  <dt>Recovered by live schedule</dt><dd>What the live schedule's surcharges bring in a year, and the percentage of exposure that is.</dd>
  <dt>Over-collecting</dt><dd>The yearly total and number of SKUs charging more than justified.</dd>
  <dt>Under-recovering</dt><dd>The yearly total and number of SKUs charging less than justified. Before anything is published this reads ${ui('Not yet recovered')}.</dd>
</dl>
<p>${ui('Drift on the live schedule')} lists the 10 SKUs with the largest yearly effect, with the live and justified surcharge, the difference per unit (Δ unit) and per year (Δ year). ${ui('Coming up in 60 days')} lists measures that start or end soon, so you can prepare the next version before the date.</p>`,
      },
      {
        id: 'respond',
        title: 'What to do about drift',
        body: html`<ol class="doc-steps">
  <li><p>Filter the catalog by ${ui('Any drift')} and open the largest items to confirm the cause in their duty stack.</p></li>
  <li><p>If a measure is wrong, fix it. The drift clears if the live schedule was right.</p></li>
  <li><p>If the tariffs really changed, <a href="/docs/schedules#draft">draft a schedule</a> effective from the change date, review it and publish.</p></li>
  <li><p>For over-collection that has already been billed, decide with your finance team whether to issue credits. The <a href="/docs/refunds">refund worksheet</a> helps when the cause is a refunded tariff.</p></li>
</ol>`,
      },
    ],
  },
  {
    slug: 'refunds',
    group: 'Monitor and unwind',
    title: 'Refund pass-back worksheet',
    summary: 'Estimate what your surcharges collected under a tariff that has since been refunded.',
    sections: [
      {
        id: 'when',
        title: 'When to use it',
        body: html`<p>When a tariff is invalidated, importers can recover the duty they paid. On February 20, 2026, for example, the Supreme Court struck down the IEEPA tariffs, and CBP is refunding them. If you passed those duties on through a surcharge, customers may expect a share of the refund.</p>
<p>The worksheet on the ${ui('Refunds')} page estimates how much your published schedules collected under each measure marked <a href="/docs/measures#fields">refundable</a>. It gives you a number to plan credits around.</p>`,
      },
      {
        id: 'method',
        title: 'How the estimate works',
        body: html`<ol>
  <li><strong>Live windows.</strong> Each published version was live from its effective date until the day before the next version's effective date. The current version is live until today.</li>
  <li><strong>Overlap.</strong> Each window is cut to the days the refundable measure was in force.</li>
  <li><strong>Attribution.</strong> On each line, the measure's share of the surcharge is <em>surcharge × measure duty ÷ total duty</em>. If a $4.00 surcharge came from $1.00 of IEEPA duty and $3.00 of other duty, $1.00 is attributed to IEEPA.</li>
  <li><strong>Volume.</strong> Units sold are estimated as <em>annual units × overlap days ÷ 365</em>.</li>
</ol>
<p>The worksheet shows the total, a row per schedule version with its overlap and days, and a row per SKU. ${ui('Export Worksheet CSV')} downloads the per-SKU detail with the columns <span class="mono">measure, sku, description, estimated_units, surcharge_collected</span>.</p>
<p>${ui('Duty paid on current volumes')} separately estimates the duty you paid while the measure was in force, so you can compare what you collected with what you'll get back.</p>`,
      },
      {
        id: 'limits',
        title: 'Limits of the estimate',
        body: html`<ul>
  <li>It uses today's annual units, spread evenly over the year. Seasonal sales or volume changes will make it less accurate.</li>
  <li>It only counts surcharges published through Passline. Surcharges billed before you started using Passline aren't included.</li>
  <li>The duty paid figure is an estimate. Confirm the actual refund amounts with your broker and your ACE entry data before you commit to credits.</li>
</ul>`,
      },
    ],
  },

  // ── Admin and help ────────────────────────────────────────────────
  {
    slug: 'settings',
    group: 'Account and help',
    title: 'Settings and activity log',
    summary: 'Default pass-through, rounding, drift threshold, team members and the audit trail.',
    sections: [
      {
        id: 'policy',
        title: 'Surcharge policy',
        body: html`<div class="table-scroll"><table class="doc-table">
  <thead><tr><th scope="col">Setting</th><th scope="col">Default</th><th scope="col">Range</th><th scope="col">Used for</th></tr></thead>
  <tbody>
    <tr><td>Company name</td><td>From sign-up</td><td>2 to 120 characters</td><td>App header and every customer notice</td></tr>
    <tr><td>Default pass-through</td><td>100%</td><td>0% to 150%</td><td>Justified surcharges and the starting value for new drafts</td></tr>
    <tr><td>Round surcharges up to</td><td>Nearest cent</td><td>1¢, 5¢, 10¢, 25¢ or $1</td><td>Every surcharge calculation</td></tr>
    <tr><td>Drift threshold</td><td>0.5% of price</td><td>0% to 50%</td><td>Deciding whether a difference counts as <a href="/docs/drift#threshold">drift</a></td></tr>
    <tr><td>Rate feed updates</td><td>Review each update</td><td>Review, or apply automatically</td><td>Whether <a href="/docs/rate-feed#auto">feed changes</a> wait for a person</td></tr>
  </tbody>
</table></div>
<p>Changes apply immediately to the catalog and Overview. They never change a published schedule. A new company name appears on all notices, including earlier versions.</p>`,
      },
      {
        id: 'notifications',
        title: 'Email notifications',
        body: html`<p>Each person chooses for themselves whether to get <a href="/docs/rate-feed#email">rate feed emails</a>. The ${ui('Email notifications')} panel in ${ui('Settings')} has the on/off switch, a ${ui('Send Test Email')} button, and your recent emails with their status: ${ui('Queued')}, ${ui('Sent')}, ${ui('Failed')} or ${ui('Skipped')}. An email is skipped when you unsubscribe before it goes out. Passline retries a failed email several times over a few hours before marking it ${ui('Failed')}.</p>`,
      },
      {
        id: 'team',
        title: 'Team',
        body: html`<p>The ${ui('Team')} panel lists everyone in the workspace and their role. The person who created the workspace is its owner. Inviting teammates is available on paid plans: 2 seats on Starter, 10 on Growth and unlimited on Pro.</p>`,
      },
      {
        id: 'activity',
        title: 'Activity log',
        body: html`<p>Every change is recorded with who made it and when: imports, SKUs added, edited or deleted, measures created or changed (with old and new rates and dates), drafts, publications, discarded drafts settings changes, and rate feed updates accepted, ignored or applied automatically (shown as made by System). The 30 most recent entries appear in ${ui('Settings')}, and the latest 6 on the Overview.</p>
<p>Use the log to answer "who changed this rate, and when?" during an audit or a customer query.</p>`,
      },
      {
        id: 'security',
        title: 'Sign-in and security',
        body: html`<ul>
  <li>Passwords must have at least 10 characters and are stored as salted scrypt hashes, never in plain text.</li>
  <li>After too many failed sign-in attempts, sign-in is paused for 15 minutes.</li>
  <li>Choose ${ui('Sign Out')} in the top bar to end your session on a shared computer.</li>
  <li>Workspaces are isolated: no one outside your workspace can see your catalog, costs or measures. Customers see only the published notices you share.</li>
</ul>`,
      },
    ],
  },
  {
    slug: 'troubleshooting',
    group: 'Account and help',
    title: 'Troubleshooting and FAQ',
    summary: 'Answers to common questions and fixes for the messages you might see.',
    sections: [
      {
        id: 'messages',
        title: 'Messages and what they mean',
        body: html`<div class="table-scroll"><table class="doc-table">
  <thead><tr><th scope="col">Message</th><th scope="col">What to do</th></tr></thead>
  <tbody>
    <tr><td>Your form expired. Reload the page and try again.</td><td>The page was open too long, or you signed in elsewhere. Reload and resubmit.</td></tr>
    <tr><td>Add SKUs to your catalog before drafting a schedule.</td><td>Import or add at least one SKU first.</td></tr>
    <tr><td>A SKU with this code already exists.</td><td>Open the existing SKU to edit it, or use a different code.</td></tr>
    <tr><td>A measure with this code already exists.</td><td>Measure codes must be unique, ignoring case. Choose another code.</td></tr>
    <tr><td>The end date must be on or after the start date.</td><td>Check the measure's date window.</td></tr>
    <tr><td>Too many sign-in attempts. Wait 15 minutes and try again.</td><td>Wait, then sign in with the correct password.</td></tr>
    <tr><td>Schedule not found</td><td>The customer link is mistyped or incomplete. Copy it again from the schedule page.</td></tr>
  </tbody>
</table></div>
<p>For CSV import errors, see <a href="/docs/importing#errors">Import error messages</a>.</p>`,
      },
      {
        id: 'faq',
        title: 'Frequently asked questions',
        body: html`<details><summary>A SKU shows $0.00 duty, but I know it's tariffed.</summary>
<p>Open the SKU and look at its duty stack. Then check its HTS code and origin, and the measure's HTS prefixes, origins and dates. A missing prefix is the most common cause.</p></details>
<details><summary>Every SKU says "Under-recovering" right after I published.</summary>
<p>Your schedule's pass-through is probably lower than the workspace default. Set ${ui('Default pass-through')} in Settings to the percentage you publish. See <a href="/docs/calculations#policy">Which pass-through and rounding apply</a>.</p></details>
<details><summary>Can I change a published schedule?</summary>
<p>No. Published schedules are permanent records. Publish a new version instead. The old link will show that it has been superseded.</p></details>
<details><summary>Can I backdate a schedule?</summary>
<p>Yes. Pick any effective date when drafting. The measures in force on that date are used. This is useful for documenting what applied in a past period.</p></details>
<details><summary>Do deleted SKUs disappear from old notices?</summary>
<p>No. Published schedules keep their own copy of every line.</p></details>
<details><summary>Do I need an ERP integration?</summary>
<p>No. Import a CSV from your ERP and load the schedule CSV back into it. Direct QuickBooks Online, NetSuite and Business Central connectors are planned.</p></details>
<details><summary>Can my customers see my costs?</summary>
<p>No. Notices show only the surcharge per unit and its legal basis. See <a href="/docs/customer-notices#what-customers-see">What customers see</a>.</p></details>
<details><summary>Is Passline legal or customs advice?</summary>
<p>No. It documents and calculates your pricing decisions from the measures you track. Your licensed customs broker remains responsible for classification and duty liability.</p></details>`,
      },
    ],
  },
  ...API_DOCS,
];

export const docBySlug = new Map(DOCS.map((d) => [d.slug, d]));

/** Plain text of an article section, for search. */
export const sectionText = (s: DocSection) =>
  s.body.value
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
