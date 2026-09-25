import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from '@/app/app';
import { navItemsFor } from '@/app/navigation';
import { SessionProvider } from '@/features/auth/session-provider';
import { buildUser, mockApi } from '@/test/api-mock';

/**
 * The two colours the design draws the sidebar glyphs in: an outline in neutral 600 while a
 * page is merely reachable, one solid shape in the brand blue while you are on it. Vite
 * inlines an imported SVG as a data URL, so the colour is readable straight off `src`.
 */
const OUTLINE = '45474c';
const FILLED = '0066ff';

function renderAt(path: string): void {
  mockApi({ user: buildUser('HR') });

  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={[path]}>
        <SessionProvider>
          <App />
        </SessionProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** The glyph inside one nav item, by the item's name. */
async function glyphFor(name: RegExp): Promise<string> {
  const nav = await screen.findByRole('navigation', { name: /main/i });
  const link = await within(nav).findByRole('link', { name });
  const image = link.querySelector('img');

  expect(image).not.toBeNull();

  return decodeURIComponent(image?.getAttribute('src') ?? '').toLowerCase();
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the sidebar glyphs', () => {
  it('fills the one you are on and outlines the rest', async () => {
    /*
     * The design's own rule, and the reason each of these is two files rather than one file
     * recoloured: the selected glyph is a different drawing -- a single solid shape with the
     * detail knocked out of it -- which no filter over the outline version produces.
     */
    renderAt('/dashboard');

    expect(await glyphFor(/dashboard/i)).toContain(FILLED);
    expect(await glyphFor(/calendar/i)).toContain(OUTLINE);
    expect(await glyphFor(/announcements/i)).toContain(OUTLINE);
  });

  it('moves the fill with the page', async () => {
    renderAt('/calendar');

    expect(await glyphFor(/calendar/i)).toContain(FILLED);
    expect(await glyphFor(/dashboard/i)).toContain(OUTLINE);
  });

  it('leaves no item without a filled glyph of its own', async () => {
    /*
     * The rule has to hold for the whole list or it reads as a rendering fault: one item
     * filling while its neighbour merely turns bold looks like the neighbour failed to load.
     * Five of these come from Figma and the rest were cut from the glyphs already here, but
     * from the sidebar's point of view there is no difference and this is what says so.
     */
    renderAt('/dashboard');

    const nav = await screen.findByRole('navigation', { name: /main/i });
    const outlines = [...nav.querySelectorAll('img')].map((image) =>
      decodeURIComponent(image.getAttribute('src') ?? '').toLowerCase(),
    );

    // Everything but the one you are on, which is already filled.
    expect(outlines.filter((glyph) => glyph.includes(OUTLINE))).toHaveLength(outlines.length - 1);

    for (const item of navItemsFor(buildUser('ADMIN'))) {
      expect(item.activeIcon).toBeDefined();
    }
  });

  it('gives the rail and the wordmark block above it one width', async () => {
    /*
     * The invariant the whole collapsed layout rests on. The collapse control sits on the
     * right edge of the wordmark block, and the page begins immediately past the sidebar's
     * right edge -- so if the two widths ever drifted apart, the control would sit either
     * over the content or short of it. They read the same token, and this is what says they
     * must keep doing so.
     */
    const user = userEvent.setup();

    /*
     * The shell asks the viewport which of the control's two jobs it is doing -- collapse to
     * the rail above `lg`, open the drawer below it -- and jsdom has no `matchMedia` to ask.
     * Answered as a desktop, which is the width the rail exists at.
     */
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: true,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));

    renderAt('/dashboard');

    await user.click(await screen.findByRole('button', { name: /collapse navigation/i }));

    const rail = document.getElementById('app-sidebar');
    const block = screen
      .getByRole('button', { name: /expand navigation/i })
      .closest('[class*="lg:w-"]');

    expect(rail?.className).toContain('lg:w-rail');
    expect(block?.className).toContain('lg:w-rail');
  });

  it('draws every glyph at the 24px the design sets', async () => {
    // Both axes are stated on the element, so an intrinsic SVG size cannot alter the row.
    renderAt('/dashboard');

    const nav = await screen.findByRole('navigation', { name: /main/i });

    for (const image of nav.querySelectorAll('img')) {
      expect(image.getAttribute('width')).toBe('24');
      expect(image.getAttribute('height')).toBe('24');
    }
  });
});
