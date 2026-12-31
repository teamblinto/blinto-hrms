import { zodResolver } from '@hookform/resolvers/zod';
import { canAssignLeads, finalBy, fmt } from '@repo/domain';
import { EMPLOYMENT_TYPES, type MemberDetail, ROLES } from '@repo/types';
import { useRef } from 'react';
import { Controller, type FieldPath, useForm, useWatch } from 'react-hook-form';
import { useNavigate, useParams } from 'react-router-dom';
import { z } from 'zod';

import { Breadcrumb } from '@/design/breadcrumb';
import { Button } from '@/design/button';
import { Call } from '@/design/call';
import { Card } from '@/design/card';
import { DatePicker } from '@/design/date-picker';
import { Field, Input } from '@/design/field';
import { MESSAGES } from '@/design/messages';
import { PageHead } from '@/design/page-head';
import { Radio } from '@/design/radio';
import { Select } from '@/design/select';
import { useToast } from '@/design/toast-context';
import { useActor } from '@/features/auth';
import { useLeaveRules } from '@/features/leave';
import { useOnboardingSetup } from '@/features/onboarding';
import { ApiError } from '@/lib/api-client';
import { useToday } from '@/lib/clock';

import { useCreateMember, useMember, useNextCode, useUpdateMember } from './api';
import { useDepartments } from './index';
import { OffboardingCard } from './offboarding';
import { ACCESS_LABEL, defaultEnd, endLabel, TYPE_LABEL, TYPES, typeHelp } from './people-text';

const END_AFTER_JOIN = 'End date must be after the joining date.';

/** `BLT-0018`: letters, a dash and a number (people.js `CODE_RE`). */
const CODE = /^[A-Za-z]{2,5}-\d{3,6}$/;
/** The checklist that fits the job. */
const MATCH = 'MATCH';

const schema = z
  .object({
    fullName: z.string().trim().min(1, MESSAGES.required),
    employeeCode: z
      .string()
      .trim()
      .min(1, MESSAGES.required)
      .regex(CODE, 'Use letters, a dash and a number, like BLT-0018.'),
    role: z.enum(ROLES),
    onboardingTemplateId: z.string(),
    hrChecklistId: z.string(),
    email: z.string().trim().min(1, MESSAGES.required).email(MESSAGES.email),
    phone: z.string(),
    jobTitle: z.string().trim().min(1, MESSAGES.required),
    departmentId: z.string().min(1, MESSAGES.required),
    employmentType: z.enum(EMPLOYMENT_TYPES),
    joinedOn: z.string().min(1, MESSAGES.required),
    trialEndsOn: z.string(),
    /** Employment is not ours to change (self or owner): skip its checks. */
    locked: z.boolean(),
  })
  .superRefine((v, ctx) => {
    if (v.locked || v.employmentType === 'FULL_TIME') return;
    if (!v.trialEndsOn)
      ctx.addIssue({ code: 'custom', path: ['trialEndsOn'], message: MESSAGES.required });
    else if (v.trialEndsOn <= v.joinedOn)
      ctx.addIssue({ code: 'custom', path: ['trialEndsOn'], message: END_AFTER_JOIN });
  });
type MemberForm = z.infer<typeof schema>;
const FIELDS = [
  'fullName',
  'employeeCode',
  'role',
  'email',
  'phone',
  'jobTitle',
  'departmentId',
  'employmentType',
  'joinedOn',
  'trialEndsOn',
  'onboardingTemplateId',
  'hrChecklistId',
] as const;

/** Add team member and edit details (people.js:61-115); `/workforce/new` and `/workforce/:id/edit`. */
export default function MemberFormPage(): React.JSX.Element | null {
  const { id } = useParams();
  const member = useMember(id);
  const next = useNextCode(!id);

  if (!id) return next.isPending ? null : <MemberForm code={next.data?.code ?? ''} />;
  if (member.isPending) return null;
  if (!member.data) {
    return (
      <>
        <PageHead title="Team member not found" />
        <Button href="/workforce">Back to team members</Button>
      </>
    );
  }
  if (!member.data.canEdit) {
    return (
      <>
        <PageHead title={`You can't edit ${member.data.fullName}`} />
        <p>Someone above them can change these details.</p>
        <p style={{ marginTop: 16 }}>
          <Button href="/workforce">Back to team members</Button>
        </p>
      </>
    );
  }

  return <MemberForm p={member.data} />;
}

function MemberForm({ p, code = '' }: { p?: MemberDetail; code?: string }): React.JSX.Element {
  const actor = useActor();
  const today = useToday();
  const toast = useToast();
  const navigate = useNavigate();
  const { data: departments = [] } = useDepartments();
  const { data: rules } = useLeaveRules();
  const { data: setup } = useOnboardingSetup(!p);
  const create = useCreateMember();
  const update = useUpdateMember(p?.id ?? '');
  const owner = p?.role === 'OWNER';
  const lock = !!p?.employmentLocked;
  const lead = p?.isLead ?? false;
  /** The automatic end date, replaced when the joining date moves (people.js:84-85). */
  const auto = useRef(p ? '' : defaultEnd(today));

  const {
    register,
    control,
    handleSubmit,
    getValues,
    setValue,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<MemberForm>({
    resolver: zodResolver(schema),
    defaultValues: {
      fullName: p?.legalName ?? '',
      employeeCode: p?.employeeCode ?? code,
      role: p?.role ?? 'EMPLOYEE',
      onboardingTemplateId: MATCH,
      hrChecklistId: MATCH,
      email: p?.email ?? '',
      phone: p?.phone ?? '',
      jobTitle: p?.jobTitle ?? '',
      departmentId: p?.departmentId ?? '',
      employmentType: p?.employmentType ?? 'PROBATION',
      joinedOn: p?.joinedOn ?? today,
      trialEndsOn: p ? (p.trialEndsOn ?? '') : defaultEnd(today),
      locked: lock || owner,
    },
  });
  const [t, joined, departmentId] = useWatch({
    control,
    name: ['employmentType', 'joinedOn', 'departmentId'],
  });
  const full = t === 'FULL_TIME';
  const manager = departments.find((d) => d.id === departmentId)?.lead;

  const pickType = (next: (typeof TYPES)[number]) => {
    setValue('employmentType', next);
    if (next === 'FULL_TIME') setValue('trialEndsOn', '');
    else if (!getValues('trialEndsOn')) {
      auto.current = defaultEnd(p ? today : joined || today);
      setValue('trialEndsOn', auto.current);
    }
  };

  const submit = handleSubmit(async (v) => {
    const body = {
      fullName: v.fullName.trim(),
      email: v.email.trim().toLowerCase(),
      phone: v.phone.trim() || null,
      jobTitle: v.jobTitle.trim(),
      departmentId: v.departmentId,
      employeeCode: v.employeeCode.trim().toUpperCase(),
      employmentType: v.employmentType,
      joinedOn: v.joinedOn,
      trialEndsOn: v.employmentType === 'FULL_TIME' ? null : v.trialEndsOn,
    };
    try {
      if (p) {
        // The server ignores employment fields when they are locked (self, owner).
        await update.mutateAsync({
          ...body,
          ...(p.accessChoices.length && v.role !== p.role ? { role: v.role } : {}),
        });
        toast('Changes saved');
      } else {
        // The suggested ID may be taken by now; left as it is, the server gives the next free one.
        const { employeeCode, ...rest } = body;
        await create.mutateAsync({
          ...rest,
          ...(employeeCode === code ? {} : { employeeCode }),
          onboardingTemplateId: v.onboardingTemplateId === MATCH ? null : v.onboardingTemplateId,
          hrChecklistId: v.hrChecklistId === MATCH ? null : v.hrChecklistId,
        });
        toast(`${body.fullName} added to the team`);
      }
      void navigate('/workforce');
    } catch (cause) {
      const known = (cause instanceof ApiError ? Object.keys(cause.details ?? {}) : []).filter(
        (k): k is FieldPath<MemberForm> => (FIELDS as readonly string[]).includes(k),
      );
      if (cause instanceof ApiError && known.length) {
        for (const k of known) setError(k, { message: cause.fieldError(k) }, { shouldFocus: true });
      } else {
        toast(cause instanceof Error ? cause.message : String(cause));
      }
    }
  });

  return (
    <>
      <Breadcrumb
        items={[{ label: 'Team members', to: '/workforce' }]}
        current={p ? 'Edit details' : 'Add team member'}
      />
      <PageHead title={p ? p.fullName : 'Add team member'} />
      <form className="stack pform" noValidate onSubmit={(e) => void submit(e)}>
        <Card title="Personal details">
          <div className="body form">
            <Field label="Full name" error={errors.fullName?.message}>
              <Input required {...register('fullName')} />
            </Field>
            <Field
              label="Employee ID"
              error={errors.employeeCode?.message}
              help={
                p ? undefined : 'Next free number. Change it to match an existing ID if needed.'
              }
            >
              <Input required placeholder="BLT-0000" {...register('employeeCode')} />
            </Field>
            <Field label="Work email" error={errors.email?.message}>
              <Input type="email" required placeholder="name@company.com" {...register('email')} />
            </Field>
            <Field label="Phone number" optional error={errors.phone?.message}>
              <Input type="tel" placeholder="+880 1XXX XXXXXX" {...register('phone')} />
            </Field>
          </div>
        </Card>
        <Card title="Role">
          <div className="body form">
            <Field label="Job title" error={errors.jobTitle?.message}>
              <Input required {...register('jobTitle')} />
            </Field>
            {!p ? null : p.accessChoices.length ? (
              <Field
                label="System access"
                error={errors.role?.message}
                help="HR and Admin can manage people, leave and attendance. Line managers come from department leads."
              >
                <Controller
                  control={control}
                  name="role"
                  render={({ field }) => (
                    <Select
                      options={p.accessChoices.map((r) => ({ value: r, label: ACCESS_LABEL[r] }))}
                      value={field.value}
                      onChange={field.onChange}
                      onBlur={field.onBlur}
                      name={field.name}
                    />
                  )}
                />
              </Field>
            ) : (
              <Field
                label="System access"
                help={
                  owner
                    ? undefined
                    : p.id === actor.id
                      ? 'You cannot change your own access.'
                      : 'Admin or the Owner sets access.'
                }
              >
                <Input value={ACCESS_LABEL[p.role]} readOnly />
              </Field>
            )}
            <Field
              label="Department"
              error={errors.departmentId?.message}
              help={
                lead && p
                  ? `Leads ${p.departmentName ?? ''}. ${canAssignLeads(actor) ? 'Assign' : 'Admin or the Owner must assign'} a new lead before changing the department.`
                  : undefined
              }
            >
              <Controller
                control={control}
                name="departmentId"
                render={({ field }) => (
                  <Select
                    required
                    disabled={lead}
                    placeholder="Select department"
                    options={departments.map((d) => ({ value: d.id, label: d.name }))}
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    name={field.name}
                  />
                )}
              />
            </Field>
            {manager && manager.id !== p?.id ? (
              <p className="small full">Line manager: {manager.fullName}</p>
            ) : null}
          </div>
        </Card>
        {owner ? null : (
          <Card title="Employment">
            <div className="body form">
              <fieldset className="field full">
                <legend>Employment type</legend>
                <div className="radios">
                  {TYPES.map((x) => (
                    <Radio
                      key={x}
                      name="etype"
                      value={x}
                      checked={x === t}
                      disabled={lock}
                      onChange={() => {
                        pickType(x);
                      }}
                    >
                      {TYPE_LABEL[x]}
                    </Radio>
                  ))}
                </div>
                <span className="help">
                  {rules ? typeHelp(t, rules) : ''}
                  {p && t !== p.employmentType
                    ? ` Changes from ${TYPE_LABEL[p.employmentType]} when you save.`
                    : ''}
                </span>
              </fieldset>
              <Field label="Joining date" error={errors.joinedOn?.message}>
                <Controller
                  control={control}
                  name="joinedOn"
                  render={({ field }) => (
                    <DatePicker
                      required
                      disabled={lock}
                      value={field.value}
                      onChange={(d) => {
                        field.onChange(d);
                        // A new member's automatic end date follows the joining date.
                        if (!p && !full && getValues('trialEndsOn') === auto.current) {
                          auto.current = defaultEnd(d);
                          setValue('trialEndsOn', auto.current);
                        }
                      }}
                      onBlur={field.onBlur}
                      name={field.name}
                    />
                  )}
                />
              </Field>
              <div hidden={full}>
                <Field label={endLabel(t)} error={errors.trialEndsOn?.message}>
                  <Controller
                    control={control}
                    name="trialEndsOn"
                    render={({ field }) => (
                      <DatePicker
                        required={!full}
                        disabled={lock}
                        min={joined}
                        value={field.value}
                        onChange={field.onChange}
                        onBlur={field.onBlur}
                        name={field.name}
                      />
                    )}
                  />
                </Field>
              </div>
              {lock ? (
                <Call kind="info" className="full">
                  You can&apos;t change your own employment. {finalBy(actor)} can change it.
                </Call>
              ) : null}
              {p?.lastEmploymentChange ? (
                <p className="small full">
                  Last changed by {p.lastEmploymentChange.changedByName} on{' '}
                  {fmt(p.lastEmploymentChange.effectiveOn)}:{' '}
                  {TYPE_LABEL[p.lastEmploymentChange.fromType]} to{' '}
                  {TYPE_LABEL[p.lastEmploymentChange.toType]}.
                </p>
              ) : null}
            </div>
          </Card>
        )}
        {p ? null : (
          <Card title="Onboarding">
            <div className="body form">
              {(
                [
                  {
                    name: 'onboardingTemplateId',
                    label: 'Employee checklist',
                    list: setup?.templates,
                    help: 'What the new employee does. The HRMS opens after they fill in their information and finish it.',
                  },
                  {
                    name: 'hrChecklistId',
                    label: 'HR checklist',
                    list: setup?.checklists,
                    help: 'What HR prepares and explains. Only HR, Admin and the Owner see it.',
                  },
                ] as const
              ).map(({ name, label, list, help }) => (
                <Field key={name} label={label} help={help} error={errors[name]?.message}>
                  <Controller
                    control={control}
                    name={name}
                    render={({ field }) => (
                      <Select
                        options={[
                          { value: MATCH, label: 'Match department and job title' },
                          ...(list ?? []).map((x) => ({ value: x.id, label: x.name })),
                        ]}
                        value={field.value}
                        onChange={field.onChange}
                        onBlur={field.onBlur}
                        name={field.name}
                      />
                    )}
                  />
                </Field>
              ))}
            </div>
          </Card>
        )}
        {p ? <OffboardingCard p={p} /> : null}
        <div className="actions-row">
          <Button href="/workforce">Cancel</Button>
          <Button cls="pri" type="submit" disabled={isSubmitting}>
            {p ? 'Save changes' : 'Add team member'}
          </Button>
        </div>
      </form>
    </>
  );
}
