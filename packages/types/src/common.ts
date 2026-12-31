export type IsoDate = string; // 'YYYY-MM-DD', a business date in the org timezone
export type IsoDateTime = string; // ISO-8601 instant
export type MonthKey = string; // 'YYYY-MM'
export type Minutes = number; // minutes since local midnight in the org timezone (510 = 8:30 AM)

export const ROLES = ['EMPLOYEE', 'HR', 'ADMIN', 'OWNER'] as const;
export type Role = (typeof ROLES)[number];
export const EMPLOYMENT_TYPES = ['FULL_TIME', 'PROBATION', 'INTERN'] as const;
export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number];

/** Everything a list row, avatar or picker needs about a person. */
export interface DepartmentRef {
  id: string;
  name: string;
}

export interface PersonRef {
  id: string;
  employeeCode: string; // 'BLT-####' (4+ digits), shown as "Employee ID"
  fullName: string;
  jobTitle: string | null;
  role: Role;
  employmentType: EmploymentType;
  trialEndsOn: IsoDate | null;
  departmentId: string | null;
  departmentName: string | null;
  avatarFileId: string | null; // GET /api/v1/files/:id ; null → initials avatar
  joinedOn: IsoDate;
  otherDepartments?: DepartmentRef[]; // besides the main one; left out when none
}

export interface ApiErrorResponse {
  statusCode: number;
  code: string;
  message: string;
  path: string;
  timestamp: string;
  requestId?: string;
  details?: Record<string, string[]>;
}

export interface OkResponse {
  ok: true;
}
