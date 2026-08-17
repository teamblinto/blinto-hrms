import avatarLarge from '@/assets/images/avatar-imran.png';
import avatarSmall from '@/assets/images/avatar-imran-sm.jpg';

import type {
  Announcement,
  CalendarEvent,
  CurrentUser,
  DirectoryEmployee,
  EmployeeLeaveCase,
  LeaveBalance,
  LeaveRequest,
  PayCycle,
  PayrollMetrics,
  PayrollRun,
  Paystub,
  Role,
  TeamLeaveRequest,
  TeamMetrics,
  TodayStatus,
  UpcomingEvent,
  WorkforceMember,
  WorkingDay,
} from './types';

/**
 * Static fixtures transcribed from the Figma frames. Values are deliberately
 * identical to the design so the implementation can be compared side by side.
 */

export const USERS: Record<Role, CurrentUser> = {
  admin: {
    avatarUrl: avatarLarge,
    department: 'Leadership',
    email: 'fazle.rabbi@blinto.co',
    employeeId: '#DFHK34921',
    id: 'u-admin',
    name: 'Fazle Rabbi',
    phone: '+880 1700 000003',
    role: 'admin',
    shiftStart: '08:30 am',
    title: 'Admin/CEO',
  },
  employee: {
    avatarUrl: avatarLarge,
    department: 'Design',
    email: 'imran.hossain@blinto.co',
    employeeId: '#DFHK34923',
    id: 'u-employee',
    name: 'Imran Hossain',
    phone: '+880 1700 000001',
    role: 'employee',
    shiftStart: '08:30 am',
    title: 'UI/UX Designer',
  },
  hr: {
    avatarUrl: avatarLarge,
    department: 'Human Resources',
    email: 'nothing.man@blinto.co',
    employeeId: '#DFHK34922',
    id: 'u-hr',
    name: 'Nothing Man',
    phone: '+880 1700 000002',
    role: 'hr',
    shiftStart: '08:30 am',
    title: 'UI/UX Designer',
  },
};

/**
 * The Figma frames repeat one placeholder row; a small roster keeps the tables
 * readable and makes sorting and pagination observable.
 */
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

export const LEAVE_BALANCES: LeaveBalance[] = [
  {
    accent: 'var(--color-leave-annual)',
    kind: 'annual',
    label: 'Annual Leave',
    total: 20,
    used: 12,
  },
  { accent: 'var(--color-leave-sick)', kind: 'sick', label: 'Sick Leave', total: 10, used: 8 },
  {
    accent: 'var(--color-leave-personal)',
    kind: 'personal',
    label: 'Personal Leave',
    total: 3,
    used: 1,
  },
];

export const LEAVE_TOTALS = { daysRemaining: 50, daysTaken: 19 };

export const TODAY_STATUS: TodayStatus = {
  active: true,
  checkInAt: '09:05 AM',
  checkOutAt: null,
  onTime: true,
  workingHours: '7h 23m',
};

export const WORKFORCE: WorkforceMember[] = [
  {
    detail: '08:45 AM',
    id: 'w-1',
    name: 'Abu Sayem',
    state: 'clocked-in',
    title: 'Backend Developer',
  },
  {
    detail: '08:45 AM',
    id: 'w-2',
    name: 'Jubaer Hossen Siam',
    state: 'clocked-in',
    title: 'Frontend Developer',
  },
  {
    detail: '08:45 AM',
    id: 'w-3',
    name: 'Abo Rayhan',
    state: 'clocked-in',
    title: 'Frontend Developer',
  },
  {
    avatarUrl: avatarSmall,
    detail: 'Annual Leave',
    id: 'w-4',
    name: 'Md Imran Hossain',
    state: 'on-leave',
    title: 'UI/UX Designer',
  },
  {
    detail: '09:12 AM',
    id: 'w-5',
    name: 'Yasin Arafat',
    state: 'clocked-in',
    title: 'Frontend Developer',
  },
  {
    detail: 'Sick Leave',
    id: 'w-6',
    name: 'Fatema Akter',
    state: 'on-leave',
    title: 'Frontend Developer',
  },
];

export const WORKFORCE_COUNTS = { onLeave: 2, present: 12 };

export const LAST_WORKING_DAYS: WorkingDay[] = (['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] as const).map(
  (weekday) => ({
    clockIn: '12:01:44 PM',
    clockOut: '12:01:44 PM',
    date: '2026-06-30',
    status: 'Present' as const,
    weekday,
  }),
);

const LEAVE_REQUEST_SEED: LeaveRequest[] = [
  {
    appliedOn: '2026-06-25',
    durationDays: 5,
    endDate: '2026-07-07',
    id: 'lr-1',
    kind: 'annual',
    label: 'Annual Leave',
    reason: 'Family vacation',
    startDate: '2026-07-01',
    status: 'approved',
  },
  {
    appliedOn: '2026-06-15',
    durationDays: 1,
    endDate: '2026-06-20',
    id: 'lr-2',
    kind: 'sick',
    label: 'Sick Leave',
    reason: 'Fever and rest advised',
    startDate: '2026-06-20',
    status: 'pending',
  },
  {
    appliedOn: '2026-05-25',
    durationDays: 3,
    endDate: '2026-06-15',
    id: 'lr-3',
    kind: 'personal',
    label: 'Compassionate',
    reason: 'Family emergency',
    startDate: '2026-06-12',
    status: 'rejected',
  },
];

/** The design's history table paginates over 12 entries; cycle the seed to fill it. */
export const LEAVE_REQUESTS: LeaveRequest[] = Array.from({ length: 12 }, (_, index) => {
  const seed = LEAVE_REQUEST_SEED[index % LEAVE_REQUEST_SEED.length]!;

  return { ...seed, id: `lr-${index + 1}` };
});

const TEAM_LEAVE_REASONS = [
  { kind: 'annual', label: 'Annual', reason: 'Family vacation' },
  { kind: 'sick', label: 'Sick', reason: 'Recovering from flu' },
  { kind: 'casual', label: 'Casual', reason: 'Home maintenance' },
  { kind: 'annual', label: 'Annual', reason: 'Wedding in the family' },
  { kind: 'compensatory', label: 'Compensatory', reason: 'Weekend release cover' },
] as const;

export const TEAM_LEAVE_REQUESTS: TeamLeaveRequest[] = TEAM_LEAVE_REASONS.map((entry, index) => {
  const person = ROSTER[index % ROSTER.length]!;

  return {
    durationDays: 5,
    employee: { id: `tlr-${index}`, name: person.name, title: person.title },
    endDate: '2026-10-16',
    id: `tlr-${index}`,
    kind: entry.kind,
    label: entry.label,
    reason: entry.reason,
    startDate: '2026-10-12',
  };
});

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

export const CALENDAR_EVENTS: CalendarEvent[] = [
  { date: '2026-06-10', id: 'ce-1', kind: 'sick-leave', title: 'Imran (Sick Leave)' },
  {
    date: '2026-06-12',
    description:
      'Quarterly business review and roadmap update with the executive team. Attendance is required for all departments. A calendar invite has been sent to your primary inbox.',
    endTime: '11:30 AM',
    id: 'ce-2',
    kind: 'company-event',
    location: 'Virtual via Microsoft Teams (Link attached)',
    startTime: '10:00 AM',
    title: "Sarah's 5th Anniv.",
    visibility: 'All Departments',
  },
  { date: '2026-06-14', id: 'ce-3', kind: 'company-event', title: 'Team Growth plan' },
  { date: '2026-06-16', id: 'ce-4', kind: 'annual-leave', title: 'Elena (Annual)' },
  { date: '2026-06-16', id: 'ce-5', kind: 'annual-leave', title: 'David (Annual)' },
  { date: '2026-06-20', id: 'ce-6', kind: 'public-holiday', title: 'Public Holiday' },
  { date: '2026-06-25', id: 'ce-7', kind: 'company-event', title: 'Strategy Meeting' },
];

/** The frame that opens the details dialog uses this richer record. */
export const FEATURED_EVENT: CalendarEvent = {
  date: '2023-10-14',
  description:
    'Quarterly business review and roadmap update with the executive team. Attendance is required for all departments. A calendar invite has been sent to your primary inbox.',
  endTime: '11:30 AM',
  id: 'ce-featured',
  kind: 'company-event',
  location: 'Virtual via Microsoft Teams (Link attached)',
  startTime: '10:00 AM',
  title: 'Q3 Company Town Hall',
  visibility: 'All Departments',
};

export const UPCOMING_EVENTS: UpcomingEvent[] = Array.from({ length: 3 }, (_, index) => ({
  date: '2026-10-12',
  description:
    "Join us in celebrating Rafsan's 5 years with the Strategy team. Cake in the breakroom at 2 PM.",
  id: `ue-${index}`,
  title: "Rafsan's 3rd Work Anniversary",
}));

export const ANNOUNCEMENTS: Announcement[] = Array.from({ length: 24 }, (_, index) => ({
  audience: 'All Employees',
  id: `an-${index}`,
  publishedAt: '2026-08-12T09:00:00',
  status: 'live' as const,
  subject: 'Q3 Company Performance & Looking Ahead',
  summary: 'A brief overview of our achievements this quarter and goals for Q4.',
}));

export const DIRECTORY: DirectoryEmployee[] = Array.from({ length: 24 }, (_, index) => {
  const person = ROSTER[index % ROSTER.length]!;

  return {
    active: true,
    department: person.department,
    employeeId: `#DFHK349${String(index).padStart(2, '0')}`,
    id: `de-${index}`,
    name: person.name,
    role: person.role,
    title: person.title,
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

export const TEAM_METRICS: TeamMetrics = { headCount: 15, pendingLeaves: 4, presentToday: 12 };

export const LEAVE_TYPE_OPTIONS = [
  { label: 'Annual Leave', value: 'annual' },
  { label: 'Sick Leave', value: 'sick' },
  { label: 'Casual Leave', value: 'casual' },
  { label: 'Compensatory Leave', value: 'compensatory' },
  { label: 'Maternity Leave', value: 'maternity' },
];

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

export const ANNOUNCEMENT_CATEGORY_OPTIONS = [
  { label: 'General Announcement', value: 'general' },
  { label: 'Policy Update', value: 'policy' },
  { label: 'Event', value: 'event' },
  { label: 'Urgent Notice', value: 'urgent' },
];

export const EVENT_TYPE_OPTIONS = [
  { label: 'Annual Leave', value: 'annual-leave' },
  { label: 'Sick Leave', value: 'sick-leave' },
  { label: 'Company Event', value: 'company-event' },
  { label: 'Public Holiday', value: 'public-holiday' },
];

export const ADJUSTMENT_TYPE_OPTIONS = [
  { label: 'Bonus', value: 'bonus' },
  { label: 'Deduction', value: 'deduction' },
  { label: 'Overtime', value: 'overtime' },
  { label: 'Reimbursement', value: 'reimbursement' },
];
