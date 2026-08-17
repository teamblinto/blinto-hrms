/**
 * Domain shapes for the HRMS screens. Everything the UI renders flows through
 * these types, so swapping the mock repository for real endpoints later only
 * requires a new implementation of `src/data/repository.ts`.
 */

export type Role = 'employee' | 'hr' | 'admin';

export type AttendanceState = 'clocked-in' | 'on-leave';

export type LeaveKind = 'annual' | 'sick' | 'personal' | 'casual' | 'compensatory' | 'maternity';

export type RequestStatus = 'approved' | 'pending' | 'rejected';

export type PayrollStatus = 'approved' | 'pending' | 'on-hold';

export type CalendarEventKind = 'annual-leave' | 'sick-leave' | 'company-event' | 'public-holiday';

export interface Person {
  id: string;
  name: string;
  title: string;
  /** Absent when the design falls back to an initials avatar. */
  avatarUrl?: string;
}

export interface CurrentUser extends Person {
  role: Role;
  employeeId: string;
  email: string;
  phone: string;
  department: string;
  shiftStart: string;
}

export interface LeaveBalance {
  kind: LeaveKind;
  label: string;
  used: number;
  total: number;
  /** CSS colour token for the progress bar fill. */
  accent: string;
}

export interface WorkforceMember extends Person {
  state: AttendanceState;
  /** Clock-in time for present staff, leave label for absentees. */
  detail: string;
}

export interface WorkingDay {
  weekday: string;
  date: string;
  clockIn: string;
  clockOut: string;
  status: 'Present' | 'Absent' | 'Leave';
}

export interface TodayStatus {
  workingHours: string;
  active: boolean;
  checkInAt: string | null;
  checkOutAt: string | null;
  onTime: boolean;
}

export interface LeaveRequest {
  id: string;
  kind: LeaveKind;
  label: string;
  durationDays: number;
  startDate: string;
  endDate: string;
  appliedOn: string;
  status: RequestStatus;
  reason: string;
}

export interface TeamLeaveRequest {
  id: string;
  employee: Person;
  kind: LeaveKind;
  label: string;
  reason: string;
  durationDays: number;
  startDate: string;
  endDate: string;
}

export interface Paystub {
  id: string;
  payDate: string;
  periodStart: string;
  periodEnd: string;
  grossPay: number;
  netPay: number;
}

export interface PayrollLine {
  label: string;
  amount: number;
}

export interface PayCycle {
  periodStart: string;
  periodEnd: string;
  earnings: PayrollLine[];
  deductions: PayrollLine[];
  grossEarnings: number;
  netPay: number;
}

export interface PayrollRun {
  id: string;
  employee: Person;
  periodStart: string;
  periodEnd: string;
  baseSalary: number;
  overtime: number;
  deductions: number;
  netPay: number;
  status: PayrollStatus;
}

export interface CalendarEvent {
  id: string;
  title: string;
  date: string;
  endDate?: string;
  kind: CalendarEventKind;
  startTime?: string;
  endTime?: string;
  location?: string;
  visibility?: string;
  description?: string;
}

export interface UpcomingEvent {
  id: string;
  title: string;
  date: string;
  description: string;
}

export interface Announcement {
  id: string;
  subject: string;
  summary: string;
  audience: string;
  publishedAt: string;
  status: 'live' | 'scheduled' | 'draft';
}

export interface DirectoryEmployee extends Person {
  role: string;
  department: string;
  employeeId: string;
  active: boolean;
}

export interface LeaveSummaryEntry {
  label: string;
  remaining: number;
  total: number;
  used: number;
}

export interface EmployeeLeaveCase {
  employee: DirectoryEmployee;
  request: {
    startDate: string;
    endDate: string;
    durationDays: number;
    reason: string;
  };
  approver: Person & { status: 'waiting' | 'approved' | 'rejected' };
  summary: LeaveSummaryEntry[];
}

export interface TeamMetrics {
  headCount: number;
  presentToday: number;
  pendingLeaves: number;
}

export interface PayrollMetrics {
  nextPayDate: string;
  totalMonthlyPayroll: number;
  headCount: number;
}
