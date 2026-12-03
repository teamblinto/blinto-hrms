import type { IsoDate } from '@repo/types';
import type { DataSource } from 'typeorm';

import { instantAt } from '../../src/common/time/business-date';
import { makeAttendanceRecord } from '../support';

const pad = (n: number): string => String(n).padStart(2, '0');

/** "HH:MM" for minutes since midnight. */
export const hhmm = (m: number): string => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;

/** A record with Dhaka wall-clock minutes; `out` null = no clock-out. */
export function clockDay(
  dataSource: DataSource,
  userId: string,
  date: IsoDate,
  inMinute: number,
  outMinute: number | null = 1020,
) {
  return makeAttendanceRecord(dataSource, {
    userId,
    attendanceDate: date,
    clockInAt: instantAt(date, hhmm(inMinute), 'Asia/Dhaka'),
    clockOutAt: outMinute === null ? null : instantAt(date, hhmm(outMinute), 'Asia/Dhaka'),
    clockInSource: 'WEB',
    clockOutSource: outMinute === null ? null : 'WEB',
  });
}

/** PDF bytes the files module accepts. */
export const PDF = Buffer.from('%PDF-1.7\n%fictional test document\n');
