/**
 * The range Google's sign-in widget accepts for its own width.
 *
 * Documented values, and both ends matter. The maximum is what the button used to be pinned
 * to; the minimum is the floor a very narrow phone measures below.
 */
const MIN_BUTTON_WIDTH = 200;
const MAX_BUTTON_WIDTH = 400;

/**
 * Google's button width, in pixels, for the space actually available.
 *
 * It has to be a number: `renderButton` takes pixels and has no notion of a percentage,
 * which is the whole reason a measurement exists at all.
 *
 * This is the fix for a sign-in page that opened on a phone looking zoomed in. The width was
 * pinned to 400 -- Google's maximum, chosen to match the form column on a desktop -- and a
 * 360px phone gives that column about 320. Google's button cannot shrink, so the page came
 * out wider than the screen and the browser scaled the whole thing down to fit. Nothing else
 * on that screen has a fixed width, so this alone was holding the page open.
 *
 * In its own module rather than beside the component so that the component file exports only
 * a component, which is what keeps fast refresh working during development.
 */
export function fittedWidth(available: number): number {
  return Math.max(MIN_BUTTON_WIDTH, Math.min(MAX_BUTTON_WIDTH, Math.floor(available)));
}
