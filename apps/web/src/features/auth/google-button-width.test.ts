import { describe, expect, it } from 'vitest';

import { fittedWidth } from './google-button-width';

describe('sizing Google’s button to the space it has', () => {
  it('takes the width of a phone-sized column instead of overflowing it', () => {
    /*
     * The bug this replaces, and it was the whole of "the login page opens zoomed in on
     * mobile".
     *
     * The width was pinned to 400 -- Google's maximum, chosen to match the form column on a
     * desktop. A 360px phone gives that column about 320, and Google's button cannot shrink,
     * so the page came out wider than the screen and the browser scaled everything down to
     * fit. Nothing else on the sign-in screen has a fixed width, so this alone was holding
     * the page open.
     */
    expect(fittedWidth(320)).toBe(320);
    expect(fittedWidth(335)).toBe(335);
    expect(fittedWidth(320)).not.toBe(400);
  });

  it('still fills a desktop column, up to what Google accepts', () => {
    // A narrower button beside full-width fields is the detail that makes a sign-in screen
    // look assembled from parts, so on a wide column it should still be the full 400.
    expect(fittedWidth(400)).toBe(400);
    expect(fittedWidth(560)).toBe(400);
  });

  it('never asks for less than Google will render', () => {
    // 200 is the documented minimum. Below it the widget ignores the request, so clamping
    // here keeps the number we pass and the button we get in agreement.
    expect(fittedWidth(150)).toBe(200);
    expect(fittedWidth(0)).toBe(200);
  });

  it('gives whole pixels', () => {
    // A fractional column width is ordinary -- percentages of an odd viewport -- and the
    // widget takes an integer.
    expect(fittedWidth(319.6)).toBe(319);
  });
});
