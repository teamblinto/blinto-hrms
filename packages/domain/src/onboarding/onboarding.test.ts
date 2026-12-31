import { describe, expect, it } from 'vitest';

import {
  birthDate,
  docLine,
  isBirthDate,
  isPhone,
  linkHost,
  linksIn,
  linkTitle,
  matchJob,
  mergeHrItems,
  noteParts,
  noteSummary,
  sameJob,
  samePhone,
  usedFor,
} from './index';

describe('employee information (info.js)', () => {
  it('accepts phone numbers with separators, 10 to 15 digits', () => {
    expect(['+880 1700 000001', '01700-000001', '(017) 0000 0001'].every(isPhone)).toBe(true);
    expect(['12345', 'call me', '+880 1700 0000 0000 0000 1', ''].some(isPhone)).toBe(false);
    expect(samePhone('+880 1700 000001', '01700000001')).toBe(true);
    expect(samePhone('+880 1700 000001', '+880 1800 000001')).toBe(false);
  });

  it('refuses days that do not exist and ages outside 15 to 79', () => {
    expect(birthDate(2000, 2, 29)).toEqual({ date: '2000-02-29' });
    expect(birthDate(2001, 2, 30)).toEqual({ error: "February 2001 doesn't have 30 days." });
    expect(isBirthDate('1995-04-08', '2027-01-04')).toBe(true);
    expect(isBirthDate('2012-01-01', '2027-01-04')).toBe(true);
    expect(isBirthDate('2013-01-01', '2027-01-04')).toBe(false);
    expect(isBirthDate('1995-02-30', '2027-01-04')).toBe(false);
    expect(isBirthDate('soon', '2027-01-04')).toBe(false);
  });
});

describe('links in instructions (sop.js)', () => {
  it('finds links without the punctuation after them', () => {
    expect(linksIn('Read https://a.co/x, then (https://b.co/y).')).toEqual([
      'https://a.co/x',
      'https://b.co/y',
    ]);
    expect(linksIn(null)).toEqual([]);
    expect(linksIn('javascript:alert(1)')).toEqual([]);
  });

  it('names a page from its address', () => {
    expect(linkTitle('https://sop.example.com/sop/leave-and-time-off-policy')).toBe(
      'Leave and Time Off Policy',
    );
    expect(linkTitle('https://docs.google.com/document/d/1AbC/edit')).toBe('Google document');
    expect(linkTitle('https://www.example.com/hr/nid-check.pdf?x=1')).toBe('NID Check');
    expect(linkTitle('https://www.example.com/p/8f14e45fceea167a')).toBe('example.com');
    expect(linkHost('https://www.example.com:8080/a')).toBe('example.com');
  });

  it('makes cards of lines with only links, and keeps the rest as text', () => {
    expect(noteParts('Our hours.\nhttps://a.co/x\nSee https://b.co/y too.')).toEqual([
      { kind: 'text', lines: [[{ text: 'Our hours.' }]] },
      { kind: 'cards', links: ['https://a.co/x'] },
      {
        kind: 'text',
        lines: [[{ text: 'See ' }, { link: 'https://b.co/y' }, { text: ' too.' }]],
      },
    ]);
    expect(noteSummary('Our hours.\nhttps://a.co/x')).toBe('Our hours.');
    expect(docLine('Office Hours', 'https://a.co/office-hours')).toBe('a.co');
    expect(docLine('Hours', 'https://a.co/office-hours')).toBe('Office Hours');
    expect(docLine('Both', 'https://a.co/x https://a.co/y')).toBe('2 links');
  });
});

describe('which checklist someone gets (matchJob)', () => {
  const list = [
    { id: 'all', departmentId: null, jobTitle: null },
    { id: 'dev', departmentId: 'dev', jobTitle: null },
    { id: 'qa', departmentId: null, jobTitle: 'QA Engineer' },
    { id: 'qa-dev', departmentId: 'dev', jobTitle: 'qa engineer' },
  ];
  const pick = (departmentId: string | null, jobTitle: string | null) =>
    matchJob(list, { departmentId, jobTitle })?.id;

  it('prefers title with department, then title, then department, then everyone', () => {
    expect(pick('dev', 'QA Engineer')).toBe('qa-dev');
    expect(pick('ops', ' qa engineer ')).toBe('qa');
    expect(pick('dev', 'Designer')).toBe('dev');
    expect(pick('ops', 'Designer')).toBe('all');
    expect(matchJob([], { departmentId: 'dev', jobTitle: 'x' })).toBeUndefined();
    expect(sameJob(list[2]!, { departmentId: null, jobTitle: 'QA ENGINEER' })).toBe(true);
  });

  it('says who a list is for', () => {
    expect(usedFor({ departmentName: null, jobTitle: null }, 1)).toBe('Everyone');
    expect(usedFor({ departmentName: null, jobTitle: null }, 2)).toBe('Everyone else');
    expect(usedFor({ departmentName: 'Sales', jobTitle: 'Agent' }, 2)).toBe('Agent, Sales');
  });
});

describe('HR checklist changes (hrPut)', () => {
  const at = new Date('2027-01-04T04:00:00Z');
  const row = (sourceItemId: string, title: string, done = false) => ({
    sourceItemId,
    title,
    phase: 0,
    doneAt: done ? at : null,
    doneById: done ? 'hr' : null,
  });

  it('keeps ticks by item or title, keeps ticked items the new list lacks, drops the rest', () => {
    const was = [
      row('1', 'Desk', true),
      row('2', 'Email', true),
      row('3', 'Badge', true),
      row('4', 'Tour'),
    ];
    const merged = mergeHrItems(was, [
      { id: '1', title: 'Desk and chair', phase: 1 },
      { id: '9', title: 'email', phase: 0 },
      { id: '10', title: 'Lunch', phase: 1 },
    ]);
    expect(merged.map((x) => [x.title, x.doneAt !== null])).toEqual([
      ['Desk and chair', true],
      ['email', true],
      ['Lunch', false],
      ['Badge', true],
    ]);
  });
});
