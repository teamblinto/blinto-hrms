/** Links HR writes in the instructions (sop.js). They open in a new tab. */
const LINK = /https?:\/\/[^\s<>"]*[^\s<>".,;:!?)\]]/gi;

export const linksIn = (text: string | null | undefined): string[] => text?.match(LINK) ?? [];

const HOSTS: [RegExp, string][] = [
  [/^docs\.google\.com\/document/, 'Google document'],
  [/^docs\.google\.com\/spreadsheets/, 'Google sheet'],
  [/^docs\.google\.com\/presentation/, 'Google slides'],
  [/^docs\.google\.com\/forms/, 'Google form'],
  [/^drive\.google\.com/, 'Google Drive file'],
  [/^(youtu\.be|(www\.|m\.)?youtube\.com)/, 'YouTube video'],
];
const UPPER = /^(sop|hr|nid|qa|it|faq|ui|ux)$/i;
const SMALL = /^(and|or|of|the|to|for|in|on|a|an|with|at|by)$/i;

const urlOf = (link: string): { hostname: string; pathname: string } | null => {
  const m = /^https?:\/\/([^/?#:]+)[^/?#]*([^?#]*)/i.exec(link);

  return m ? { hostname: (m[1] ?? '').toLowerCase(), pathname: m[2] ?? '' } : null;
};
const decode = (s: string): string => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

export const linkHost = (link: string): string => urlOf(link)?.hostname.replace(/^www\./, '') ?? '';

/**
 * The name of a page, read from its address: `/sop/leave-and-time-off-policy` is
 * "Leave and Time off Policy". A long code or a number is not a name; then it is the site's.
 */
export function linkTitle(link: string): string {
  const x = urlOf(link);
  if (!x) return link;
  const known = HOSTS.find(([re]) => re.test(x.hostname + x.pathname));
  if (known) return known[1];
  const page = decode(x.pathname.split('/').filter(Boolean).at(-1) ?? '');
  const words = page
    .replace(/\.(html?|php|aspx?|pdf|docx?)$/i, '')
    .split(/[-_+\s]+/)
    .filter(Boolean);
  if (
    !words.length ||
    words.some((k) => k.length > 24 || (k.length > 7 && /\d/.test(k))) ||
    !words.some((k) => /[a-z]{2}/i.test(k))
  )
    return linkHost(link);

  return words
    .map((k, n) =>
      UPPER.test(k)
        ? k.toUpperCase()
        : n && SMALL.test(k)
          ? k.toLowerCase()
          : k.charAt(0).toUpperCase() + k.slice(1),
    )
    .join(' ');
}

export type NotePart =
  | { kind: 'cards'; links: string[] }
  | { kind: 'text'; lines: ({ text: string } | { link: string })[][] };

/** One line with its links apart (`linkLine`, sop.js). */
export function lineParts(line: string): ({ text: string } | { link: string })[] {
  const out: ({ text: string } | { link: string })[] = [];
  let at = 0;
  for (const m of line.matchAll(LINK)) {
    if (m.index > at) out.push({ text: line.slice(at, m.index) });
    out.push({ link: m[0] });
    at = m.index + m[0].length;
  }
  if (at < line.length) out.push({ text: line.slice(at) });

  return out;
}

/** What HR wrote (`noteBody`, sop.js): a line with only links becomes cards, the rest is text. */
export function noteParts(note: string): NotePart[] {
  const out: NotePart[] = [];
  let lines: string[] = [];
  const end = () => {
    if (lines.join('').trim()) out.push({ kind: 'text', lines: lines.map(lineParts) });
    lines = [];
  };
  for (const line of note.split('\n')) {
    const links = linksIn(line);
    if (links.length && !line.replace(LINK, '').trim()) {
      end();
      out.push({ kind: 'cards', links });
    } else lines.push(line);
  }
  end();

  return out;
}

/** One line about a document: what HR wrote, without the lines that hold a link (`sopLine`). */
export const noteSummary = (note: string | null): string =>
  (note ?? '')
    .split('\n')
    .filter((l) => !linksIn(l).length)
    .join(' ')
    .trim();

/** For HR, in a template: the links of a document (`docLine`). */
export function docLine(title: string, note: string | null): string {
  const links = linksIn(note);
  const first = links[0];
  if (!first) return '';
  if (links.length > 1) return `${String(links.length)} links`;
  const name = linkTitle(first);

  return name === title ? linkHost(first) : name;
}
