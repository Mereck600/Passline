import { test, expect, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { MEASURE_LIBRARY } from '../src/db/seed.js';

const SHOTS = '../docs/screenshots';
mkdirSync(SHOTS, { recursive: true });

const uniq = () => `e2e-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;

async function signUp(page: Page, org = 'Harbor & Pine Industrial Supply') {
  await page.goto('/signup');
  await page.getByLabel('Company name').fill(org);
  await page.getByLabel('Your name').fill('Jordan Reyes');
  await page.getByLabel('Work email').fill(uniq());
  await page.getByLabel('Password').fill('a-very-long-password');
  await page.getByRole('button', { name: 'Create Workspace' }).click();
  await expect(page).toHaveURL(/\/app/);
}

/** Every visible form control has an accessible name; every button too; one h1; no images without alt. */
async function auditA11y(page: Page) {
  const problems = await page.evaluate(() => {
    const out: string[] = [];
    const visible = (el: Element) => {
      const r = (el as HTMLElement).getBoundingClientRect();
      const s = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
    };
    document.querySelectorAll('input:not([type=hidden]), select, textarea').forEach((el) => {
      const id = el.id;
      const labelled = (id && document.querySelector(`label[for="${id}"]`)) || el.closest('label') || el.getAttribute('aria-label') || el.getAttribute('aria-labelledby');
      if (!labelled) out.push(`unlabelled control ${el.outerHTML.slice(0, 80)}`);
    });
    document.querySelectorAll('button, a[href]').forEach((el) => {
      if (!visible(el)) return;
      const name = (el.textContent ?? '').trim() || el.getAttribute('aria-label') || el.querySelector('svg title, img[alt]');
      if (!name) out.push(`nameless ${el.tagName} ${el.outerHTML.slice(0, 80)}`);
    });
    document.querySelectorAll('img:not([alt])').forEach((el) => out.push(`img without alt ${el.outerHTML.slice(0, 60)}`));
    const h1s = document.querySelectorAll('h1').length;
    if (h1s !== 1) out.push(`expected 1 h1, found ${h1s}`);
    if (!document.documentElement.lang) out.push('missing html lang');
    if (document.documentElement.scrollWidth > window.innerWidth + 1) out.push(`horizontal overflow ${document.documentElement.scrollWidth} > ${window.innerWidth}`);
    return out;
  });
  expect(problems, problems.join('\n')).toEqual([]);
}

test('landing page is accessible and links to signup', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Tariff surcharges your customers can check');
  await auditA11y(page);
  await page.screenshot({ path: `${SHOTS}/01-landing.png`, fullPage: true });
  await page.getByRole('link', { name: 'Start 30-Day Free Trial' }).first().click();
  await expect(page).toHaveURL(/\/signup/);
  await auditA11y(page);
});

test('skip link and keyboard focus are visible', async ({ page }) => {
  await page.goto('/');
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Skip to content' });
  await expect(skip).toBeFocused();
  const box = await skip.boundingBox();
  expect(box && box.y >= 0).toBeTruthy();
  await page.keyboard.press('Tab');
  const outline = await page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle);
  expect(outline).not.toBe('none');
});

test('signup validation shows inline errors', async ({ page }) => {
  await page.goto('/signup');
  await page.getByLabel('Work email').fill('not-an-email');
  await page.getByRole('button', { name: 'Create Workspace' }).click();
  await expect(page.getByText('Enter a valid email')).toBeVisible();
  await expect(page.getByLabel('Work email')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByLabel('Work email')).toHaveValue('not-an-email');
});

test('full flow: sample catalog → schedule → publish → customer notice → drift', async ({ page, context }) => {
  await signUp(page);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Set up');
  await auditA11y(page);
  await page.screenshot({ path: `${SHOTS}/02-onboarding.png`, fullPage: true });

  await page.getByRole('button', { name: 'Load Sample Catalog' }).click();
  await expect(page.locator('.flash', { hasText: 'Sample catalog loaded' })).toBeVisible();
  await expect(page.getByText('Annual tariff exposure')).toBeVisible();
  await auditA11y(page);

  // Publish a schedule dated while the Section 122 surcharge was still in force.
  await page.goto('/app/schedules');
  await page.getByLabel('Effective date').fill('2026-06-01');
  await page.getByLabel('Note to customers').fill('Reflects measures in force on June 1, 2026.');
  await page.getByRole('button', { name: 'Calculate Draft' }).click();
  await expect(page.locator('.flash', { hasText: 'Draft calculated' })).toBeVisible();
  await expect(page.getByText('Compared with nothing published')).toBeVisible();
  await auditA11y(page);
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: /Publish Version 1/ }).click();
  await expect(page.locator('.flash', { hasText: 'Schedule published' })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/05-schedule-published.png`, fullPage: false });

  const link = await page.getByLabel('Customer notice link').inputValue();
  expect(link).toMatch(/\/n\/[A-Za-z0-9_-]{20,}/);

  // Customer view in a fresh, signed-out context.
  const anon = await context.browser()!.newContext();
  const customer = await anon.newPage();
  await customer.goto(link);
  await expect(customer.getByRole('heading', { level: 1 })).toHaveText('Harbor & Pine Industrial Supply');
  await expect(customer.getByText('Reflects measures in force on June 1, 2026.')).toBeVisible();
  await expect(customer.getByRole('link', { name: 'Section 232' }).first()).toBeVisible();
  await auditA11y(customer);
  await customer.screenshot({ path: `${SHOTS}/06-customer-notice.png`, fullPage: false });
  await anon.close();

  // Section 122 has since expired, so the overview shows over-collection.
  await page.goto('/app');
  await expect(page.getByRole('heading', { name: 'Drift on the live schedule' })).toBeVisible();
  await expect(page.locator('.stat-over')).toBeVisible();
  await auditA11y(page);
  await page.screenshot({ path: `${SHOTS}/03-overview.png`, fullPage: true });

  await page.getByRole('link', { name: 'See all drifting SKUs' }).click();
  await expect(page).toHaveURL(/status=drift/);
  await expect(page.locator('.chip-over', { hasText: 'Over-collecting' }).first()).toBeVisible();
  await auditA11y(page);
  await page.screenshot({ path: `${SHOTS}/04-catalog-drift.png`, fullPage: false });

  // Product detail shows the duty stack with sources.
  await page.goto('/app/catalog?q=FB-HX-0516');
  await page.getByRole('link', { name: 'FB-HX-0516' }).click();
  await expect(page.getByRole('heading', { name: /Duty stack/ })).toBeVisible();
  await expect(page.getByText('Not stacked:')).toBeVisible();
  await auditA11y(page);
  await page.screenshot({ path: `${SHOTS}/07-sku-detail.png`, fullPage: true });

  // Correct the schedule: draft for today and publish; drift clears.
  await page.goto('/app/schedules');
  await page.getByRole('button', { name: 'Calculate Draft' }).click();
  await expect(page.getByText('Compared with version 1')).toBeVisible();
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: /Publish Version 2/ }).click();
  await page.goto('/app');
  await expect(page.getByText(/Every surcharge on version 2 matches/)).toBeVisible();

  // The v2 notice explains what changed for customers.
  await page.goto('/app/schedules');
  await page.getByRole('link', { name: 'Version 2' }).click();
  const link2 = await page.getByLabel('Customer notice link').inputValue();
  await page.goto(link2);
  await expect(page.getByRole('heading', { name: 'What changed since version 1' })).toBeVisible();
  await expect(page.getByText('No longer applied:')).toBeVisible();
  await auditA11y(page);
  await page.screenshot({ path: `${SHOTS}/11-notice-changes.png`, fullPage: false });

  await page.goto('/app/refunds');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Refund pass-back worksheet');
  await auditA11y(page);
  await page.screenshot({ path: `${SHOTS}/12-refunds.png`, fullPage: true });

  for (const url of ['/app/measures', '/app/settings', '/app/catalog/import', '/app/catalog/new', '/app/measures/new']) {
    await page.goto(url);
    await auditA11y(page);
  }
  await page.goto('/app/measures');
  await page.screenshot({ path: `${SHOTS}/08-measures.png`, fullPage: true });
});

test('CSV import via file picker', async ({ page }) => {
  await signUp(page, 'Import Co');
  await page.goto('/app/catalog/import');
  await page.getByLabel('CSV file').setInputFiles({
    name: 'catalog.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('sku,description,hts,origin,unit value,unit price,annual units\nAA-1,Widget,8536.20.0040,CN,5,12,100\nAA-2,Gadget,7616.99.5190,MX,20,45,40\n'),
  });
  await expect(page.getByLabel('CSV contents')).toHaveValue(/AA-2/);
  await page.getByRole('button', { name: 'Review Import' }).click();
  await expect(page.getByRole('heading', { name: 'Review your import' })).toBeVisible();
  await auditA11y(page);
  await expect(page.locator('.stat', { hasText: 'New SKUs' })).toContainText('2');
  await page.screenshot({ path: `${SHOTS}/19-import-review.png`, fullPage: true });
  await page.getByRole('button', { name: 'Confirm Import' }).click();
  await expect(page.locator('.flash', { hasText: 'Import complete: 2 added, 0 updated.' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'AA-1' })).toBeVisible();
});

test.describe('mobile', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  test('landing, overview and notice fit a phone screen', async ({ page }) => {
    await page.goto('/');
    await auditA11y(page);
    await page.screenshot({ path: `${SHOTS}/09-mobile-landing.png`, fullPage: false });
    await signUp(page, 'Mobile Co');
    await page.getByRole('button', { name: 'Load Sample Catalog' }).click();
    await expect(page.getByText('Annual tariff exposure')).toBeVisible();
    await auditA11y(page);
    await page.screenshot({ path: `${SHOTS}/10-mobile-overview.png`, fullPage: false });
  });
});

test('documentation is public, navigable, searchable and accessible', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('navigation', { name: 'Site' }).getByRole('link', { name: 'Docs' }).click();
  await expect(page).toHaveURL(/\/docs$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Passline documentation');
  await auditA11y(page);
  await page.screenshot({ path: `${SHOTS}/13-docs-home.png`, fullPage: true });

  await page.getByRole('link', { name: /How surcharges are calculated/ }).first().click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('How surcharges are calculated');
  await auditA11y(page);
  await page.screenshot({ path: `${SHOTS}/14-docs-article.png`, fullPage: false });
  await page.getByRole('navigation', { name: 'Previous and next pages' }).getByRole('link', { name: /Next/ }).click();
  await expect(page).toHaveURL(/\/docs\/schedules$/);

  const sidebar = page.getByRole('navigation', { name: 'Documentation', exact: true });
  await sidebar.getByLabel('Search the documentation').fill('drift threshold');
  await sidebar.getByRole('button', { name: 'Search' }).click();
  await expect(page).toHaveURL(/\/docs\/search\?q=drift\+threshold/);
  await auditA11y(page);
  await page.getByRole('link', { name: /The drift threshold/ }).click();
  await expect(page).toHaveURL(/\/docs\/drift#threshold$/);
  await expect(page.locator('#threshold')).toBeInViewport();
});

test.describe('documentation on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test('collapses the navigation and has no horizontal overflow', async ({ page }) => {
    for (const slug of ['', '/importing', '/measures', '/settings']) {
      await page.goto(`/docs${slug}`);
      await auditA11y(page);
    }
    await page.goto('/docs/importing');
    await expect(page.getByRole('navigation', { name: 'Documentation', exact: true })).toBeHidden();
    await page.getByText('Browse the documentation').click();
    await expect(page.getByRole('navigation', { name: 'Documentation, compact' }).getByRole('link', { name: 'Monitor drift' })).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/15-docs-mobile.png`, fullPage: false });
  });
});

test('signed-in users reading the docs see a way back to the dashboard, not sign-in links', async ({ page }) => {
  await signUp(page);
  await page.getByRole('link', { name: 'Help' }).click();
  await expect(page).toHaveURL(/\/docs$/);
  const nav = page.getByRole('navigation', { name: 'Site' });
  await expect(nav.getByRole('link', { name: 'Sign In' })).toHaveCount(0);
  await expect(nav.getByRole('link', { name: 'Start Free Trial' })).toHaveCount(0);
  await auditA11y(page);
  await page.screenshot({ path: `${SHOTS}/16-docs-signed-in.png`, fullPage: false });
  await nav.getByRole('link', { name: 'Back to Dashboard' }).click();
  await expect(page).toHaveURL(/\/app$/);
});


test('rate feed: a changed measure is reviewed with its catalog impact, then accepted', async ({ page }) => {
  await signUp(page);
  await page.getByRole('button', { name: 'Load Sample Catalog' }).click();
  writeFileSync(
    'data/e2e/feed.json',
    JSON.stringify({
      format: 'passline-rate-feed',
      version: 1,
      measures: [
        ...MEASURE_LIBRARY.filter((m) => m.code !== 'SCN-EXCAP').map((m) => (m.code === 'S301-CN-L4A' ? { ...m, rate_bp: 1500 } : m)),
        { code: 'S232-COPPER', name: 'Section 232 copper derivatives', authority: 'Section 232', rate_bp: 5000, hts_prefixes: '7411,8544', origins: '*', effective_from: '2026-08-01', source_url: 'https://www.cbp.gov/trade' },
      ],
    }),
  );
  await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Rate Feed' }).click();
  await page.getByRole('button', { name: 'Check Now' }).click();
  await expect(page.getByRole('status')).toContainText('3 measures changed in the feed');
  await expect(page.getByRole('heading', { name: /S301-CN-L4A/ })).toBeVisible();
  await expect(page.getByText('+$1,620')).toBeVisible();
  await auditA11y(page);
  await page.screenshot({ path: `${SHOTS}/17-rate-feed.png`, fullPage: true });

  await page.goto('/app');
  await expect(page.getByText('3 rate feed updates are waiting.')).toBeVisible();
  await page.getByRole('link', { name: 'Review Updates' }).click();

  const card = page.getByRole('article', { name: /S301-CN-L4A/ });
  await card.getByRole('button', { name: 'Accept Change' }).click();
  await expect(page.getByRole('status').first()).toContainText('1 update applied');
  await expect(page.getByRole('article', { name: /S301-CN-L4A/ })).toHaveCount(0);
  await page.getByRole('article', { name: /SCN-EXCAP/ }).getByRole('button', { name: 'Ignore' }).click();
  await expect(page.getByRole('article')).toHaveCount(1);
  await page.goto('/app/settings');
  const panel = page.getByRole('region', { name: 'Email notifications' });
  await expect(panel.getByRole('checkbox')).toBeChecked();
  await panel.getByRole('button', { name: 'Send Test Email' }).click();
  await expect(page.getByRole('region', { name: 'Email notifications' }).getByText('Passline test email')).toBeVisible();
  await auditA11y(page);
  await expect(page.getByRole('region', { name: 'Email notifications' })).toContainText('Logged, not delivered');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: `${SHOTS}/18-email-settings.png`, fullPage: true });
});

test.describe('rate feed on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test('fits without horizontal overflow', async ({ page }) => {
    await signUp(page);
    await page.goto('/app/feed');
    await auditA11y(page);
  });
});

test('API: create a key, call the API from the reference console, see the request logged', async ({ page }) => {
  await signUp(page, 'Harbor & Pine API');
  await page.getByRole('button', { name: 'Load Sample Catalog' }).click();
  await page.getByRole('link', { name: 'API', exact: true }).first().click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('API');
  await page.getByLabel('Name').fill('BI export');
  await page.getByRole('button', { name: 'Create Key' }).click();
  const key = await page.getByLabel('New API key').inputValue();
  expect(key).toMatch(/^pl_live_/);
  await auditA11y(page);
  await page.screenshot({ path: `${SHOTS}/20-api-keys.png`, fullPage: true });

  await page.goto('/docs/api-reference');
  await auditA11y(page);
  await page.getByLabel('API key').fill(key);
  const section = page.locator('section', { has: page.getByRole('heading', { name: 'Get a SKU' }) });
  await section.getByText('Try it').click();
  await section.getByRole('button', { name: 'Send Request' }).click();
  await expect(section.locator('.try-status')).toContainText('200');
  await expect(section.locator('.try-body')).toContainText('"FB-HX-0516"');
  await expect(section.locator('.try-curl')).toContainText('Bearer pl_live_…');
  await expect(section.locator('.try-curl')).not.toContainText(key);
  await section.screenshot({ path: `${SHOTS}/21-api-console.png` });

  await page.goto('/app/developers');
  await expect(page.locator('td', { hasText: 'GET /api/v1/skus/FB-HX-0516' })).toBeVisible();

  await page.goto('/docs/api#errors');
  await expect(page.locator('#error-import-invalid')).toBeVisible();
});
