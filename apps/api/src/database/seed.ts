import 'dotenv/config';

import argon2 from 'argon2';
import type { EntityManager } from 'typeorm';

import { dataSource } from './data-source';
import { nextEmployeeCode } from './employee-code';
import {
  AttendancePolicyBreakEntity,
  AttendancePolicyEntity,
  AttendancePolicyVersionEntity,
  DepartmentEntity,
  DesignationEntity,
  EmployeeTypeEntity,
  LeaveTypeEntity,
  OrganizationSettingsEntity,
  QuoteEntity,
  UserEntity,
} from './entities';
import { Role, UserStatus } from './enums';
import { QUOTES } from './quotes';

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

/*
 * Leave types are deliberately not seeded.
 *
 * How many kinds of leave a company grants, how many days each carries, and whether each is
 * paid is a policy decision that belongs to the organisation, not to this file. Seeding a
 * plausible set would be worse than leaving it empty: the rows would look like part of the
 * product, and "15 days annual leave" would quietly become a default nobody chose. HR and
 * administrators create them from Settings, and the screens that read them treat an empty
 * list as a real state that says where to go.
 */

/**
 * The first administrator, for a first run with nothing configured.
 *
 * A known password in the repository is only safe because it cannot survive first contact:
 * the account is created with `mustChangePassword`, and `PasswordChangeGuard` refuses every
 * route except changing it. Until that happens the session can do nothing else -- not through
 * the interface, and not with a direct request either.
 *
 * Both values are overridable by `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD`, and a real
 * deployment should set them. Anyone who can read this file knows the default, so the guard
 * is what stands between that and an open door, and the first sign-in is what closes it.
 */
const BOOTSTRAP_ADMIN_EMAIL = 'habiburmunna50@gmail.com';
const BOOTSTRAP_ADMIN_PASSWORD = 'admin@12345678';

/**
 * An environment variable, treating blank as absent.
 *
 * This is not defensive tidying -- it is the fix for a deployment that could not be signed
 * into. Docker Compose substitutes an *unset* variable as an empty string, so
 * `SEED_ADMIN_PASSWORD: ${SEED_ADMIN_PASSWORD}` in the compose file arrives as `''` rather
 * than `undefined` whenever the production `.env` omits it. `??` treats `''` as a value, so
 * the seeded administrator was created with an empty email and an empty password: nothing
 * could ever match it, and the only symptom was "Invalid email or password".
 */
function fromEnvironment(name: string): string | undefined {
  const raw = process.env[name]?.trim();

  // Compared against the empty string rather than written as `raw ?? undefined`, which the
  // lint rule suggests and which would reintroduce the exact bug: `??` passes `''` straight
  // through, and an empty value is the thing this function exists to catch.
  return raw === undefined || raw === '' ? undefined : raw;
}

/** Monday through Friday. Saturday and Sunday are the weekend. */
const WORKING_DAYS = [1, 2, 3, 4, 5];

/**
 * The kinds of employment the organisation starts with.
 *
 * Seeded rather than hard-coded as an enum, so a company can add its own later without a
 * migration -- but seeded, because annual leave cannot be computed for anybody until they
 * have a type, and an empty table would mean a fresh install where nobody accrues.
 *
 * The three flags are the whole behaviour. Nothing anywhere tests these names.
 *
 * Intern and Probation both earn nothing while the period runs, and differ in what happens
 * after. A probationer starts earning the day probation ends, which is what
 * `eligibleAfterPeriod` says. An internship carries no annual leave at all; somebody kept on
 * afterwards is moved to another type, and their entitlement is computed from that.
 */
const EMPLOYEE_TYPES: {
  name: string;
  description: string;
  annualLeaveEligible: boolean;
  eligibleAfterPeriod: boolean;
  requiresDuration: boolean;
}[] = [
  {
    name: 'Full-Time',
    description: 'Permanent staff. Earns annual leave from the joining date.',
    annualLeaveEligible: true,
    eligibleAfterPeriod: false,
    requiresDuration: false,
  },
  {
    name: 'Part-Time',
    description: 'Reduced hours, otherwise permanent. Earns annual leave from the joining date.',
    annualLeaveEligible: true,
    eligibleAfterPeriod: false,
    requiresDuration: false,
  },
  {
    name: 'Probation',
    description: 'Earns annual leave only once the probation period has finished.',
    annualLeaveEligible: true,
    eligibleAfterPeriod: true,
    requiresDuration: true,
  },
  {
    name: 'Intern',
    description: 'Fixed-term internship. Carries no annual leave.',
    annualLeaveEligible: false,
    eligibleAfterPeriod: false,
    requiresDuration: true,
  },
  {
    name: 'Contractual',
    description: 'Fixed-term contract. Earns annual leave from the joining date.',
    annualLeaveEligible: true,
    eligibleAfterPeriod: false,
    requiresDuration: true,
  },
];

/**
 * Types that may apply for nothing but sick leave, by name.
 *
 * The only place in the codebase where an employee type is named, and it is here rather than
 * in a service on purpose: this seeds a *row*, and HR can change the row afterwards. Nothing
 * at run time asks whether somebody is "on Probation" -- the restriction is read from the
 * join table, so renaming the type or granting it another leave type needs no code.
 */
const SICK_LEAVE_ONLY = ['Probation', 'Intern'];

async function seedEmployeeTypes(manager: EntityManager): Promise<void> {
  const types = manager.getRepository(EmployeeTypeEntity);
  const leaveTypes = manager.getRepository(LeaveTypeEntity);
  // Linked only if it exists. Leave types are the organisation's to create, so a fresh
  // install has none and the restriction is simply left for HR to apply later.
  const sickLeave = await leaveTypes.findOne({ where: { code: 'SICK' } });
  let created = 0;

  for (const [index, definition] of EMPLOYEE_TYPES.entries()) {
    if (await types.findOne({ where: { name: definition.name } })) {
      continue;
    }

    await types.save(
      types.create({
        ...definition,
        displayOrder: index + 1,
        allowedLeaveTypes:
          sickLeave && SICK_LEAVE_ONLY.includes(definition.name) ? [sickLeave] : [],
      }),
    );
    created += 1;
  }

  if (created > 0) {
    console.log(`Seeded ${String(created)} employee type(s).`);
  }

  if (!sickLeave) {
    console.log(
      'No SICK leave type exists yet, so Probation and Intern are unrestricted. Add one in Settings, then re-run the seed.',
    );
  }
}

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

/**
 * The dashboard's rotation of quotations.
 *
 * Matched on the text, so re-running the seed after adding to `QUOTES` appends only what is
 * new and leaves every existing row -- including its `is_active` and its position -- exactly
 * as it was. A quotation somebody retired therefore stays retired across deploys.
 *
 * `displayOrder` counts from the number already stored rather than from the array index, so
 * additions land at the end of the rotation instead of renumbering it.
 */
async function seedQuotes(manager: EntityManager): Promise<void> {
  const repository = manager.getRepository(QuoteEntity);
  let order = await repository.count();
  let created = 0;

  for (const quote of QUOTES) {
    if (await repository.findOne({ where: { text: quote.text } })) {
      continue;
    }

    await repository.save(repository.create({ ...quote, displayOrder: order }));
    order += 1;
    created += 1;
  }

  if (created > 0) {
    console.log(`Seeded ${String(created)} quotation(s) for the dashboard.`);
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
    const version = await versions.save(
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

    // One slot rather than none, so the shift screen has something to show and HR edits a
    // real example instead of guessing the shape from an empty table.
    const breaks = manager.getRepository(AttendancePolicyBreakEntity);
    await breaks.save([
      breaks.create({
        policyVersionId: version.id,
        name: 'Lunch',
        startTime: '13:00',
        endTime: '14:00',
        displayOrder: 0,
      }),
    ]);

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
  const email = (fromEnvironment('SEED_ADMIN_EMAIL') ?? BOOTSTRAP_ADMIN_EMAIL).toLowerCase();
  const configuredPassword = fromEnvironment('SEED_ADMIN_PASSWORD');
  const password = configuredPassword ?? BOOTSTRAP_ADMIN_PASSWORD;
  const existing = await users.findOne({ where: { email } });

  if (existing) {
    /*
     * The break-glass path: locked out of a deployment nobody can sign in to.
     *
     * Ordinarily the seed never touches an existing password -- resetting the administrator's
     * credentials on every deploy would be its own security hole. But a first deployment can
     * land an account nobody holds the password for, and with no way in there is no way to
     * fix it from inside the application either. `SEED_ADMIN_RESET_PASSWORD=true` is the
     * deliberate, operator-only escape from that, and it re-arms the forced change so the
     * reset credential cannot survive first use.
     *
     * Remove the flag once you are in. Left set, it resets the password on every deploy.
     */
    if (fromEnvironment('SEED_ADMIN_RESET_PASSWORD') === 'true') {
      await users.update(
        { email },
        {
          role: Role.ADMIN,
          status: UserStatus.ACTIVE,
          passwordHash: await argon2.hash(password, { type: argon2.argon2id }),
          mustChangePassword: true,
          // Cleared too: repeated failed attempts lock the account, and a reset that leaves
          // the lock in place looks exactly like a reset that did not work.
          failedLoginAttempts: 0,
          lockedUntil: null,
        },
      );

      console.log(`RESET the password for ${email} because SEED_ADMIN_RESET_PASSWORD=true.`);
      console.log('It must be changed at first sign-in. Now unset that variable.');

      return;
    }

    if (existing.role === Role.ADMIN && existing.status === UserStatus.ACTIVE) {
      console.log(`Administrator ${email} already exists. Nothing to do.`);
      // Said out loud because it is the commonest deployment surprise: the seed never resets
      // a password, so an account created with different credentials keeps them, and a
      // changed SEED_ADMIN_PASSWORD has no effect at all.
      console.log('Its password was NOT reset. The seed never overwrites an existing one.');
      console.log('Set SEED_ADMIN_RESET_PASSWORD=true and redeploy if you cannot sign in.');
      return;
    }

    await users.update({ email }, { role: Role.ADMIN, status: UserStatus.ACTIVE });
    console.log(`Promoted existing account ${email} to an active administrator.`);
    return;
  }

  const employeeCode = await nextEmployeeCode(manager);

  const leadership = await manager
    .getRepository(DepartmentEntity)
    .findOne({ where: { name: 'Leadership' } });

  await users.save(
    users.create({
      employeeCode,
      email,
      firstName: fromEnvironment('SEED_ADMIN_FIRST_NAME') ?? 'System',
      lastName: fromEnvironment('SEED_ADMIN_LAST_NAME') ?? 'Administrator',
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
  console.log('Sign in with that address; the password must be changed immediately.');

  if (!configuredPassword) {
    console.log(`Bootstrap password: ${password}`);
    console.log('It must be changed at first sign-in. Set SEED_ADMIN_PASSWORD to override it.');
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
      await seedEmployeeTypes(manager);
      await seedQuotes(manager);
      const policy = await seedAttendancePolicy(manager);
      await seedAdministrator(manager, policy);

      // Named explicitly: without it a fresh install looks complete while nobody can apply
      // for leave, and the reason is a deliberate decision rather than a missing step.
      console.log('No leave types were created -- add them in Settings > Leave Types.');
    });
  } finally {
    await dataSource.destroy();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
