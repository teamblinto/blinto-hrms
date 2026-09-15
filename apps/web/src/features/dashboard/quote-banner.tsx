import type { DailyQuote } from '@repo/types';

import quoteBackdrop from '@/assets/images/quote-backdrop.jpg';
import { cn } from '@/lib/cn';

/**
 * The quotation strip between the day's figures and the slower reading below it.
 *
 * One line a day, chosen by the server from the `quotes` table on the business date, so the
 * whole organisation reads the same one and tomorrow reads a different one. It was a constant
 * in this file, which meant the strip said the same thing every day to everybody and changing
 * it took a deploy.
 *
 * The quotation marks and the dash are drawn here rather than stored, so the rows stay clean
 * text and a row typed without them cannot render unquoted beside nineteen that were.
 */
export function QuoteBanner({
  className,
  quote,
}: {
  quote: DailyQuote;
  className?: string;
}): React.JSX.Element {
  return (
    <figure
      className={cn(
        'relative isolate overflow-hidden rounded-2xl border border-line-200 bg-white px-6 py-4 shadow-card',
        className,
      )}
    >
      <img
        src={quoteBackdrop}
        alt=""
        aria-hidden="true"
        // Anchored right and allowed to crop: the artwork is a flourish on that side, and the
        // text occupies the left two-thirds at every width. `object-right` is what keeps the
        // flourish visible instead of centring it under the words on a narrow screen.
        className="absolute inset-0 -z-10 size-full object-cover object-right"
      />

      <blockquote className="max-w-[70ch]">
        <p className="text-base leading-relaxed font-medium text-slate-900 italic sm:text-2xl sm:leading-8">
          {`“${quote.text}”`}
        </p>
        <figcaption className="mt-2 text-sm text-ink-800">{`— ${quote.author}`}</figcaption>
      </blockquote>
    </figure>
  );
}
