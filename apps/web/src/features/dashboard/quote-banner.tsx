import quoteBackdrop from '@/assets/images/quote-backdrop.jpg';
import { cn } from '@/lib/cn';

/**
 * The quotation strip between the day's figures and the slower reading below it.
 *
 * Fixed content, and stated as such: there is nothing in the API that serves quotations, so
 * inventing a `quotes` table to rotate one would be building a feature nobody asked for
 * behind a decoration. It lives in the markup where anybody can change it, which is the
 * honest place for a line of copy.
 */
const QUOTE = {
  attribution: '— Steve Jobs',
  text: '"Your work is going to fill a large part of your life, and the only way to be truly satisfied is to do what you believe is great work."',
} as const;

export function QuoteBanner({ className }: { className?: string }): React.JSX.Element {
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
          {QUOTE.text}
        </p>
        <figcaption className="mt-2 text-sm text-ink-800">{QUOTE.attribution}</figcaption>
      </blockquote>
    </figure>
  );
}
