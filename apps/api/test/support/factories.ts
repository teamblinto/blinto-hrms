import type { EmploymentType, IsoDate, LeaveStatus, LeaveType, Role } from '@repo/types';
import argon2 from 'argon2';
import { randomBytes } from 'node:crypto';
import type { DataSource } from 'typeorm';

import { nextEmployeeCode } from '../../src/database/employee-code';
import {
  AttendanceRecordEntity,
  DepartmentEntity,
  LeaveRequestEntity,
  OfficeTimeVersionEntity,
  UserEntity,
  type UserStatus,
} from '../../src/database/entities';

/** Satisfies `PASSWORD_RULE`. Fixtures are fictional people with `@example.test` emails. */
export const TEST_PASSWORD = 'Test-password-1';

let passwordHash: Promise<string> | undefined;
const hashOnce = (): Promise<string> =>
  (passwordHash ??= argon2.hash(TEST_PASSWORD, {
    type: argon2.argon2id,
    memoryCost: 8192,
    timeCost: 2,
  }));

let sequence = 0;
const unique = (): string => `${String((sequence += 1))}${randomBytes(2).toString('hex')}`;

export async function makeDepartment(
  dataSource: DataSource,
  values: Partial<DepartmentEntity> = {},
): Promise<DepartmentEntity> {
  const repository = dataSource.getRepository(DepartmentEntity);

  return repository.save(repository.create({ name: `Department ${unique()}`, ...values }));
}

export interface UserValues {
  role?: Role;
  status?: UserStatus;
  employmentType?: EmploymentType;
  departmentId?: string | null;
  joinedOn?: IsoDate;
  trialEndsOn?: IsoDate | null;
  isSystemAccount?: boolean;
  firstName?: string;
  lastName?: string;
  email?: string;
  /** null = Google-only account. */
  password?: string | null;
  mustChangePassword?: boolean;
}

export async function makeUser(
  dataSource: DataSource,
  values: UserValues = {},
): Promise<UserEntity> {
  const id = unique();
  const employmentType = values.employmentType ?? 'FULL_TIME';
  const joinedOn = values.joinedOn ?? '2025-01-06';
  const password = values.password === undefined ? TEST_PASSWORD : values.password;
  const repository = dataSource.getRepository(UserEntity);

  const saved = await repository.save(
    repository.create({
      employeeCode: await nextEmployeeCode(dataSource.manager),
      email: values.email ?? `person.${id}@example.test`,
      firstName: values.firstName ?? 'Test',
      lastName: values.lastName ?? `Person ${id}`,
      role: values.role ?? 'EMPLOYEE',
      status: values.status ?? 'ACTIVE',
      isSystemAccount: values.isSystemAccount ?? false,
      employmentType,
      employmentTypeSince: joinedOn,
      trialEndsOn:
        values.trialEndsOn !== undefined
          ? values.trialEndsOn
          : employmentType === 'FULL_TIME'
            ? null
            : '2025-04-05',
      joinedOn,
      departmentId: values.departmentId ?? null,
      passwordHash:
        password === null
          ? null
          : password === TEST_PASSWORD
            ? await hashOnce()
            : await argon2.hash(password),
      mustChangePassword: values.mustChangePassword ?? false,
    }),
  );

  return repository.findOneOrFail({ where: { id: saved.id }, relations: { department: true } });
}

/** Makes `userId` the lead of `departmentId` (the person should be a member of it). */
export async function setLead(
  dataSource: DataSource,
  departmentId: string,
  userId: string | null,
): Promise<void> {
  await dataSource
    .getRepository(DepartmentEntity)
    .update({ id: departmentId }, { leadUserId: userId });
}

export async function makeOfficeTime(
  dataSource: DataSource,
  values: Partial<OfficeTimeVersionEntity> & { effectiveFrom: IsoDate },
): Promise<OfficeTimeVersionEntity> {
  const repository = dataSource.getRepository(OfficeTimeVersionEntity);

  return repository.save(
    repository.create({
      startMinute: 510,
      endMinute: 1020,
      breakStartMinute: 780,
      breakEndMinute: 855,
      graceMinutes: 15,
      latestArrivalMinute: 570,
      monthlyLateLimit: 2,
      ...values,
    }),
  );
}

export async function makeLeaveRequest(
  dataSource: DataSource,
  values: Partial<LeaveRequestEntity> & { userId: string; startDate: IsoDate },
): Promise<LeaveRequestEntity> {
  const repository = dataSource.getRepository(LeaveRequestEntity);
  const status: LeaveStatus = values.status ?? 'PENDING_FINAL';
  const leaveType: LeaveType = values.leaveType ?? 'ANNUAL';

  return repository.save(
    repository.create({
      endDate: values.startDate,
      leaveYear: Number(values.startDate.slice(0, 4)),
      requestedDays: 1,
      reason: 'Family matters',
      appliedOn: status === 'DRAFT' ? null : values.startDate,
      ...values,
      status,
      leaveType,
    }),
  );
}

export async function makeAttendanceRecord(
  dataSource: DataSource,
  values: Partial<AttendanceRecordEntity> & { userId: string; attendanceDate: IsoDate },
): Promise<AttendanceRecordEntity> {
  const repository = dataSource.getRepository(AttendanceRecordEntity);

  return repository.save(repository.create(values));
}
