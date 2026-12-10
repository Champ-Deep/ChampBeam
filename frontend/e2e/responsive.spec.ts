import { test, expect, type Page } from '@playwright/test';

// Phone, tablet and desktop check against a running app (E2E_BASE_URL, e.g. a local
// `wrangler dev` with the built frontend). Each page must render with no horizontal
// scrolling at 390, 834 and 1440 px, and a full-page screenshot is written to
// e2e-shots/ for a human to look at (CI uploads it as the "responsive-screenshots"
// artifact). Signed-in pages use a throwaway account made through the app's own
// sign-up endpoint, so this never runs against production by default.
const BASE = process.env.E2E_BASE_URL;
const WIDTHS = [390, 834, 1440];
const SIGNED_OUT = ['/', '/sign-in'];
const SIGNED_IN = ['/', '/links', '/analytics', '/files', '/pages', '/settings'];

async function noSideScroll(page: Page, where: string) {
  const { scroll, inner, culprit } = await page.evaluate(() => {
    const inner = window.innerWidth;
    let culprit = '';
    for (const el of Array.from(document.querySelectorAll('body *'))) {
      const r = el.getBoundingClientRect();
      if (r.right > inner + 1 && getComputedStyle(el).position !== 'fixed') {
        culprit = `${el.tagName.toLowerCase()}.${(el.getAttribute('class') ?? '').split(' ').slice(0, 3).join('.')}`;
        break;
      }
    }
    return { scroll: document.documentElement.scrollWidth, inner, culprit };
  });
  expect(scroll, `${where}: page is ${scroll}px wide in a ${inner}px window (first overflow: ${culprit})`).toBeLessThanOrEqual(inner + 1);
}

async function shoot(page: Page, name: string) {
  await page.screenshot({ path: `e2e-shots/${name}.png`, fullPage: true });
}

const slug = (p: string) => (p === '/' ? 'home' : p.replace(/\W+/g, '-').replace(/^-|-$/g, ''));

test.describe('responsive: phone, tablet, desktop', () => {
  test.skip(!BASE, 'Set E2E_BASE_URL to a running app to run.');

  for (const width of WIDTHS) {
    test(`signed out at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      for (const path of SIGNED_OUT) {
        await page.goto(path, { waitUntil: 'networkidle' });
        await expect(page.getByRole('heading').first()).toBeVisible();
        await noSideScroll(page, `${path} at ${width}`);
        await shoot(page, `signed-out-${slug(path)}-${width}`);
      }
    });

    test(`signed in at ${width}px`, async ({ page }) => {
      const email = `responsive-${width}-${Date.now()}@e2e.example.com`;
      const signUp = await page.request.post('/api/auth/sign-up/email', {
        headers: { Origin: BASE! },
        data: { email, password: `Responsive-${Date.now()}!`, name: 'Responsive Check' },
      });
      expect(signUp.ok(), await signUp.text()).toBeTruthy();
      await page.setViewportSize({ width, height: 900 });
      for (const path of SIGNED_IN) {
        await page.goto(path, { waitUntil: 'networkidle' });
        await expect(page.getByText('Loading account…')).toHaveCount(0, { timeout: 15_000 });
        await expect(page).not.toHaveURL(/sign-in/);
        await noSideScroll(page, `${path} at ${width}`);
        await shoot(page, `signed-in-${slug(path)}-${width}`);
      }
    });
  }
});
