import type { BalanceType, EmploymentType, LeaveRules } from '@repo/types';

import { sickCertText, sickFreeText } from './checks';

export interface RuleField {
  key: string;
  label: string;
  group: 'Full time' | 'Probation' | 'Intern' | 'Sick leave' | 'Limits';
  get: (r: LeaveRules) => number;
  set: (r: LeaveRules, v: number) => void;
  step: 0.5 | 1;
  /** Employment type the field affects; null = everyone. */
  employmentType: EmploymentType | null;
}

const entitlement = (t: BalanceType, label: string): RuleField => ({
  key: `ft${t}`,
  label,
  group: 'Full time',
  get: (r) => r.entitlement[t],
  set: (r, v) => (r.entitlement[t] = v),
  step: 0.5,
  employmentType: 'FULL_TIME',
});

const trial = (t: 'PROBATION' | 'INTERN', group: 'Probation' | 'Intern'): RuleField => ({
  key: `tr${t}`,
  label: 'Paid leave days',
  group,
  get: (r) => r.trial[t],
  set: (r, v) => (r.trial[t] = v),
  step: 0.5,
  employmentType: t,
});

/** RULE_FIELDS (rules.js:4-17). */
export const RULE_FIELDS: readonly RuleField[] = [
  entitlement('ANNUAL', 'Annual leave'),
  entitlement('CASUAL', 'Casual leave'),
  entitlement('SICK', 'Sick leave'),
  trial('PROBATION', 'Probation'),
  trial('INTERN', 'Intern'),
  {
    key: 'sickFree',
    label: 'Days in a row without approval',
    group: 'Sick leave',
    get: (r) => r.sickFree,
    set: (r, v) => (r.sickFree = v),
    step: 1,
    employmentType: null,
  },
  {
    key: 'sickCert',
    label: 'Medical certificate needed from',
    group: 'Sick leave',
    get: (r) => r.sickCert,
    set: (r, v) => (r.sickCert = v),
    step: 1,
    employmentType: null,
  },
  {
    key: 'nAnnual',
    label: 'Notice for annual leave',
    group: 'Limits',
    get: (r) => r.notice.ANNUAL,
    set: (r, v) => (r.notice.ANNUAL = v),
    step: 1,
    employmentType: 'FULL_TIME',
  },
  {
    key: 'nCasual',
    label: 'Notice for casual leave',
    group: 'Limits',
    get: (r) => r.notice.CASUAL,
    set: (r, v) => (r.notice.CASUAL = v),
    step: 1,
    employmentType: 'FULL_TIME',
  },
  {
    key: 'nWedding',
    label: 'Notice for wedding leave',
    group: 'Limits',
    get: (r) => r.notice.WEDDING,
    set: (r, v) => (r.notice.WEDDING = v),
    step: 1,
    employmentType: null,
  },
  {
    key: 'mAnnual',
    label: 'Annual leave at one time',
    group: 'Limits',
    get: (r) => r.maxAnnualAtOnce,
    set: (r, v) => (r.maxAnnualAtOnce = v),
    step: 1,
    employmentType: 'FULL_TIME',
  },
  {
    key: 'mMonth',
    label: 'Casual leave in a month',
    group: 'Limits',
    get: (r) => r.maxCasualPerMonth,
    set: (r, v) => (r.maxCasualPerMonth = v),
    step: 0.5,
    employmentType: 'FULL_TIME',
  },
  {
    key: 'mRow',
    label: 'Casual days in a row that need HR review',
    group: 'Limits',
    get: (r) => r.maxCasualInRow,
    set: (r, v) => (r.maxCasualInRow = v),
    step: 1,
    employmentType: null,
  },
];

/** ruleName (rules.js:16) */
export const ruleName = (f: RuleField): string =>
  f.group === 'Limits' ? f.label : `${f.group}: ${f.label.toLowerCase()}`;

/** Policy lines that follow from the rules (rules.js:19). */
export const ruleLines = (
  r: Pick<LeaveRules, 'sickFree' | 'sickCert'>,
  trialStaff: boolean,
  fin: string,
): string[] =>
  [
    sickFreeText(r.sickFree, trialStaff),
    sickCertText(r.sickCert),
    'Weekends and public holidays are not counted.',
    `A request outside these rules is not blocked. ${fin} reviews it.${trialStaff ? ' Days over your paid leave are normally without pay.' : ''}`,
  ].filter(Boolean);

/** goodToKnow (rules.js:20) */
export const goodToKnow = (
  rules: LeaveRules,
  notes: readonly string[],
  trialStaff: boolean,
  fin: string,
): string[] => [...ruleLines(rules, trialStaff, fin), ...notes];

export const MAX_NOTES = 10;
export const MAX_NOTE_LENGTH = 160;

/** rules.js:51-54: 0..365 and a multiple of the field's step. Keyed by field key. */
export function validateRules(rules: LeaveRules): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const f of RULE_FIELDS) {
    const n = f.get(rules);
    if (typeof n !== 'number' || !(n >= 0 && n <= 365) || n % f.step) {
      errors[f.key] =
        f.step === 1 ? 'Enter a whole number from 0 to 365.' : 'Enter 0 to 365, in half day steps.';
    }
  }
  return errors;
}

/** Notes trimmed, empty ones dropped. */
export const cleanNotes = (notes: readonly string[]): string[] =>
  notes.map((x) => x.trim()).filter(Boolean);

export interface RulesDiff {
  fields: { field: RuleField; before: number; after: number }[];
  gone: string[];
  added: string[];
  /** Notes differ in content or order. */
  notesChanged: boolean;
}

export function diffRules(
  old: LeaveRules,
  oldNotes: readonly string[],
  next: LeaveRules,
  nextNotes: readonly string[],
): RulesDiff {
  const notes = cleanNotes(nextNotes);

  return {
    fields: RULE_FIELDS.map((field) => ({
      field,
      before: field.get(old),
      after: field.get(next),
    })).filter((x) => x.before !== x.after),
    gone: oldNotes.filter((x) => !notes.includes(x)),
    added: notes.filter((x) => !oldNotes.includes(x)),
    notesChanged: notes.join('\n') !== oldNotes.join('\n'),
  };
}

export const hasChanges = (d: RulesDiff): boolean => d.fields.length > 0 || d.notesChanged;

/** Confirm text of "Save leave rules?" (rules.js:62). */
export function rulesConfirmText(d: RulesDiff): string {
  const said = [
    ...d.fields.map((x) => `${ruleName(x.field)}: ${String(x.before)} to ${String(x.after)}`),
    ...(d.gone.length || d.added.length ? ['Good to know notes change'] : []),
  ];

  return d.fields.length
    ? `${said.join('. ')}. Leave balances update now. Leave that is already decided does not change.`
    : 'The Good to know notes in the leave policy change for everyone.';
}

export interface RuleChangeLine {
  rule: string;
  before: string;
  after: string;
  employmentType: EmploymentType | null;
  isNote: boolean;
}

/**
 * Change-log rows in the order the prototype adds them (rules.js:66-68); the log shows the
 * newest first, so the last row here is shown on top.
 */
export const ruleChangeLines = (d: RulesDiff): RuleChangeLine[] => [
  ...d.fields.map((x) => ({
    rule: ruleName(x.field),
    before: String(x.before),
    after: String(x.after),
    employmentType: x.field.employmentType,
    isNote: false,
  })),
  ...Array.from({ length: Math.max(d.gone.length, d.added.length) }, (_, k) => ({
    rule: 'Good to know',
    before: d.gone[k] ?? 'None',
    after: d.added[k] ?? 'Removed',
    employmentType: null,
    isNote: true,
  })),
];
