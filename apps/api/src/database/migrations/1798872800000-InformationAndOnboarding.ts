import type { MigrationInterface, QueryRunner } from 'typeorm';

const SOP = 'https://sop.blinto.co/sop/';
const FIRST_DAY: [title: string, type: 'READ' | 'TODO', note: string | null, extra: string][] = [
  [
    'Office Hours Policy',
    'READ',
    `Our working days, office hours and breaks.\n${SOP}office-hours-policy`,
    '',
  ],
  [
    'Attendance Policy',
    'READ',
    `How we clock in, and what happens when someone is late.\n${SOP}attendance-policy`,
    '',
  ],
  [
    'Leave & Time-Off Policy',
    'READ',
    `The kinds of leave, and how to ask for it.\n${SOP}leave-and-time-off-policy`,
    '',
  ],
  ['Your team and who to ask', 'READ', null, 'TEAM'],
  [
    'Welcome cake cutting',
    'TODO',
    'Your team welcomes you with a cake. HR tells you the time and place.',
    'FREE',
  ],
];
const HR_LIST: [title: string, phase: number][] = [
  ['The appointment letter is signed and on file', 0],
  ['The line manager is confirmed', 0],
  ['Desk and equipment are ready', 0],
  ['Company email is created', 0],
  ['ClickUp, Google Drive and chat access is ready', 0],
  ['Access is recorded in the Access Register', 0],
  ['Collect the NID copy', 1],
  ['Introduce the company and its culture', 1],
  ['Explain working hours, attendance and leave', 1],
  ['Explain security and confidentiality', 1],
  ['Introduce the team and line manager', 1],
  ['Show the SOP Library', 1],
  ['Check that all systems and equipment work', 2],
  ['Explain probation and check-ins', 2],
  ['Ask about open questions or missing items', 2],
];

/**
 * UPDATE-2027-01 part 4: personal information, onboarding checklists and HR's own lists.
 *
 * `first_day_lock` is false for everyone who is already here, so current staff are never locked
 * out; only people added after this release start with it.
 */
export class InformationAndOnboarding1798872800000 implements MigrationInterface {
  name = 'InformationAndOnboarding1798872800000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE users ADD COLUMN first_day_lock boolean NOT NULL DEFAULT false`);
    // The phone number stays on users; HR has it from the day someone is added.
    await q.query(`
      CREATE TABLE employee_information (
        user_id uuid CONSTRAINT pk_employee_information PRIMARY KEY
          CONSTRAINT fk_ei_user REFERENCES users(id) ON DELETE CASCADE,
        blood_group varchar(3),
        birth_date date,
        address varchar(160),
        emergency_phone varchar(30),
        relation varchar(20),
        filled_at timestamptz,
        status varchar(8) NOT NULL DEFAULT 'DONE'
          CONSTRAINT chk_ei_status CHECK (status IN ('CHECK','AGAIN','DONE')),
        sent_at timestamptz,
        submissions int NOT NULL DEFAULT 0,
        asked_note varchar(200),
        asked_at timestamptz,
        asked_by_id uuid CONSTRAINT fk_ei_asked_by REFERENCES users(id) ON DELETE SET NULL,
        approved_at timestamptz,
        approved_by_id uuid CONSTRAINT fk_ei_approved_by REFERENCES users(id) ON DELETE SET NULL,
        reminded_at timestamptz,
        reminded_by_id uuid CONSTRAINT fk_ei_reminded_by REFERENCES users(id) ON DELETE SET NULL,
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT chk_ei_complete CHECK (filled_at IS NULL OR (
          blood_group IS NOT NULL AND birth_date IS NOT NULL AND address IS NOT NULL
          AND emergency_phone IS NOT NULL AND relation IS NOT NULL))
      )`);

    await q.query(`
      CREATE TABLE onboarding_task_types (
        id uuid CONSTRAINT pk_onboarding_task_types PRIMARY KEY DEFAULT gen_random_uuid(),
        name varchar(40) NOT NULL,
        kind varchar(4) NOT NULL CONSTRAINT chk_ott_kind CHECK (kind IN ('TODO','READ')),
        position int NOT NULL
      )`);
    await q.query(`CREATE UNIQUE INDEX uq_ott_name ON onboarding_task_types (lower(name))`);
    await q.query(`
      INSERT INTO onboarding_task_types (name, kind, position)
      VALUES ('To do', 'TODO', 1), ('Read documents', 'READ', 2)`);

    await q.query(`
      CREATE TABLE onboarding_templates (
        id uuid CONSTRAINT pk_onboarding_templates PRIMARY KEY DEFAULT gen_random_uuid(),
        name varchar(60) NOT NULL,
        department_id uuid CONSTRAINT fk_ot_department REFERENCES departments(id) ON DELETE CASCADE,
        job_title varchar(150),
        created_at timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(`CREATE UNIQUE INDEX uq_ot_name ON onboarding_templates (lower(name))`);
    await q.query(`
      CREATE TABLE onboarding_template_tasks (
        id uuid CONSTRAINT pk_onboarding_template_tasks PRIMARY KEY DEFAULT gen_random_uuid(),
        template_id uuid NOT NULL
          CONSTRAINT fk_ott_template REFERENCES onboarding_templates(id) ON DELETE CASCADE,
        type_id uuid NOT NULL CONSTRAINT fk_ott_type REFERENCES onboarding_task_types(id),
        title varchar(100) NOT NULL,
        note varchar(1000),
        builtin varchar(4) CONSTRAINT chk_ott_builtin CHECK (builtin IN ('TEAM')),
        free boolean NOT NULL DEFAULT false,
        due_days int NOT NULL DEFAULT 0
          CONSTRAINT chk_ott_due CHECK (due_days BETWEEN 0 AND 365),
        position int NOT NULL
      )`);
    const [template] = (await q.query(
      `INSERT INTO onboarding_templates (name) VALUES ('First day information') RETURNING id`,
    )) as { id: string }[];
    for (const [i, [title, kind, note, extra]] of FIRST_DAY.entries()) {
      await q.query(
        `INSERT INTO onboarding_template_tasks (template_id, type_id, title, note, builtin, free, position)
         SELECT $1, id, $3, $4, $5, $6, $7 FROM onboarding_task_types WHERE kind = $2 LIMIT 1`,
        [
          template!.id,
          kind,
          title,
          note,
          extra === 'TEAM' ? 'TEAM' : null,
          extra === 'FREE',
          i + 1,
        ],
      );
    }

    await q.query(`
      CREATE TABLE hr_checklists (
        id uuid CONSTRAINT pk_hr_checklists PRIMARY KEY DEFAULT gen_random_uuid(),
        name varchar(60) NOT NULL,
        department_id uuid CONSTRAINT fk_hc_department REFERENCES departments(id) ON DELETE CASCADE,
        job_title varchar(150),
        general boolean NOT NULL DEFAULT false,
        created_at timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(`CREATE UNIQUE INDEX uq_hc_name ON hr_checklists (lower(name))`);
    await q.query(`CREATE UNIQUE INDEX uq_hc_general ON hr_checklists (general) WHERE general`);
    await q.query(`
      CREATE TABLE hr_checklist_items (
        id uuid CONSTRAINT pk_hr_checklist_items PRIMARY KEY DEFAULT gen_random_uuid(),
        checklist_id uuid NOT NULL
          CONSTRAINT fk_hci_checklist REFERENCES hr_checklists(id) ON DELETE CASCADE,
        title varchar(80) NOT NULL,
        phase smallint NOT NULL CONSTRAINT chk_hci_phase CHECK (phase BETWEEN 0 AND 2),
        position int NOT NULL
      )`);
    const [general] = (await q.query(
      `INSERT INTO hr_checklists (name, general) VALUES ('General HR checklist', true) RETURNING id`,
    )) as { id: string }[];
    for (const [i, [title, phase]] of HR_LIST.entries()) {
      await q.query(
        `INSERT INTO hr_checklist_items (checklist_id, title, phase, position) VALUES ($1, $2, $3, $4)`,
        [general!.id, title, phase, i + 1],
      );
    }

    await q.query(`
      CREATE TABLE onboarding_records (
        user_id uuid CONSTRAINT pk_onboarding_records PRIMARY KEY
          CONSTRAINT fk_or_user REFERENCES users(id) ON DELETE CASCADE,
        template_id uuid CONSTRAINT fk_or_template REFERENCES onboarding_templates(id) ON DELETE SET NULL,
        template_name varchar(60) NOT NULL,
        starts_on date NOT NULL,
        hr_checklist_id uuid CONSTRAINT fk_or_checklist REFERENCES hr_checklists(id) ON DELETE SET NULL,
        hr_picked boolean NOT NULL DEFAULT false,
        created_by_id uuid CONSTRAINT fk_or_created_by REFERENCES users(id) ON DELETE SET NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(`
      CREATE TABLE onboarding_tasks (
        id uuid CONSTRAINT pk_onboarding_tasks PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL
          CONSTRAINT fk_ota_record REFERENCES onboarding_records(user_id) ON DELETE CASCADE,
        type_id uuid NOT NULL CONSTRAINT fk_ota_type REFERENCES onboarding_task_types(id),
        title varchar(100) NOT NULL,
        note varchar(1000),
        builtin varchar(4) CONSTRAINT chk_ota_builtin CHECK (builtin IN ('TEAM')),
        free boolean NOT NULL DEFAULT false,
        due_on date NOT NULL,
        position int NOT NULL,
        given_at timestamptz NOT NULL DEFAULT now(),
        given_by_id uuid CONSTRAINT fk_ota_given_by REFERENCES users(id) ON DELETE SET NULL,
        done_at timestamptz,
        done_by_id uuid CONSTRAINT fk_ota_done_by REFERENCES users(id) ON DELETE SET NULL,
        follow_ups int NOT NULL DEFAULT 0,
        followed_up_at timestamptz,
        followed_up_by_id uuid CONSTRAINT fk_ota_followed_by REFERENCES users(id) ON DELETE SET NULL
      )`);
    await q.query(`CREATE INDEX ix_onboarding_tasks_user ON onboarding_tasks (user_id)`);
    await q.query(`
      CREATE TABLE onboarding_hr_items (
        id uuid CONSTRAINT pk_onboarding_hr_items PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL
          CONSTRAINT fk_ohi_record REFERENCES onboarding_records(user_id) ON DELETE CASCADE,
        source_item_id uuid,
        title varchar(80) NOT NULL,
        phase smallint NOT NULL CONSTRAINT chk_ohi_phase CHECK (phase BETWEEN 0 AND 2),
        position int NOT NULL,
        done_at timestamptz,
        done_by_id uuid CONSTRAINT fk_ohi_done_by REFERENCES users(id) ON DELETE SET NULL
      )`);
    await q.query(`CREATE INDEX ix_onboarding_hr_items_user ON onboarding_hr_items (user_id)`);
  }

  public async down(q: QueryRunner): Promise<void> {
    for (const table of [
      'onboarding_hr_items',
      'onboarding_tasks',
      'onboarding_records',
      'hr_checklist_items',
      'hr_checklists',
      'onboarding_template_tasks',
      'onboarding_templates',
      'onboarding_task_types',
      'employee_information',
    ])
      await q.query(`DROP TABLE ${table}`);
    await q.query(`ALTER TABLE users DROP COLUMN first_day_lock`);
  }
}
