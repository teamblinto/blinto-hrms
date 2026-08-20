import { describe, expect, it } from 'vitest';

import { toCsv } from './csv';

/** Strips the byte-order mark, so the assertions below read as the data they check. */
function body(csv: string): string[] {
  return csv.replace('﻿', '').trimEnd().split('\r\n');
}

describe('toCsv', () => {
  it('quotes every field, so a value can never be mistaken for a delimiter', () => {
    const [header, row] = body(toCsv(['Name', 'Days'], [['Ada', 2]]));

    expect(header).toBe('"Name","Days"');
    expect(row).toBe('"Ada","2"');
  });

  it('keeps a comma inside a value from becoming a new column', () => {
    const [, row] = body(toCsv(['Reason'], [['Family visit, urgent']]));

    // One field, not two: the quotes are what hold the row's shape.
    expect(row).toBe('"Family visit, urgent"');
    expect(row?.split('","')).toHaveLength(1);
  });

  it('doubles an embedded quote rather than ending the field early', () => {
    const [, row] = body(toCsv(['Note'], [['He said "fine"']]));

    expect(row).toBe('"He said ""fine"""');
  });

  it('keeps a newline inside a field instead of splitting the row', () => {
    expect(body(toCsv(['Note'], [['line one\nline two']]))).toHaveLength(2);
  });

  it('defuses a value a spreadsheet would treat as a formula', () => {
    // The CSV-injection case: `=`, `+`, `-`, and `@` open a formula in Excel and Sheets,
    // so a crafted leave reason could become something the reader is offered to execute.
    // A leading tab keeps the text readable while stopping the parse.
    for (const dangerous of ['=1+1', '+1', '-1', '@SUM(A1)']) {
      const [, row] = body(toCsv(['Reason'], [[dangerous]]));

      expect(row).toBe(`"\t${dangerous}"`);
    }
  });

  it('leaves a negative number readable despite the guard', () => {
    // A real cost of the rule above: `-2` arrives tab-prefixed. It still displays as -2
    // and still sums, because the spreadsheet trims leading whitespace when coercing.
    const [, row] = body(toCsv(['Adjustment'], [[-2]]));

    expect(row).toBe('"\t-2"');
  });

  it('writes a bare empty field for null and undefined, never the words', () => {
    // Unquoted rather than `""`: both read as empty, and a spreadsheet shows an empty
    // cell either way. What matters is that neither becomes the text "null".
    const [, row] = body(toCsv(['A', 'B'], [[null, undefined]]));

    expect(row).toBe(',');
  });

  it('starts with a byte-order mark so Excel decodes non-ASCII names correctly', () => {
    expect(toCsv(['Name'], [['মুক্তা']]).startsWith('﻿')).toBe(true);
  });

  it('emits CRLF line endings, as RFC 4180 specifies', () => {
    expect(toCsv(['A'], [['1']])).toBe('﻿"A"\r\n"1"\r\n');
  });
});
