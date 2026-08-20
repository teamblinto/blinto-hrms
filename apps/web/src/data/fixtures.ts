import type {
  EmployeeLeaveCase,
  PayCycle,
  PayrollMetrics,
  PayrollRun,
  Paystub,
} from './types';

/**
 * Sample data for the screens that have no backend yet.
 *
 * Everything the API now serves -- the dashboard, workforce, leave, attendance, calendar,
 * and announcements -- was removed from here as it was wired up. What remains is payroll,
 * the employee leave case study, and the static option lists the forms select from.
 */

export const PAYSTUBS: Paystub[] = [
  {
    grossPay: 29_000,
    id: 'ps-1',
    netPay: 28_000,
    payDate: '2026-05-30',
    periodEnd: '2026-05-30',
    periodStart: '2026-05-01',
  },
  {
    grossPay: 29_000,
    id: 'ps-2',
    netPay: 28_000,
    payDate: '2026-06-30',
    periodEnd: '2026-06-30',
    periodStart: '2026-06-01',
  },
  {
    grossPay: 29_000,
    id: 'ps-3',
    netPay: 28_000,
    payDate: '2026-07-30',
    periodEnd: '2026-07-30',
    periodStart: '2026-07-01',
  },
  {
    grossPay: 29_000,
    id: 'ps-4',
    netPay: 28_000,
    payDate: '2026-07-30',
    periodEnd: '2026-07-30',
    periodStart: '2026-07-01',
  },
  {
    grossPay: 29_000,
    id: 'ps-5',
    netPay: 28_000,
    payDate: '2026-07-30',
    periodEnd: '2026-07-30',
    periodStart: '2026-07-01',
  },
];

export const PAY_CYCLE: PayCycle = {
  deductions: [{ amount: 1_000, label: 'Food' }],
  earnings: [
    { amount: 25_000, label: 'Base Salary' },
    { amount: 2_000, label: 'Performance Bonus' },
    { amount: 2_000, label: 'Overtime Pay' },
  ],
  grossEarnings: 29_000,
  netPay: 28_000,
  periodEnd: '2026-07-30',
  periodStart: '2026-07-01',
};

export const SELF_PAYROLL_SUMMARY = {
  appraisalDate: '01 JAN 2027',
  appraisalNote: 'Depends On KPI',
  daysUntilPayDate: 12,
  nextPayDate: '2023-10-31',
  overtimeHours: 0,
  projectedNetPay: 29_000,
};

export const PAYROLL_METRICS: PayrollMetrics = {
  headCount: 15,
  nextPayDate: '2023-10-31',
  totalMonthlyPayroll: 29_000,
};

/** Sample people, still used by the payroll screens that have no backend yet. */
const ROSTER = [
  {
    department: 'Engineering',
    name: 'Abu Sayem',
    role: 'Software Engineer',
    title: 'Senior Developer',
  },
  {
    department: 'Engineering',
    name: 'Jubaer Hossen Siam',
    role: 'Frontend Developer',
    title: 'Frontend Developer',
  },
  {
    department: 'Engineering',
    name: 'Abo Rayhan',
    role: 'Frontend Developer',
    title: 'Frontend Developer',
  },
  {
    department: 'Design',
    name: 'Md Imran Hossain',
    role: 'UI/UX Designer',
    title: 'UI/UX Designer',
  },
  {
    department: 'Engineering',
    name: 'Yasin Arafat',
    role: 'Backend Developer',
    title: 'Backend Developer',
  },
  {
    department: 'Design',
    name: 'Fatema Akter',
    role: 'Product Designer',
    title: 'Product Designer',
  },
  {
    department: 'Human Resources',
    name: 'Abrar Mahmud',
    role: 'Human Resources',
    title: 'HR Generalist',
  },
  {
    department: 'Leadership',
    name: 'Rafsan Kabir',
    role: 'Engineering Manager',
    title: 'Team Lead',
  },
] as const;

const PAYROLL_STATUSES = [
  'approved',
  'approved',
  'approved',
  'approved',
  'pending',
  'on-hold',
  'approved',
] as const;

export const PAYROLL_RUNS: PayrollRun[] = Array.from({ length: 24 }, (_, index) => {
  const person = ROSTER[index % ROSTER.length]!;

  return {
    baseSalary: 29_000,
    deductions: 1_000,
    employee: { id: `pr-${index}`, name: person.name, title: person.title },
    id: `pr-${index}`,
    netPay: 28_000,
    overtime: 0,
    periodEnd: '2026-05-30',
    periodStart: '2026-05-01',
    status: PAYROLL_STATUSES[index % PAYROLL_STATUSES.length]!,
  };
});

export const EMPLOYEE_LEAVE_CASE: EmployeeLeaveCase = {
  approver: {
    id: 'ap-1',
    name: 'Abrar Mahmud',
    status: 'waiting',
    title: 'Human Resources',
  },
  employee: {
    active: true,
    department: 'Developer',
    employeeId: '#DFHK34923',
    id: 'de-0',
    name: 'Abu Sayem',
    role: 'Software Engineer',
    title: 'Software Engineer',
  },
  request: {
    durationDays: 5,
    endDate: '2025-01-07',
    reason: '“I need to take leave due to a personal matter that requires my attention.”',
    startDate: '2025-01-01',
  },
  summary: [
    { label: 'Annual leave', remaining: 13, total: 15, used: 2 },
    { label: 'Sick leave', remaining: 13, total: 15, used: 2 },
    { label: 'Casual leave', remaining: 13, total: 15, used: 2 },
    { label: 'Compensatory leave', remaining: 13, total: 15, used: 2 },
    { label: 'Maternity leave', remaining: 13, total: 15, used: 2 },
  ],
};

export const DEPARTMENT_OPTIONS = [
  { label: 'All Departments', value: 'all' },
  { label: 'Engineering', value: 'engineering' },
  { label: 'Design', value: 'design' },
  { label: 'Human Resources', value: 'hr' },
  { label: 'Leadership', value: 'leadership' },
];

export const ROLE_OPTIONS = [
  { label: 'Software Engineer', value: 'software-engineer' },
  { label: 'Frontend Developer', value: 'frontend-developer' },
  { label: 'Backend Developer', value: 'backend-developer' },
  { label: 'UI/UX Designer', value: 'ui-ux-designer' },
  { label: 'Human Resources', value: 'human-resources' },
];

/** Values are the API's `AnnouncementCategory` enum, so no translation is needed. */
export const ANNOUNCEMENT_CATEGORY_OPTIONS = [
  { label: 'General Announcement', value: 'GENERAL' },
  { label: 'Policy Update', value: 'POLICY' },
  { label: 'Event', value: 'EVENT' },
  { label: 'Urgent Notice', value: 'URGENT' },
];

export const ADJUSTMENT_TYPE_OPTIONS = [
  { label: 'Bonus', value: 'bonus' },
  { label: 'Deduction', value: 'deduction' },
  { label: 'Overtime', value: 'overtime' },
  { label: 'Reimbursement', value: 'reimbursement' },
];
