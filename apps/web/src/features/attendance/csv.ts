import type { AttendanceExport } from '@repo/types';

const HEADER = [
  'Employee',
  'Employee ID',
  'Department',
  'Date',
  'Clock in',
  'Clock out',
  'Worked',
  'Result',
];

/** Quoted; a value that a spreadsheet would run as a formula gets a leading apostrophe. */
const cell = (v: string): string =>
  `"${(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`;

/** `attendanceCsv` (attendance.js). */
export const toCsv = (data: AttendanceExport): string =>
  [HEADER, ...data.rows].map((r) => r.map(cell).join(',')).join('\r\n');

export function downloadCsv(data: AttendanceExport): void {
  // The byte order mark makes Excel read names with accents correctly.
  const url = URL.createObjectURL(new Blob(['\uFEFF', toCsv(data)], { type: 'text/csv' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `blinto-attendance-${data.month}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}
