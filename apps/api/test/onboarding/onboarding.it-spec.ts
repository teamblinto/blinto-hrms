import type {
  MemberDetail,
  MyInformation,
  MyOnboarding,
  OnboardingOverview,
  OnboardingSetup,
  PersonInformation,
  PersonOnboarding,
  SessionResponse,
} from '@repo/types';
import argon2 from 'argon2';
import type TestAgent from 'supertest/lib/agent';

import { AuditLogEntity, type DepartmentEntity, UserEntity } from '../../src/database/entities';
import {
  createTestApp,
  freezeToday,
  login,
  makeDepartment,
  makeUser,
  setLead,
  TEST_PASSWORD,
  type TestApp,
} from '../support';

const TODAY = '2026-12-07'; // Monday
const INFO = {
  phone: '+880 1700 000001',
  bloodGroup: 'B+',
  birthDate: '1998-04-08',
  address: 'House 4, Road 2, Dhanmondi, Dhaka',
  emergencyPhone: '+880 1800 000001',
  relation: 'Mother',
};

describe('employee information and onboarding (integration)', () => {
  let t: TestApp;
  let dept: DepartmentEntity;
  let hr: UserEntity;
  let hr2: UserEntity;
  let current: UserEntity;
  let as: Record<'hr' | 'hr2' | 'admin' | 'lead' | 'current', TestAgent>;
  let n = 0;

  /** Someone HR adds today; they get a password only so the test can sign in. */
  const add = async (over: object = {}): Promise<{ id: string; agent: TestAgent }> => {
    n += 1;
    const res = await as.hr
      .post('/api/v1/people')
      .send({
        fullName: `New Person${String(n)}`,
        email: `new.${String(n)}@example.test`,
        phone: null,
        jobTitle: 'Developer',
        departmentId: dept.id,
        employmentType: 'PROBATION',
        joinedOn: TODAY,
        trialEndsOn: null,
        ...over,
      })
      .expect(201);
    const id = (res.body as MemberDetail).id;
    const users = t.dataSource.getRepository(UserEntity);
    await users.update(
      { id },
      { passwordHash: await argon2.hash(TEST_PASSWORD, { type: argon2.argon2id }) },
    );
    return { id, agent: await login(t.app, await users.findOneByOrFail({ id })) };
  };
  const gate = async (agent: TestAgent) =>
    ((await agent.get('/api/v1/auth/me').expect(200)).body as SessionResponse).gate;
  const board = async (agent: TestAgent) =>
    ((await agent.get('/api/v1/me/onboarding').expect(200)).body as MyOnboarding).board!;
  const person = async (id: string) =>
    (await as.hr.get(`/api/v1/onboarding/people/${id}`).expect(200)).body as PersonOnboarding;
  const setup = async () =>
    (await as.hr.get('/api/v1/onboarding/setup').expect(200)).body as OnboardingSetup;

  beforeAll(async () => {
    t = await createTestApp();
    const ds = t.dataSource;
    dept = await makeDepartment(ds, { name: 'Development' });
    const lead = await makeUser(ds, { departmentId: dept.id, firstName: 'Lena', lastName: 'Lead' });
    await setLead(ds, dept.id, lead.id);
    hr = await makeUser(ds, { role: 'HR', firstName: 'Hana', lastName: 'Hr' });
    hr2 = await makeUser(ds, { role: 'HR', firstName: 'Hugo', lastName: 'Hr' });
    const admin = await makeUser(ds, { role: 'ADMIN', firstName: 'Adam' });
    current = await makeUser(ds, { departmentId: dept.id, firstName: 'Cora' });
    as = {
      hr: await login(t.app, hr),
      hr2: await login(t.app, hr2),
      admin: await login(t.app, admin),
      lead: await login(t.app, lead),
      current: await login(t.app, current),
    };
  });
  beforeEach(() => {
    freezeToday(t.app, TODAY, 600);
  });
  afterAll(async () => {
    await t.close();
  });

  it('current staff are never locked out; they get a reminder until they fill it in', async () => {
    expect(await gate(as.current)).toBeNull();
    await as.current.get('/api/v1/leave/overview/me').expect(200);
    const keys = async () =>
      (
        (await as.current.get('/api/v1/notifications').expect(200)).body.items as {
          key: string;
          title: string;
        }[]
      ).filter((x) => /^i[mao]:/.test(x.key));
    expect(await keys()).toMatchObject([{ title: 'Fill in your information' }]);
    await as.hr.post(`/api/v1/people/${current.id}/information/remind`).expect(200);
    expect((await as.current.get('/api/v1/me/information').expect(200)).body).toMatchObject({
      status: 'MISSING',
      fields: null,
      remindedOn: expect.any(String),
    });
    await as.current.put('/api/v1/me/information').send(INFO).expect(200);
    expect(await keys()).toEqual([]);
    await as.hr.post(`/api/v1/people/${current.id}/information/remind`).expect(409);
  });

  it('checks the information, and never writes its values to the audit log', async () => {
    const { agent, id } = await add();
    const bad = await agent
      .put('/api/v1/me/information')
      .send({ ...INFO, emergencyPhone: '01700-000001', birthDate: '2020-01-01' })
      .expect(400);
    expect(bad.body.details).toEqual({
      emergencyPhone: ['Use a different number from your own.'],
      birthDate: ['Enter your date of birth.'],
    });
    await agent
      .put('/api/v1/me/information')
      .send({ ...INFO, bloodGroup: 'X' })
      .expect(400);
    const saved = (await agent.put('/api/v1/me/information').send(INFO).expect(200))
      .body as MyInformation;
    expect(saved).toMatchObject({ status: 'CHECK', fields: INFO });
    const logs = await t.dataSource
      .getRepository(AuditLogEntity)
      .findBy({ action: 'INFORMATION_SAVED', entityId: id });
    expect(logs).toHaveLength(1);
    expect(logs[0]?.newValues).toEqual({
      fields: ['phone', 'bloodGroup', 'birthDate', 'address', 'emergencyPhone', 'relation'],
      sentToHr: true,
    });
    expect(JSON.stringify(logs)).not.toContain('Dhanmondi');
  });

  it('only HR, Admin or the Owner above a person can read and check it', async () => {
    const { agent, id } = await add();
    await agent.put('/api/v1/me/information').send(INFO).expect(200);
    const url = `/api/v1/people/${id}/information`;
    await as.lead.get(url).expect(403);
    await as.current.get(url).expect(403);
    const seen = (await as.hr.get(url).expect(200)).body as PersonInformation;
    expect(seen).toMatchObject({ canCheck: true, locked: true, fields: INFO });
    // HR cannot open another HR person's information, or check their own.
    await as.hr2.put('/api/v1/me/information').send(INFO).expect(200);
    await as.hr.get(`/api/v1/people/${hr2.id}/information`).expect(403);
    await as.hr2.post(`/api/v1/people/${hr2.id}/information/approve`).expect(403);
    await as.admin.post(`/api/v1/people/${hr2.id}/information/approve`).expect(200);

    await as.hr.post(`${url}/ask-again`).send({ note: ' ' }).expect(400);
    const asked = await as.hr.post(`${url}/ask-again`).send({ note: 'Add the area.' }).expect(200);
    expect(asked.body).toMatchObject({ status: 'AGAIN', askedNote: 'Add the area.' });
    await as.hr.post(`${url}/approve`).expect(409);
    expect((await agent.get('/api/v1/me/information').expect(200)).body.askedNote).toBe(
      'Add the area.',
    );
    await agent.put('/api/v1/me/information').send(INFO).expect(200);
    const done = await as.hr.post(`${url}/approve`).expect(200);
    expect(done.body).toMatchObject({ status: 'DONE', approvedByName: 'Hana Hr' });
    // A later change by the person needs no new check.
    const later = await agent
      .put('/api/v1/me/information')
      .send({ ...INFO, address: 'House 9, Banani, Dhaka' })
      .expect(200);
    expect(later.body.status).toBe('DONE');
  });

  it('opens the HRMS after the information and every first day item, and never closes it again', async () => {
    const { agent, id } = await add();
    expect(await gate(agent)).toBe('INFORMATION');
    const refused = await agent.get('/api/v1/leave/overview/me').expect(403);
    expect(refused.body.code).toBe('FIRST_DAY_LOCK');
    await agent.post('/api/v1/attendance/clock-in').expect(403);
    await agent.put('/api/v1/me/information').send(INFO).expect(200);
    expect(await gate(agent)).toBe('READING');

    const mine = await board(agent);
    expect(mine).toMatchObject({ templateName: 'First day information', done: 0, total: 6 });
    expect(mine.tasks.map((x) => [x.title, x.kind, x.free])).toEqual([
      ['Office Hours Policy', 'READ', false],
      ['Attendance Policy', 'READ', false],
      ['Leave & Time-Off Policy', 'READ', false],
      ['Your team and who to ask', 'READ', false],
      ['Welcome cake cutting', 'TODO', true],
    ]);
    expect((await person(id)).waiting).toEqual({ left: 4, onlyRead: true, empty: false });
    for (const task of mine.tasks.filter((x) => !x.free)) {
      expect(await gate(agent)).toBe('READING');
      await agent.post(`/api/v1/me/onboarding/tasks/${task.id}/done`).expect(200);
    }
    expect(await gate(agent)).toBeNull(); // the cake does not hold it up
    await agent.get('/api/v1/leave/overview/me').expect(200);

    const type = (await setup()).types.find((x) => x.kind === 'READ')!;
    await as.hr
      .post(`/api/v1/onboarding/people/${id}/tasks`)
      .send({ title: 'New policy', typeId: type.id, note: 'https://a.co/new', dueOn: TODAY })
      .expect(201);
    expect(await gate(agent)).toBeNull();
    // Current staff have no checklist at all.
    expect((await as.current.get('/api/v1/me/onboarding').expect(200)).body.board).toBeNull();
  });

  it('tells the team page who to ask', async () => {
    const { agent } = await add();
    const { team } = (await agent.get('/api/v1/me/onboarding').expect(200)).body as MyOnboarding;
    expect(team).toMatchObject({
      departmentName: 'Development',
      jobTitle: 'Developer',
      managerName: 'Lena Lead',
      hrName: 'Hana Hr',
    });
  });

  it('an empty checklist keeps the HRMS closed until HR adds items', async () => {
    const made = await as.hr
      .post('/api/v1/onboarding/templates')
      .send({ name: 'Empty one', departmentId: null, jobTitle: 'Nobody' })
      .expect(201);
    const { agent, id } = await add({ onboardingTemplateId: made.body.id });
    await agent.put('/api/v1/me/information').send(INFO).expect(200);
    expect(await gate(agent)).toBe('READING');
    expect((await person(id)).waiting).toMatchObject({ empty: true });
    const todo = (await setup()).types.find((x) => x.kind === 'TODO')!;
    const added = await as.hr
      .post(`/api/v1/onboarding/people/${id}/tasks`)
      .send({ title: 'Meet the team', typeId: todo.id, note: null, dueOn: TODAY })
      .expect(201);
    const task = (added.body as PersonOnboarding).board.tasks[0]!;
    await as.hr.put(`/api/v1/onboarding/tasks/${task.id}/done`).send({ done: true }).expect(200);
    expect(await gate(agent)).toBeNull();
  });

  it('HR gives, edits, follows up, marks and removes items; others cannot', async () => {
    const { agent, id } = await add();
    const { types } = await setup();
    const read = types.find((x) => x.kind === 'READ')!;
    const url = `/api/v1/onboarding/people/${id}/tasks`;
    const noLink = await as.hr
      .post(url)
      .send({ title: 'Handbook', typeId: read.id, note: 'Read it.', dueOn: TODAY })
      .expect(400);
    expect(noLink.body.details).toEqual({ note: ['Add a link here.'] });
    await as.lead
      .post(url)
      .send({ title: 'X', typeId: read.id, note: 'https://a.co', dueOn: TODAY })
      .expect(403);
    const added = (
      await as.hr
        .post(url)
        .send({ title: 'Handbook', typeId: read.id, note: 'https://a.co/book', dueOn: TODAY })
        .expect(201)
    ).body as PersonOnboarding;
    // A document goes after the last document, before the cake.
    expect(added.board.tasks.map((x) => x.title).slice(-2)).toEqual([
      'Handbook',
      'Welcome cake cutting',
    ]);
    const task = added.board.tasks.find((x) => x.title === 'Handbook')!;
    await as.hr
      .put(`/api/v1/onboarding/tasks/${task.id}`)
      .send({ title: 'Our handbook', typeId: read.id, note: 'https://a.co/b', dueOn: '2026-12-08' })
      .expect(200);
    await as.hr.post(`/api/v1/onboarding/tasks/${task.id}/follow-up`).expect(200);
    await agent.post(`/api/v1/me/onboarding/tasks/${task.id}/done`).expect(200);
    await as.hr.post(`/api/v1/onboarding/tasks/${task.id}/follow-up`).expect(409);
    const reopened = await as.hr
      .put(`/api/v1/onboarding/tasks/${task.id}/done`)
      .send({ done: false })
      .expect(200);
    expect(
      (reopened.body as PersonOnboarding).board.tasks.find((x) => x.id === task.id),
    ).toMatchObject({ title: 'Our handbook', state: 'PENDING', doneOn: null });
    await as.hr.delete(`/api/v1/onboarding/tasks/${task.id}`).expect(200);
    const { agent: stranger } = await add();
    const cake = (await board(agent)).tasks.at(-1)!;
    await stranger.post(`/api/v1/me/onboarding/tasks/${cake.id}/done`).expect(404);
  });

  it('HR ticks its own checklist; it shows until everything is done', async () => {
    const { id } = await add();
    const items = (await person(id)).hr.items;
    expect(items).toHaveLength(15);
    const overview = async () =>
      (await as.hr.get('/api/v1/onboarding').expect(200)).body as OnboardingOverview;
    expect((await overview()).hr.map((x) => x.person.id)).toContain(id);
    await as.lead
      .put(`/api/v1/onboarding/hr-items/${items[0]!.id}`)
      .send({ done: true })
      .expect(403);
    const ticked = await as.hr
      .put(`/api/v1/onboarding/hr-items/${items[0]!.id}`)
      .send({ done: true })
      .expect(200);
    expect(ticked.body.items[0]).toMatchObject({ doneByName: 'Hana Hr' });
    await as.lead.get('/api/v1/onboarding').expect(403);
  });

  it("a change to HR's lists reaches checklists in progress, and ticks stay", async () => {
    const { id } = await add();
    const first = (await person(id)).hr.items[0]!;
    await as.hr.put(`/api/v1/onboarding/hr-items/${first.id}`).send({ done: true }).expect(200);
    const items = [
      { id: null, title: first.title, phase: 0 },
      { id: null, title: 'Order a laptop', phase: 0 },
    ];
    const post = (body: object) => as.hr.post('/api/v1/onboarding/hr-checklists').send(body);
    await post({ name: 'Devs', departmentId: null, jobTitle: null, items }).expect(400);
    const made = (
      await post({ name: 'Devs', departmentId: dept.id, jobTitle: null, items }).expect(201)
    ).body as OnboardingSetup;
    const now = (await person(id)).hr;
    expect(now.checklistName).toBe('Devs');
    expect(now.items.map((x) => [x.title, x.doneOn !== null])).toEqual([
      [first.title, true],
      ['Order a laptop', false],
    ]);
    const general = made.checklists.find((l) => l.general)!;
    await as.hr
      .put(`/api/v1/onboarding/people/${id}/checklist`)
      .send({ checklistId: general.id })
      .expect(200);
    expect((await person(id)).hr.items).toHaveLength(15);
    await as.hr.delete(`/api/v1/onboarding/hr-checklists/${general.id}`).expect(409);
    const devs = made.checklists.find((l) => l.name === 'Devs')!;
    await as.hr.delete(`/api/v1/onboarding/hr-checklists/${devs.id}`).expect(200);
  });

  it('HR chooses the HR checklist when adding someone; without a choice the job decides', async () => {
    const made = (
      await as.hr
        .post('/api/v1/onboarding/hr-checklists')
        .send({
          name: 'Sales HR',
          departmentId: null,
          jobTitle: 'Sales Lead',
          items: [{ id: null, title: 'Order a phone', phase: 0 }],
        })
        .expect(201)
    ).body as OnboardingSetup;
    const list = made.checklists.find((l) => l.name === 'Sales HR')!;

    const { id: matched } = await add();
    expect((await person(matched)).hr.items).toHaveLength(15);
    const { id } = await add({ hrChecklistId: list.id });
    expect((await person(id)).hr).toMatchObject({
      checklistName: 'Sales HR',
      items: [{ title: 'Order a phone', doneOn: null }],
    });

    // A choice made by hand stays when HR changes its lists later.
    const general = made.checklists.find((l) => l.general)!;
    await as.hr
      .put(`/api/v1/onboarding/hr-checklists/${general.id}`)
      .send({ name: general.name, departmentId: null, jobTitle: null, items: general.items })
      .expect(200);
    expect((await person(id)).hr.checklistName).toBe('Sales HR');

    const gone = await as.hr
      .post('/api/v1/people')
      .send({
        fullName: 'Nobody Added',
        email: 'nobody.added@example.test',
        phone: null,
        jobTitle: 'Developer',
        departmentId: dept.id,
        employmentType: 'FULL_TIME',
        joinedOn: TODAY,
        trialEndsOn: null,
        hrChecklistId: '3f1c2d4e-0000-4000-8000-000000000001',
      })
      .expect(400);
    expect(gone.body.details).toEqual({ hrChecklistId: ['Choose a checklist from the list.'] });
    await as.hr.delete(`/api/v1/onboarding/hr-checklists/${list.id}`).expect(200);
  });

  it('templates: matched by job, copied, edited; types in use can only be renamed', async () => {
    const { types, templates } = await setup();
    const base = templates.find((x) => x.name === 'First day information')!;
    const url = '/api/v1/onboarding/templates';
    const made = await as.hr
      .post(url)
      .send({ name: 'QA', departmentId: null, jobTitle: 'QA Engineer', copyFromId: base.id })
      .expect(201);
    await as.hr.post(url).send({ name: 'qa', departmentId: dept.id, jobTitle: null }).expect(400);
    const twin = await as.hr
      .post(url)
      .send({ name: 'Other', departmentId: null, jobTitle: 'qa engineer' })
      .expect(400);
    expect(twin.body.details.jobTitle[0]).toMatch(/^QA is already used for this/);
    const todo = types.find((x) => x.kind === 'TODO')!;
    const after = (
      await as.hr
        .post(`${url}/${made.body.id as string}/tasks`)
        .send({ title: 'Meet the client', typeId: todo.id, note: null, dueDays: 5 })
        .expect(201)
    ).body as OnboardingSetup;
    const qa = after.templates.find((x) => x.id === made.body.id)!;
    expect(qa.tasks).toHaveLength(6);
    const { id } = await add({ jobTitle: 'QA Engineer' });
    const mine = (await person(id)).board;
    expect(mine.templateName).toBe('QA');
    // Five days after Monday is Saturday; the next working day is Monday.
    expect(mine.tasks.at(-1)).toMatchObject({ title: 'Meet the client', dueOn: '2026-12-14' });
    await as.hr.delete(`${url}/${made.body.id as string}`).expect(200);
    expect((await person(id)).board.tasks).toHaveLength(6);

    const save = (list: object[]) =>
      as.hr.put('/api/v1/onboarding/task-types').send({ types: list });
    await save([{ id: todo.id, name: 'To do', kind: 'TODO' }]).expect(409); // Read is in use
    const read = types.find((x) => x.kind === 'READ')!;
    const renamed = (
      await save([
        { id: todo.id, name: read.name, kind: 'TODO' },
        { id: read.id, name: todo.name, kind: 'READ' },
        { id: null, name: 'Watch a video', kind: 'READ' },
      ]).expect(200)
    ).body as OnboardingSetup;
    expect(renamed.types.map((x) => x.name)).toEqual([read.name, todo.name, 'Watch a video']);
    await save([{ id: null, name: 'A', kind: 'TODO' }]).expect(409);
    await as.lead.get('/api/v1/onboarding/setup').expect(403);
  });

  it('tells HR when someone finished everything', async () => {
    const { agent, id } = await add();
    await agent.put('/api/v1/me/information').send(INFO).expect(200);
    for (const x of (await board(agent)).tasks)
      await agent.post(`/api/v1/me/onboarding/tasks/${x.id}/done`).expect(200);
    expect((await person(id)).board.completedOn).toBeNull(); // HR has not checked yet
    await as.hr.post(`/api/v1/people/${id}/information/approve`).expect(200);
    expect((await person(id)).board.completedOn).not.toBeNull();
    const feed = (await as.hr.get('/api/v1/notifications').expect(200)).body.items as {
      key: string;
    }[];
    expect(feed.map((x) => x.key)).toContain(`od:${id}`);
  });
});
