import AxeBuilder from '@axe-core/playwright';
import { type Browser, type Page, test as base, expect } from '@playwright/test';

import type { Person } from './db';
import { PASSWORD } from './env.mjs';

export { expect };

const randomIp = () =>
  `10.${String(1 + Math.floor(Math.random() * 250))}.${String(Math.floor(Math.random() * 250))}.${String(1 + Math.floor(Math.random() * 250))}`;

interface Fixtures {
  /** True on the 390×844 projects. */
  phone: boolean;
  /** A new signed-in page (own browser context, same project options) for `who`. */
  as: (who: Pick<Person, 'email'>, path?: string) => Promise<Page>;
}

export const test = base.extend<Fixtures>({
  // Each test is its own client: login limits are per IP + email (SPEC §5.3), so a fresh
  // address per test keeps the seeded accounts usable across parallel projects.
  extraHTTPHeaders: async ({}, use) => {
    await use({ 'X-Forwarded-For': randomIp() });
  },
  phone: async ({ viewport }, use) => {
    await use((viewport?.width ?? 1280) < 600);
  },
  as: async (
    { browser, contextOptions, viewport, hasTouch, isMobile, baseURL, extraHTTPHeaders },
    use,
  ) => {
    const opened: Awaited<ReturnType<Browser['newContext']>>[] = [];
    await use(async (who, path = '/dashboard') => {
      const context = await browser.newContext({
        ...contextOptions,
        viewport,
        hasTouch,
        isMobile,
        baseURL,
        extraHTTPHeaders: { ...extraHTTPHeaders, 'X-Forwarded-For': randomIp() },
      });
      opened.push(context);
      const page = await context.newPage();
      await signIn(page, who);
      await page.goto(path);
      return page;
    });
    for (const context of opened) await context.close();
  },
});

/** Signs in through the API (the login form itself is covered by the login journey). */
export async function signIn(page: Page, who: Pick<Person, 'email'>): Promise<void> {
  const res = await page.request.post('/api/v1/auth/login', {
    data: { email: who.email, password: PASSWORD },
  });
  expect(res.status(), await res.text()).toBe(200);
}

/** The demo organisation's fixed accounts (seed-demo). */
export const demo = (first: string): Pick<Person, 'email'> => ({
  email: `${first.toLowerCase()}.person@example.test`,
});

/** Opens a custom date picker and clicks the day (moving month by month). */
export async function pickDate(page: Page, field: string, iso: string): Promise<void> {
  await page.getByRole('button', { name: field, exact: true }).click();
  const picker = page.getByRole('dialog', { name: 'Choose a date' });
  const label = new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${iso}T00:00:00Z`));
  const day = picker.getByRole('button', { name: new RegExp(`^${label}`) });
  for (let i = 0; i < 24 && !(await day.isVisible()); i += 1) {
    await picker.getByRole('button', { name: 'Next month' }).click();
  }
  await day.click();
}

/** Opens a custom select (button named "<label>: <value>") and picks an option. */
export async function choose(page: Page, label: string, option: string): Promise<void> {
  await page.getByRole('button', { name: new RegExp(`^${label}:`) }).click();
  await page.getByRole('option', { name: option, exact: true }).click();
}

/** The toast region shows `text`. */
export async function toast(page: Page, text: string | RegExp): Promise<void> {
  await expect(page.getByRole('status').filter({ hasText: text })).toBeVisible();
}

/** Business dates in the org timezone (the server's "today"). */
export const day = {
  today(): string {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date());
  },
  add(iso: string, n: number): string {
    const d = new Date(`${iso}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  },
  weekend(iso: string): boolean {
    const w = new Date(`${iso}T00:00:00Z`).getUTCDay();
    return w === 0 || w === 6;
  },
  /** The first working day at least `n` days from today (skips weekends and the seeded holiday). */
  workingFrom(n: number): string {
    const holiday = day.add(day.today(), 7);
    let d = day.add(day.today(), n);
    while (day.weekend(d) || d === holiday) d = day.add(d, 1);
    return d;
  },
};

/**
 * Accessibility smoke: no serious or critical axe violations, except rules listed in
 * `knownPrototype` (design choices carried over from the prototype; see WP7.md).
 */
export async function expectAccessible(page: Page, knownPrototype: string[] = []): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  const serious = results.violations.filter(
    (v) => (v.impact === 'serious' || v.impact === 'critical') && !knownPrototype.includes(v.id),
  );
  expect(
    serious.map(
      (v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
    ),
  ).toEqual([]);
}
