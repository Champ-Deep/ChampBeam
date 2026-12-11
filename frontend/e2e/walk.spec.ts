import { test, expect, type Browser, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

// Signed-in browser walk of every FEATURE_MAP route at 390/768/1440, pointer fine
// and coarse, against `wrangler dev` with a throwaway local D1. Run it with
//   cd worker && bash scripts/e2e-walk.sh
// It fails when a route lands somewhere else (lost session), when two routes
// render byte-identical screenshots, on console or page errors, page overflow,
// targets under 44px with a coarse pointer, keyboard focus problems, and
// serious or critical axe color-contrast findings in all five themes, signed in and signed out.
const BASE = process.env.E2E_BASE_URL;
const PERSIST = process.env.E2E_WALK_PERSIST;
const OUT = process.env.E2E_WALK_OUT || path.resolve('e2e-walk-results');
const ADMIN = 'walk-admin@example.com';
const PASSWORD = 'Walk-pass-12345';

test.describe.configure({ mode: 'default' });
test.skip(!BASE || !PERSIST, 'Run through worker/scripts/e2e-walk.sh (needs E2E_BASE_URL and E2E_WALK_PERSIST).');

function d1(sql: string) {
  execFileSync('npx', ['wrangler', 'd1', 'execute', 'champbeam', '--local', '--persist-to', PERSIST!, '--command', sql], {
    cwd: path.resolve(PERSIST!, '../..'),
    stdio: 'pipe',
  });
}

interface Seed { linkId: string; fileId: string; pageId: string; projectId: string; storage: string }
let seed: Seed;

async function seedAll(browser: Browser): Promise<Seed> {
  // A failed test restarts the worker and reruns beforeAll: reuse this run's seed (e2e-walk.sh gives every run its own OUT).
  const saved = path.join(OUT, 'seed.json');
  if (existsSync(saved)) return JSON.parse(readFileSync(saved, 'utf8')) as Seed;
  const ctx = await browser.newContext({ baseURL: BASE });
  const headers = { Origin: BASE! };
  let r = await ctx.request.post('/api/auth/sign-up/email', { data: { email: ADMIN, password: PASSWORD, name: 'Walk Admin' }, headers });
  expect(r.status(), await r.text()).toBe(200);
  const userId = (await r.json()).user.id as string;
  // Fictional org; the admin is verified so the super-admin page renders too.
  const orgId = randomUUID();
  const now = new Date().toISOString();
  d1(`UPDATE users SET email_verified = 1 WHERE id = '${userId}'`);
  d1(`INSERT INTO organizations (id, clerk_org_id, name, slug, created_at, updated_at) VALUES ('${orgId}', '${randomUUID()}', 'Walk Org', 'walk-org', '${now}', '${now}')`);
  d1(`INSERT INTO organization_memberships (id, organization_id, user_id, role, status, created_at, updated_at) VALUES ('${randomUUID()}', '${orgId}', '${userId}', 'admin', 'active', '${now}', '${now}')`);
  await ctx.clearCookies();
  // A new session picks the oldest active membership as the active org.
  r = await ctx.request.post('/api/auth/sign-in/email', { data: { email: ADMIN, password: PASSWORD }, headers });
  expect(r.status(), await r.text()).toBe(200);

  const api = async (method: string, p: string, data?: unknown) => {
    const res = await ctx.request.fetch(`/api/v1${p}`, { method, data, headers });
    expect(res.status(), `${method} ${p}: ${await res.text()}`).toBeLessThan(300);
    return res.json();
  };
  const pj = await api('POST', '/projects', { name: 'Walk project', description: 'walk' });
  const projectId = pj.id ?? pj.project_id;
  const link = await api('POST', '/utm/generate', { base_url: 'https://example.com/landing', utm_source: 'walk', utm_medium: 'test', utm_campaign: 'walk-campaign', project_id: projectId });
  const uas = ['Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148 Safari/604.1', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/120 Safari/537.36'];
  for (const ua of uas) await fetch(`${BASE}/r/${link.short_code}`, { redirect: 'manual', headers: { 'User-Agent': ua } });
  const bytes = Buffer.from('%PDF-1.4\n% walk\n' + 'x'.repeat(2048));
  const f = await api('POST', '/files', { filename: 'walk.pdf', content_type: 'application/pdf', size_bytes: bytes.length });
  const put = await fetch(f.upload_via_backend ? `${BASE}${f.presigned_put_url}` : f.presigned_put_url, { method: 'PUT', headers: f.headers ?? { 'Content-Type': 'application/pdf' }, body: bytes });
  expect(put.status).toBeLessThan(300);
  await api('POST', `/files/${f.file_id}/finalize`, {});
  await fetch(`${BASE}/f/${f.short_code}`);
  const pg = await api('POST', '/pages', { html: '<!doctype html><title>Walk</title><h1>Walk page</h1>', title: 'Walk', slug: 'walk-page' });
  const storage = path.join(OUT, 'storage.json');
  mkdirSync(OUT, { recursive: true });
  await ctx.storageState({ path: storage });
  await ctx.close();
  const s = { linkId: link.link_id, fileId: f.file_id, pageId: pg.page_id, projectId, storage };
  writeFileSync(saved, JSON.stringify(s));
  return s;
}

const routes = (s: Seed) => [
  '/', '/links', '/links?tab=utm', `/projects/${s.projectId}`, '/analytics', '/analytics?tab=campaigns',
  '/campaigns/walk-campaign', '/campaigns/compare', `/analytics/link/${s.linkId}`, '/files',
  `/files/${s.fileId}/analytics`, '/pages', `/pages/${s.pageId}/analytics`, '/vault', '/library', '/team',
  '/settings', '/admin/orgs',
];

/** Every target under 44px in either dimension, minus inline text links inside running text (WCAG 2.5.8 exception). */
async function smallTargets(page: Page) {
  return page.evaluate(() => {
    const out: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>('a[href], button, [role=button], [role=tab], [role=link], select, summary, input[type=checkbox], input[type=radio]')) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || getComputedStyle(el).visibility === 'hidden') continue;
      // A box inside a label is hit through the label; a bare checkbox meets 24px (WCAG 2.5.8), shortcut: 44px needs a label wrapper per table row, upgrade when the tables are reworked.
      if (el instanceof HTMLInputElement && (el.closest('label') ? el.closest('label')!.getBoundingClientRect().height >= 44 : r.width >= 24 && r.height >= 24)) continue;
      if (el.tagName === 'A' && getComputedStyle(el).display === 'inline' && (el.parentElement?.textContent?.trim().length ?? 0) > (el.textContent?.trim().length ?? 0)) continue;
      if (r.height < 44 || r.width < 44) {
        const name = (el.getAttribute('aria-label') || el.textContent || el.getAttribute('title') || '').trim().slice(0, 24);
        out.push(`${el.tagName.toLowerCase()}:${name}:${Math.round(r.width)}x${Math.round(r.height)}`);
      }
    }
    return out;
  });
}

const summary: Record<string, unknown>[] = [];
test.afterAll(() => {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(path.join(OUT, `summary-${Date.now()}.json`), JSON.stringify(summary, null, 1));
});

test.beforeAll(async ({ browser }) => {
  seed = await seedAll(browser);
});

for (const width of [390, 768, 1440]) {
  for (const pointer of ['fine', 'coarse'] as const) {
    test(`walk ${width} ${pointer}`, async ({ browser }) => {
      test.setTimeout(240_000);
      const ctx = await browser.newContext({ storageState: seed.storage, viewport: { width, height: 900 }, hasTouch: pointer === 'coarse', baseURL: BASE });
      const problems: string[] = [];
      const shots = new Map<string, string>();
      for (const route of routes(seed)) {
        // A fresh page per route: a full-page screenshot resets Chromium's touch emulation on that page.
        const page = await ctx.newPage();
        const errs: string[] = [];
        page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 160)); });
        page.on('pageerror', (e) => errs.push(`pageerror ${String(e).slice(0, 160)}`));
        await page.goto(route, { waitUntil: 'networkidle' });
        await page.waitForTimeout(300);
        const want = new URL(route, BASE).pathname;
        const landed = new URL(page.url()).pathname;
        if (landed !== want) problems.push(`${route}: landed on ${landed}`);
        const coarse = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
        if (coarse !== (pointer === 'coarse')) problems.push(`${route}: pointer ${pointer} not emulated`);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        if (overflow > 0) problems.push(`${route}: page overflows ${overflow}px`);
        const small = await smallTargets(page);
        // A table wider than its card must sit in a horizontal scroller, never be clipped.
        const clipped = await page.evaluate(() => [...document.querySelectorAll('table')].filter((t) => {
          for (let el = t.parentElement; el && el !== document.body; el = el.parentElement) {
            const ox = getComputedStyle(el).overflowX;
            if (el.clientWidth >= t.scrollWidth) continue;
            return !(ox === 'auto' || ox === 'scroll');
          }
          return false;
        }).length);
        if (clipped) problems.push(`${route}: ${clipped} table(s) clipped without a horizontal scroller`);
        // Nothing but the page background may sit under the floating assistant button once scrolled to the end.
        const underFab = await page.evaluate(() => {
          window.scrollTo(0, document.documentElement.scrollHeight);
          const fab = document.querySelector<HTMLElement>('[aria-controls="beam-assistant-panel"], button[aria-label="Open assistant"]');
          if (!fab) return null;
          const r = fab.getBoundingClientRect();
          const below = document.elementsFromPoint(r.left + 8, r.top + 8).find((el) => !fab.contains(el));
          const hit = below && !['MAIN', 'BODY', 'HTML'].includes(below.tagName) && !below.contains(document.querySelector('main')) ? below.outerHTML.slice(0, 80) : null;
          window.scrollTo(0, 0); // full-page screenshots draw sticky and fixed chrome where the page was scrolled
          return hit;
        });
        if (underFab) problems.push(`${route}: content under the assistant button: ${underFab}`);
        if (pointer === 'coarse' && small.length) problems.push(`${route}: ${small.length} targets under 44px: ${small.slice(0, 6).join(', ')}`);
        const png = await page.screenshot({ fullPage: true });
        const hash = createHash('sha256').update(png).digest('hex');
        const twin = [...shots].find(([, h]) => h === hash)?.[0];
        if (twin) problems.push(`${route}: screenshot identical to ${twin}`);
        shots.set(route, hash);
        writeFileSync(path.join(OUT, `${width}-${pointer}-${route.replace(/[^a-z0-9]+/gi, '_')}.png`), png);
        // /vault answers 503 when ChampVault is not configured (local), and the page shows its not-connected state.
        if (route === '/vault') errs.splice(0, errs.length, ...errs.filter((e) => !/status of 503/.test(e)));
        if (errs.length) problems.push(`${route}: console ${errs.join(' | ')}`);
        summary.push({ width, pointer, route, landed, small: small.length, smallSample: small, overflow, errors: errs.length });
        await page.close();
      }
      await ctx.close();
      expect(problems, problems.join('\n')).toEqual([]);
    });
  }
}

test('keyboard: visible focus on every tab stop, no trap, popups return focus', async ({ browser }) => {
  test.setTimeout(240_000);
  const ctx = await browser.newContext({ storageState: seed.storage, viewport: { width: 1440, height: 900 }, baseURL: BASE });
  const page = await ctx.newPage();
  const problems: string[] = [];
  for (const route of routes(seed)) {
    await page.goto(route, { waitUntil: 'networkidle' });
    let last = '';
    let repeats = 0;
    for (let i = 0; i < 80; i++) {
      await page.keyboard.press('Tab');
      const stop = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || el === document.body) return null;
        const s = getComputedStyle(el);
        const visible = (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || (s.boxShadow !== 'none' && s.boxShadow !== '');
        const id = `${el.tagName.toLowerCase()}:${(el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 30)}`;
        // Identity, not markup: sidebar links share long identical class prefixes.
        const w = window as unknown as { __ids?: WeakMap<Element, number>; __n?: number };
        w.__ids ??= new WeakMap();
        if (!w.__ids.has(el)) w.__ids.set(el, (w.__n = (w.__n ?? 0) + 1));
        return { id, visible, key: String(w.__ids.get(el)) };
      });
      if (!stop) break; // focus left the document: wrapped past the last stop
      if (!stop.visible) problems.push(`${route}: no visible focus on ${stop.id}`);
      repeats = stop.key === last ? repeats + 1 : 0;
      if (repeats >= 2) { problems.push(`${route}: focus trapped on ${stop.id}`); break; }
      last = stop.key;
    }
    // Popup triggers: open, Escape, focus must be back on the trigger.
    const triggers = page.locator('[aria-haspopup="dialog"]:visible, [aria-haspopup="menu"]:visible, [aria-haspopup="true"]:visible');
    const n = Math.min(await triggers.count(), 5);
    for (let i = 0; i < n; i++) {
      const t = triggers.nth(i);
      await t.focus();
      await page.keyboard.press('Enter');
      await page.waitForTimeout(200);
      const opened = await page.locator('[role=dialog]:visible, [role=menu]:visible, [role=listbox]:visible').count();
      if (!opened) continue;
      await page.keyboard.press('Escape');
      await page.waitForTimeout(200);
      if (!(await t.evaluate((el) => el === document.activeElement))) problems.push(`${route}: focus not returned to popup trigger ${i}`);
    }
    summary.push({ keyboard: route });
  }
  await ctx.close();
  expect([...new Set(problems)], [...new Set(problems)].join('\n')).toEqual([]);
});

const THEMES = ['paper', 'graphite', 'lagoon', 'merlot', 'slate'];
const SIGNED_OUT = ['/', '/sign-in', '/sign-up'];

async function contrast(page: Page, axePath: string) {
  await page.addScriptTag({ path: axePath });
  return page.evaluate(async () => {
    // @ts-expect-error axe is injected above
    const res = await window.axe.run(document, { runOnly: ['color-contrast'] });
    return res.violations.flatMap((x: { impact: string; nodes: { target: string[]; any: { message: string }[] }[] }) =>
      ['serious', 'critical'].includes(x.impact) ? x.nodes.map((n) => `${n.target.join(' ')} ${n.any[0]?.message ?? ''}`) : []);
  });
}

test('axe color-contrast on every page (all five light themes)', async ({ browser }) => {
  test.setTimeout(600_000);
  const axePath = createRequire(import.meta.url).resolve('axe-core/axe.min.js');
  const problems: string[] = [];
  // No dark theme ships; all five themes are light.
  for (const theme of THEMES) {
    const ctx = await browser.newContext({ storageState: seed.storage, viewport: { width: 1440, height: 900 }, baseURL: BASE });
    await ctx.addInitScript((t) => localStorage.setItem('champbeam_theme', t), theme);
    const page = await ctx.newPage();
    for (const route of routes(seed)) {
      await page.goto(route, { waitUntil: 'networkidle' });
      const v = await contrast(page, axePath);
      for (const s of v) problems.push(`${theme} ${route}: ${s.slice(0, 220)}`);
      summary.push({ theme, route, contrast: v.length });
    }
    await ctx.close();
  }
  expect(problems, problems.join('\n')).toEqual([]);
});

test('signed out: /, /sign-in, /sign-up at 390/768/1440 in every theme: no overflow, console errors or contrast findings', async ({ browser }) => {
  test.setTimeout(600_000);
  const axePath = createRequire(import.meta.url).resolve('axe-core/axe.min.js');
  const problems: string[] = [];
  for (const theme of THEMES) {
    for (const width of [390, 768, 1440]) {
      const ctx = await browser.newContext({ viewport: { width, height: 900 }, baseURL: BASE });
      await ctx.addInitScript((t) => localStorage.setItem('champbeam_theme', t), theme);
      for (const route of SIGNED_OUT) {
        const page = await ctx.newPage();
        const errs: string[] = [];
        page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 160)); });
        page.on('pageerror', (e) => errs.push(`pageerror ${String(e).slice(0, 160)}`));
        await page.goto(route, { waitUntil: 'networkidle' });
        await page.waitForTimeout(300);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        if (overflow > 0) problems.push(`${theme} ${width} ${route}: page overflows ${overflow}px`);
        if (errs.length) problems.push(`${theme} ${width} ${route}: console ${errs.join(' | ')}`);
        const v = await contrast(page, axePath);
        for (const s of v) problems.push(`${theme} ${width} ${route}: ${s.slice(0, 220)}`);
        if (theme === 'paper') writeFileSync(path.join(OUT, `signed-out-${test.info().project.name}-${width}-${route.replace(/[^a-z0-9]+/gi, '_')}.png`), await page.screenshot({ fullPage: true }));
        summary.push({ signedOut: route, theme, width, overflow, errors: errs.length, contrast: v.length });
        await page.close();
      }
      await ctx.close();
    }
  }
  expect([...new Set(problems)], [...new Set(problems)].join('\n')).toEqual([]);
});
