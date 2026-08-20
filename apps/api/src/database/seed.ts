import 'dotenv/config';

import argon2 from 'argon2';
import { randomBytes } from 'node:crypto';
import type { EntityManager } from 'typeorm';

import { dataSource } from './data-source';
import { nextEmployeeCode } from './employee-code';
import {
  AttendancePolicyEntity,
  AttendancePolicyVersionEntity,
  DepartmentEntity,
  DesignationEntity,
  LeaveTypeEntity,
  OrganizationSettingsEntity,
  UserEntity,
} from './entities';
import { Role, UserStatus } from './enums';

/**
 * Seeds the configuration the application cannot start without, then provisions the
 * first administrator.
 *
 * Idempotent throughout: every step looks for the row before creating it, so running the
 * script again after adding a leave type or a department fills only the gaps. Values are
 * taken from the Figma designs and are expected to be replaced by real ones through the
 * admin screens.
 */

const DEPARTMENTS = ['Engineering', 'Design', 'Human Resources', 'Leadership'];

const DESIGNATIONS = [
  'Software Engineer',
  'Frontend Developer',
  'Backend Developer',
  'UI/UX Designer',
  'Human Resources',
  'Admin/CEO',
];

/**
 * Colours match the leave-type accents in the web client's theme, so a type added later
 * through the admin screens renders consistently without a front-end change.
 */
const LEAVE_TYPES = [
  { code: 'ANNUAL', name: 'Annual Leave', defaultDays: '15', color: '#0048b5', order: 1 },
  { code: 'SICK', name: 'Sick Leave', defaultDays: '15', color: '#e7cf58', order: 2 },
  { code: 'CASUAL', name: 'Casual Leave', defaultDays: '15', color: '#6b5f29', order: 3 },
  {
    code: 'COMPENSATORY',
    name: 'Compensatory Leave',
    defaultDays: '15',
    color: '#2f8f6b',
    order: 4,
  },
  { code: 'MATERNITY', name: 'Maternity Leave', defaultDays: '15', color: '#a4508b', order: 5 },
];

/** Monday through Friday. Saturday and Sunday are the weekend. */
const WORKING_DAYS = [1, 2, 3, 4, 5];

async function seedOrganizationSettings(manager: EntityManager): Promise<void> {
  const repository = manager.getRepository(OrganizationSettingsEntity);

  if ((await repository.count()) > 0) {
    return;
  }

  await repository.save(
    repository.create({
      organizationName: 'Blinto',
      timezone: 'Asia/Dhaka',
      employeeCodePrefix: 'BLT',
      // Leave years run 1 January to 31 December.
      leaveYearStartMonth: 1,
      currencyCode: 'BDT',
    }),
  );
  console.log('Seeded organization settings.');
}

async function seedNamedRows<TEntity extends { name: string }>(
  manager: EntityManager,
  target: new () => TEntity,
  names: string[],
  build: (name: string, index: number) => Partial<TEntity>,
  label: string,
): Promise<void> {
  const repository = manager.getRepository(target);
  let created = 0;

  for (const [index, name] of names.entries()) {
    if (await repository.findOne({ where: { name } as never })) {
      continue;
    }

    await repository.save(repository.create(build(name, index) as never));
    created += 1;
  }

  if (created > 0) {
    console.log(`Seeded ${String(created)} ${label}.`);
  }
}

async function seedLeaveTypes(manager: EntityManager): Promise<void> {
  const repository = manager.getRepository(LeaveTypeEntity);
  let created = 0;

  for (const type of LEAVE_TYPES) {
    if (await repository.findOne({ where: { code: type.code } })) {
      continue;
    }

    await repository.save(
      repository.create({
        code: type.code,
        name: type.name,
        defaultDays: type.defaultDays,
        color: type.color,
        displayOrder: type.order,
        isPaid: true,
      }),
    );
    created += 1;
  }

  if (created > 0) {
    console.log(`Seeded ${String(created)} leave types.`);
  }
}

/**
 * Creates the default policy and its first version.
 *
 * Thresholds come from the designs: a shift starting at 08:30, on time up to 08:30, a
 * fifteen-minute buffer, and late after that. Changing them later must add a new version
 * rather than edit this one, so that past days keep the rules they were judged against.
 */
async function seedAttendancePolicy(manager: EntityManager): Promise<AttendancePolicyEntity> {
  const policies = manager.getRepository(AttendancePolicyEntity);
  const versions = manager.getRepository(AttendancePolicyVersionEntity);

  let policy = await policies.findOne({ where: { isDefault: true } });

  if (!policy) {
    policy = await policies.save(
      policies.create({
        name: 'Standard Shift',
        description: 'Default organisation-wide attendance rules.',
        isDefault: true,
      }),
    );
    console.log('Seeded default attendance policy.');
  }

  if (!(await versions.findOne({ where: { policyId: policy.id } }))) {
    await versions.save(
      versions.create({
        policyId: policy.id,
        version: 1,
        // Backdated so that any attendance recorded before the seed still resolves.
        effectiveFrom: '2000-01-01',
        effectiveTo: null,
        workStartTime: '08:30',
        workEndTime: '17:30',
        onTimeUntil: '08:30',
        bufferUntil: '08:45',
        workingDays: WORKING_DAYS,
      }),
    );
    console.log('Seeded attendance policy version 1.');
  }

  return policy;
}

/**
 * Provisions the first administrator.
 *
 * Everyone else signs up with Google and is let in by somebody already here, so this
 * script exists to break that circle: it creates the one account that nobody approved.
 * Idempotent -- running it again promotes and reactivates the configured account rather
 * than failing or resetting its password.
 */
async function seedAdministrator(
  manager: EntityManager,
  policy: AttendancePolicyEntity,
): Promise<void> {
  const users = manager.getRepository(UserEntity);
  const email = (process.env.SEED_ADMIN_EMAIL ?? 'admin@hrms.local').trim().toLowerCase();
  const existing = await users.findOne({ where: { email } });

  if (existing) {
    if (existing.role === Role.ADMIN && existing.status === UserStatus.ACTIVE) {
      console.log(`Administrator ${email} already exists. Nothing to do.`);
      return;
    }

    await users.update({ email }, { role: Role.ADMIN, status: UserStatus.ACTIVE });
    console.log(`Promoted existing account ${email} to an active administrator.`);
    return;
  }

  const employeeCode = await nextEmployeeCode(manager);

  // A generated password is printed once rather than persisted anywhere, so an
  // unconfigured seed still produces a usable and non-guessable account.
  const configuredPassword = process.env.SEED_ADMIN_PASSWORD;
  const password = configuredPassword ?? `${randomBytes(12).toString('base64url')}aA1!`;

  const leadership = await manager
    .getRepository(DepartmentEntity)
    .findOne({ where: { name: 'Leadership' } });

  await users.save(
    users.create({
      employeeCode,
      email,
      firstName: process.env.SEED_ADMIN_FIRST_NAME ?? 'System',
      lastName: process.env.SEED_ADMIN_LAST_NAME ?? 'Administrator',
      role: Role.ADMIN,
      passwordHash: await argon2.hash(password, { type: argon2.argon2id }),
      departmentId: leadership?.id ?? null,
      attendancePolicyId: policy.id,
      // The one account that must change its password. Whatever is set here has been
      // sitting in an environment file, and in the generated case it was printed to a
      // terminal -- neither is a secret only the holder knows.
      mustChangePassword: true,
    }),
  );

  console.log(`Created administrator ${email} (${employeeCode})`);

  if (!configuredPassword) {
    console.log(`Generated password (shown once): ${password}`);
    console.log('Set SEED_ADMIN_PASSWORD to choose your own.');
  }
}

async function main(): Promise<void> {
  await dataSource.initialize();

  try {
    // One transaction, so a failure part-way leaves no half-configured organisation.
    await dataSource.transaction(async (manager) => {
      await seedOrganizationSettings(manager);
      await seedNamedRows(
        manager,
        DepartmentEntity,
        DEPARTMENTS,
        (name) => ({ name }),
        'departments',
      );
      await seedNamedRows(
        manager,
        DesignationEntity,
        DESIGNATIONS,
        (name, index) => ({ name, displayOrder: index + 1 }),
        'designations',
      );
      await seedLeaveTypes(manager);
      const policy = await seedAttendancePolicy(manager);
      await seedAdministrator(manager, policy);
    });
  } finally {
    await dataSource.destroy();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
