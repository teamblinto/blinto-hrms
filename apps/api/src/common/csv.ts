/**
 * Building CSV that spreadsheets actually open correctly.
 *
 * Small enough to write by hand, and hand-written on purpose: the whole job is three
 * escaping rules, and a dependency would be more surface than the problem deserves.
 */

/**
 * Quotes a single value.
 *
 * Three separate hazards, all of which corrupt a file rather than fail loudly:
 *
 * - A comma, quote, or newline inside a value has to be quoted, or the row silently gains
 *   a column and every later column shifts.
 * - A doubled quote is how a literal quote is escaped inside a quoted value.
 * - A value opening with `=`, `+`, `-`, or `@` is read by Excel and Sheets as a *formula*.
 *   That is the CSV-injection problem: a name entered as `=cmd|...` becomes something the
 *   spreadsheet may offer to execute. Prefixing a tab keeps the text intact on screen
 *   while stopping the parse dead.
 */
function escape(value: string | number | null | undefined): string {
  if (value === null || value === undefined) {
    return '';
  }

  const text = String(value);
  // A value already opening with a tab is already text to a spreadsheet, so it needs no
  // second one -- see `asText`, which is the other reason a value arrives here tabbed.
  const guarded = /^[=+\-@\r]/.test(text) ? `\t${text}` : text;

  return `"${guarded.replaceAll('"', '""')}"`;
}

/**
 * Marks a value as text, so a spreadsheet shows it rather than interpreting it.
 *
 * This exists for one specific failure. Excel reads `2026-09-01` as a date, renders it in
 * the reader's own locale -- `01/09/2026`, ten characters -- and its default column is 8.43
 * characters wide. A date too wide for its column is not truncated or wrapped: it is
 * replaced by `#####`, and the reader sees a row of hashes where a date should be. Text is
 * exempt, because text too wide for a column simply spills into the next one or clips.
 *
 * The tab is the same mechanism {@link escape} uses against formula injection, and it is
 * invisible in the cell. The cost is real and worth stating: the value is text now, so a
 * spreadsheet will not do date arithmetic on it. Sorting still works, because an ISO date
 * sorts identically as text and as a date, and sorting is what these columns are for.
 */
export function asText(value: string): string {
  return `\t${value}`;
}

/**
 * A whole file: header row plus data rows.
 *
 * CRLF line endings because that is what RFC 4180 specifies and what Excel on Windows
 * expects; anything reading CSV at all copes with them.
 *
 * The leading byte-order mark matters more than it looks: without it Excel decodes the
 * file as the system codepage, and every non-ASCII name -- which here means most of
 * them -- arrives mangled.
 */
export function toCsv(
  headers: readonly string[],
  rows: readonly (readonly (string | number | null | undefined)[])[],
): string {
  const lines = [headers.map(escape).join(','), ...rows.map((row) => row.map(escape).join(','))];

  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

/**
 * How many rows an export may contain.
 *
 * Deliberately finite. An export builds the whole file in memory before sending it, so an
 * unbounded one is a way to exhaust the process; thirty employees will not reach this in
 * years of leave or attendance.
 */
export const EXPORT_ROW_LIMIT = 5_000;

/**
 * Names the file from whatever identifies the export.
 *
 * The caller supplies the distinguishing part -- a date range where there is one, today's
 * date where there is not -- so a folder of exports stays sortable and a second download
 * does not silently overwrite the first. Stamping a date in here as well would produce
 * `attendance-2026-08-01-to-2026-08-31-2026-08-19.csv`, which says the same thing twice.
 */
export function csvFilename(name: string): string {
  return `${name}.csv`;
}

/** Today as `YYYY-MM-DD`, for exports with no range of their own to name them by. */
export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Marks a response as a CSV download.
 *
 * `attachment` is the part that matters: without it the browser renders the text in a tab
 * instead of saving it.
 */
export function setCsvHeaders(response: CsvResponse, filename: string): void {
  response.setHeader('Content-Type', 'text/csv; charset=utf-8');
  response.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
}

/** The one method of `express.Response` this module needs, kept free of the import. */
export interface CsvResponse {
  setHeader: (name: string, value: string) => unknown;
}
