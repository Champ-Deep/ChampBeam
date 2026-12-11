import { test, expect, type Browser, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';

// The whole journey in a real browser, at phone, tablet and desktop widths, against a running
// app (E2E_BASE_URL, e.g. `wrangler dev` with the built frontend; CI does this with no secrets):
// landing page, create an account in the UI, host an image, a PDF, a video and an HTML page
// with the home composer, open each link as a recipient in a fresh browser (no cookies), and
// read the owner's analytics. Screenshots go to e2e-shots/journey-*.
const BASE = process.env.E2E_BASE_URL;
const WIDTHS = [390, 834, 1440];

const PDF = Buffer.from(
  '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n' +
    '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n' +
    '4 0 obj<</Length 44>>stream\nBT /F1 24 Tf 40 100 Td (Hosted PDF) Tj ET\nendstream endobj\n' +
    '5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n',
);
const HTML = Buffer.from('<!doctype html><html><head><title>Launch site</title></head><body style="font-family:sans-serif;padding:40px"><h1>Hello from a hosted site</h1><p id="js">script did not run</p><script>document.getElementById("js").textContent="script ran in a sandbox"</script></body></html>');
const FILES = [
  { key: 'image', name: 'launch-photo.png', mimeType: 'image/png', buffer: readFileSync(path.resolve('public/icon-512.png')) },
  { key: 'pdf', name: 'pricing-deck.pdf', mimeType: 'application/pdf', buffer: PDF },
  { key: 'video', name: 'product-tour.mp4', mimeType: 'video/mp4', buffer: readFileSync(path.resolve('e2e/fixtures/clip.mp4')) },
  { key: 'html', name: 'launch-site.html', mimeType: 'text/html', buffer: HTML },
];

const shoot = (page: Page, name: string) => page.screenshot({ path: `e2e-shots/journey-${name}.png`, fullPage: true });

async function hostWithComposer(page: Page, f: (typeof FILES)[number]) {
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.locator('input[type=file]').first().setInputFiles({ name: f.name, mimeType: f.mimeType, buffer: f.buffer });
  await page.getByRole('tab', { name: /Host for viewing/ }).click();
  const publish = page.getByRole('button', { name: 'Publish page' });
  await expect(publish).toBeEnabled({ timeout: 15_000 });
  await publish.click();
  const result = page.locator('.cb-result');
  await expect(result).toBeVisible({ timeout: 30_000 });
  return { url: (await result.locator('a').first().getAttribute('href'))!, analytics: (await result.getByRole('link', { name: 'View analytics' }).getAttribute('href'))! };
}

async function openAsRecipient(browser: Browser, width: number, key: string, url: string) {
  // Headless Chromium says "HeadlessChrome", which ChampBeam rightly treats as a bot and does not
  // count. The recipient here stands in for a person, so it uses an ordinary Chrome user agent.
  const ctx = await browser.newContext({
    viewport: { width, height: 900 },
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
    extraHTTPHeaders: { 'Accept-Language': 'en-US,en;q=0.9' },
  });
  const page = await ctx.newPage();
  try {
    const res = await ctx.request.get(url);
    expect(res.status(), `${key} ${url}`).toBe(200);
    const type = res.headers()['content-type'] ?? '';
    expect(await res.text().catch(() => ''), `${key} must not be the ChampBeam app`).not.toContain('<div id="root">');
    if (key === 'pdf') {
      expect(type).toContain('application/pdf');
      expect(res.headers()['content-disposition']).toMatch(/^inline/);
      return;
    }
    if (key === 'video') {
      expect(type).toContain('video/mp4');
      const range = await ctx.request.get(url, { headers: { Range: 'bytes=0-1023' } });
      expect(range.status()).toBe(206);
    }
    await page.goto(url, { waitUntil: 'load' });
    if (key === 'image') expect(await page.locator('img').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(512);
    if (key === 'video') await expect(page.locator('video')).toHaveCount(1);
    if (key === 'html') {
      await expect(page.getByRole('heading', { name: 'Hello from a hosted site' })).toBeVisible();
      await expect(page.locator('#js')).toHaveText('script ran in a sandbox');
      // Sandboxed: an opaque origin, so the page cannot read ChampBeam cookies or storage.
      expect(await page.evaluate(() => { try { return String(window.localStorage.length); } catch { return 'blocked'; } })).toBe('blocked');
    }
    await shoot(page, `recipient-${key}-${width}`);
  } finally {
    await ctx.close();
  }
}

test.describe('journey: landing, sign up, host, open, analytics', () => {
  test.skip(!BASE, 'Set E2E_BASE_URL to a running app to run.');

  // One account for all three widths: sign-up is rate limited per IP, as it should be.
  test('phone, tablet and desktop', async ({ page, browser }) => {
    test.setTimeout(600_000);

    // 1. Landing page, signed out, with its search and social tags.
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/', { waitUntil: 'networkidle' });
      await expect(page.getByRole('heading').first()).toBeVisible();
      await expect(page).toHaveTitle(/ChampBeam/);
      expect(await page.locator('meta[name="description"]').getAttribute('content')).toBeTruthy();
      expect(await page.locator('meta[property="og:image"]').getAttribute('content')).toContain('/og-image.png');
      await shoot(page, `landing-${width}`);
    }

    // 2. Create an account in the UI (on a phone-sized screen).
    await page.setViewportSize({ width: 390, height: 900 });
    await page.goto('/sign-up', { waitUntil: 'networkidle' });
    await page.getByLabel('Name').fill('Journey Check');
    await page.getByLabel('Email').fill(`journey-${Date.now()}@e2e.example.com`);
    await page.getByLabel('Password').fill(`Journey-${Date.now()}!`);
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page).not.toHaveURL(/sign-up/, { timeout: 20_000 });
    await expect(page.getByText('Loading account…')).toHaveCount(0, { timeout: 15_000 });

    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/', { waitUntil: 'networkidle' });
      await shoot(page, `signed-in-home-${width}`);

      // 3. Host each kind of file, 4. open it as a recipient, 5. see the open in analytics.
      for (const f of FILES) {
        const { url, analytics } = await hostWithComposer(page, { ...f, name: f.name.replace('.', `-${width}.`) });
        await shoot(page, `published-${f.key}-${width}`);
        await openAsRecipient(browser, width, f.key, url);
        const id = analytics.split('/')[2];
        const summary = await page.request.get(analytics.startsWith('/pages/') ? `/api/v1/pages/${id}` : `/api/v1/files/${id}/summary`);
        expect(summary.ok()).toBeTruthy();
        expect((await summary.json()).view_count, `${f.key} view count after one recipient open`).toBeGreaterThanOrEqual(1);
        await page.goto(analytics, { waitUntil: 'networkidle' });
        await expect(page).not.toHaveURL(/sign-in/);
        await shoot(page, `analytics-${f.key}-${width}`);
      }

      // 6. A path nobody owns gets the not-found page.
      await page.goto('/no-such-page', { waitUntil: 'networkidle' });
      await expect(page.getByRole('heading', { name: "We couldn't find that page." })).toBeVisible();
      await shoot(page, `not-found-${width}`);
    }
  });
});
