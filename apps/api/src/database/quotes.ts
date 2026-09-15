/**
 * The quotations the dashboard rotates through, one per day.
 *
 * Seeded rather than hard-coded in the client, so the list belongs to the organisation and
 * can be added to without a deploy. Adding an entry here and re-running the seed appends it:
 * the seed matches on the text, so nothing is duplicated and nothing already stored is
 * touched. Removing an entry from this array does *not* remove the row -- retire it by
 * setting `is_active` to false, which keeps it out of the rotation without renumbering it.
 *
 * Text and author are stored bare. The banner draws the quotation marks and the dash, so a
 * row carrying its own would render them twice.
 */
export const QUOTES: readonly { text: string; author: string }[] = [
  { author: 'Steve Jobs', text: 'The only way to do great work is to love what you do.' },
  { author: 'Estée Lauder', text: 'I never dreamed about success. I worked for it.' },
  {
    author: 'Elon Musk',
    text: 'When something is important enough, you do it even if the odds are not in your favor.',
  },
  {
    author: 'Bill Gates',
    text: 'Your most unhappy customers are your greatest source of learning.',
  },
  {
    author: 'Tony Hsieh',
    text: 'Chase the vision, not the money; the money will end up following you.',
  },
  { author: 'Paul Graham', text: 'Make something people want.' },
  { author: 'Guy Kawasaki', text: 'Ideas are easy. Implementation is hard.' },
  { author: 'Mark Zuckerberg', text: 'The biggest risk is not taking any risk.' },
  {
    author: 'Coco Chanel',
    text: 'Success is often achieved by those who don’t know that failure is inevitable.',
  },
  {
    author: 'Reid Hoffman',
    text: 'If you are not embarrassed by the first version of your product, you’ve launched too late.',
  },
  {
    author: 'Oprah Winfrey',
    text: 'Don’t worry about being successful but work toward being significant.',
  },
  { author: 'Walt Disney', text: 'The way to get started is to quit talking and begin doing.' },
  { author: 'Henry Ford', text: 'Quality means doing it right when no one is looking.' },
  { author: 'Henry Ford', text: 'Whether you think you can or you think you can’t, you’re right.' },
  { author: 'Mahatma Gandhi', text: 'The future depends on what you do today.' },
  { author: 'Wayne Gretzky', text: 'You miss 100% of the shots you don’t take.' },
  {
    author: 'Steve Jobs',
    text: 'If you really look closely, most overnight successes took a long time.',
  },
  {
    author: 'Steve Jobs',
    text: 'Great things in business are never done by one person. They’re done by a team of people.',
  },
  {
    author: 'Albert Einstein',
    text: 'A person who never made a mistake never tried anything new.',
  },
  { author: 'Mark Twain', text: 'The secret of getting ahead is getting started.' },
];
