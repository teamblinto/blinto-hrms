import 'dotenv/config';

import { addDays, isOff, workingDays } from '@repo/domain';
import { type EmploymentType, type LeaveStatus, PASSWORD_RULE, type Role } from '@repo/types';
import argon2 from 'argon2';
import type { EntityManager } from 'typeorm';

import { businessDate, instantAt } from '../common/time/business-date';
import { startChecklist } from '../modules/onboarding/start';
import { dataSource } from './data-source';
import { nextEmployeeCode } from './employee-code';
import {
  AttendanceRecordEntity,
  DepartmentEntity,
  EmployeeInformationEntity,
  HolidayEntity,
  LeaveRequestEntity,
  OrganizationSettingsEntity,
  UserEntity,
} from './entities';

const TZ = 'Asia/Dhaka';

interface Person {
  key: string;
  first: string;
  role: Role;
  type: EmploymentType;
  department: string;
  joinedDaysAgo: number;
  /** Their first day: the HRMS opens after their information and the SOPs. */
  firstDay?: 'NEW' | 'SENT';
}

/** Fictional people only (SPEC §9.1). Emails are `<first>.person@example.test`. */
const PEOPLE: Person[] = [
  {
    key: 'owner',
    first: 'Owner',
    role: 'OWNER',
    type: 'FULL_TIME',
    department: 'Leadership',
    joinedDaysAgo: 900,
  },
  {
    key: 'admin',
    first: 'Admin',
    role: 'ADMIN',
    type: 'FULL_TIME',
    department: 'Leadership',
    joinedDaysAgo: 800,
  },
  {
    key: 'hr',
    first: 'HR',
    role: 'HR',
    type: 'FULL_TIME',
    department: 'People',
    joinedDaysAgo: 700,
  },
  {
    key: 'lead',
    first: 'Lead',
    role: 'EMPLOYEE',
    type: 'FULL_TIME',
    department: 'Design',
    joinedDaysAgo: 600,
  },
  {
    key: 'employee',
    first: 'Employee',
    role: 'EMPLOYEE',
    type: 'FULL_TIME',
    department: 'Design',
    joinedDaysAgo: 500,
  },
  {
    key: 'probation',
    first: 'Probation',
    role: 'EMPLOYEE',
    type: 'PROBATION',
    department: 'Engineering',
    joinedDaysAgo: 30,
  },
  {
    key: 'intern',
    first: 'Intern',
    role: 'EMPLOYEE',
    type: 'INTERN',
    department: 'Engineering',
    joinedDaysAgo: 60,
  },
  {
    key: 'designer',
    first: 'Designer',
    role: 'EMPLOYEE',
    type: 'FULL_TIME',
    department: 'Design',
    joinedDaysAgo: 400,
  },
  {
    key: 'engineer',
    first: 'Engineer',
    role: 'EMPLOYEE',
    type: 'FULL_TIME',
    department: 'Engineering',
    joinedDaysAgo: 300,
  },
  {
    key: 'analyst',
    first: 'Analyst',
    role: 'EMPLOYEE',
    type: 'FULL_TIME',
    department: 'People',
    joinedDaysAgo: 200,
  },
  {
    key: 'newcomer',
    first: 'Newcomer',
    role: 'EMPLOYEE',
    type: 'PROBATION',
    department: 'Design',
    joinedDaysAgo: 0,
    firstDay: 'NEW',
  },
  {
    key: 'starter',
    first: 'Starter',
    role: 'EMPLOYEE',
    type: 'PROBATION',
    department: 'Engineering',
    joinedDaysAgo: 0,
    firstDay: 'SENT',
  },
];

/** Clock-in "HH:MM" per day offset: mostly on time, some grace, some late, one very late. */
const ARRIVALS = [
  '08:24',
  '08:31',
  '08:42',
  '08:28',
  '08:52',
  '08:20',
  '09:41',
  '08:35',
  '08:27',
  '08:30',
];

async function seedDemo(manager: EntityManager, password: string): Promise<void> {
  if ((await manager.getRepository(UserEntity).count()) > 0) {
    throw new Error('seed-demo needs an empty users table (run it on a fresh database).');
  }

  const settings = manager.getRepository(OrganizationSettingsEntity);
  if ((await settings.count()) === 0) {
    await settings.save(settings.create({ organizationName: 'Blinto', timezone: TZ }));
  }

  const today = businessDate(TZ);
  const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
  const departments = new Map<string, DepartmentEntity>();

  for (const name of ['Design', 'Engineering', 'People', 'Leadership']) {
    departments.set(name, await manager.getRepository(DepartmentEntity).save({ name }));
  }

  const users = new Map<string, UserEntity>();
  for (const person of PEOPLE) {
    const joinedOn = addDays(today, -person.joinedDaysAgo);
    users.set(
      person.key,
      await manager.getRepository(UserEntity).save(
        manager.getRepository(UserEntity).create({
          employeeCode: await nextEmployeeCode(manager),
          email: `${person.first.toLowerCase()}.person@example.test`,
          firstName: person.first,
          lastName: 'Person',
          role: person.role,
          employmentType: person.type,
          employmentTypeSince: joinedOn,
          trialEndsOn: person.type === 'FULL_TIME' ? null : addDays(joinedOn, 90),
          joinedOn,
          jobTitle: `${person.department} team member`,
          departmentId: departments.get(person.department)?.id ?? null,
          passwordHash,
          firstDayLock: !!person.firstDay,
        }),
      ),
    );
  }

  const user = (key: string): UserEntity => {
    const found = users.get(key);
    if (!found) throw new Error(`Unknown demo person ${key}`);
    return found;
  };

  await manager
    .getRepository(DepartmentEntity)
    .update({ id: departments.get('Design')?.id }, { leadUserId: user('lead').id });

  // New employees: one has to fill in the information, one sent it and still reads the SOPs.
  const nextWork = (date: string) => {
    let d = date;
    while (isOff(d, new Set())) d = addDays(d, 1);
    return Promise.resolve(d);
  };
  for (const { key, firstDay } of PEOPLE) {
    if (!firstDay) continue;
    await startChecklist(
      manager,
      user(key),
      { templateId: null, hrChecklistId: null },
      user('hr').id,
      nextWork,
    );
    if (firstDay === 'SENT')
      await manager.getRepository(EmployeeInformationEntity).insert({
        userId: user(key).id,
        bloodGroup: 'B+',
        birthDate: '1998-04-08',
        address: 'House 4, Road 2, Dhanmondi, Dhaka',
        emergencyPhone: '+880 1800 000001',
        relation: 'Mother',
        status: 'CHECK',
        submissions: 1,
        filledAt: new Date(),
        sentAt: new Date(),
      });
  }

  await manager.getRepository(HolidayEntity).save([
    { name: 'Demo Holiday', holidayDate: addDays(today, 7) },
    { name: 'Past Demo Holiday', holidayDate: addDays(today, -40) },
  ]);

  // Attendance for the last 10 working days (today excluded), for everyone joined by then.
  const holidays = new Set([addDays(today, -40)]);
  const days = workingDays(addDays(today, -20), addDays(today, -1), holidays).slice(-10);
  const records: Partial<AttendanceRecordEntity>[] = [];
  for (const [p, person] of PEOPLE.entries()) {
    for (const [d, date] of days.entries()) {
      if (date < addDays(today, -person.joinedDaysAgo) || (p + d) % 9 === 8) continue; // a missed day
      const arrival = ARRIVALS[(p + d) % ARRIVALS.length] ?? '08:30';
      records.push({
        userId: user(person.key).id,
        attendanceDate: date,
        clockInAt: instantAt(date, arrival, TZ),
        clockOutAt: instantAt(date, (p + d) % 7 === 0 ? '16:45' : '17:35', TZ),
        clockInSource: 'WEB',
        clockOutSource: 'WEB',
      });
    }
  }
  await manager.getRepository(AttendanceRecordEntity).save(records);

  // Leave requests in every status.
  const leave = (
    key: string,
    status: LeaveStatus,
    offset: number,
    extra: Partial<LeaveRequestEntity> = {},
  ): Partial<LeaveRequestEntity> => {
    const start = addDays(today, offset);
    return {
      userId: user(key).id,
      leaveType: 'ANNUAL',
      leaveYear: Number(start.slice(0, 4)),
      startDate: start,
      endDate: start,
      requestedDays: 1,
      urgency: 'REGULAR',
      reason: 'Personal time off',
      status,
      appliedOn: status === 'DRAFT' ? null : addDays(today, Math.min(offset, 0) - 25),
      ...extra,
    };
  };
  await manager.getRepository(LeaveRequestEntity).save([
    leave('employee', 'DRAFT', 40),
    leave('employee', 'PENDING_MANAGER', 30),
    leave('engineer', 'PENDING_FINAL', 28, { leaveType: 'CASUAL', reason: 'Family event' }),
    leave('designer', 'APPROVED', -12, { finalById: user('hr').id, finalAt: new Date() }),
    leave('analyst', 'REJECTED', 21, {
      finalById: user('hr').id,
      finalAt: new Date(),
      finalNote: 'Too many people are away that week.',
    }),
    leave('probation', 'WITHDRAWN', 35, { leaveType: 'CASUAL', withdrawnAt: new Date() }),
    leave('intern', 'APPROVED', -5, {
      leaveType: 'CASUAL', // interns take Casual only; sickness is Casual + SICKNESS (leave.js:8)
      urgency: 'SICKNESS',
      autoApproved: true,
      reason: 'Fever',
    }),
  ]);
}

async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('seed-demo refuses to run with NODE_ENV=production.');
  }

  const password = process.env.DEMO_PASSWORD?.trim();
  if (!password || !PASSWORD_RULE.test(password)) {
    throw new Error('Set DEMO_PASSWORD (at least 12 characters, 1 uppercase letter and 1 number).');
  }

  await dataSource.initialize();
  try {
    await dataSource.transaction((manager) => seedDemo(manager, password));
    console.log(
      `Demo organisation created: ${String(PEOPLE.length)} people, emails *@example.test.`,
    );
  } finally {
    await dataSource.destroy();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
