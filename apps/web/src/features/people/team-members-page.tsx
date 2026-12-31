import { canAddMember, canAssignLeads, fmt } from '@repo/domain';
import type { MemberListItem } from '@repo/types';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';

import { useDialog } from '@/app/dialog-url';
import { Button } from '@/design/button';
import { Card } from '@/design/card';
import { Chip } from '@/design/chip';
import { Icon } from '@/design/icons';
import { Pill } from '@/design/pill';
import { Segmented } from '@/design/segmented';
import { Select } from '@/design/select';
import { Table } from '@/design/table';
import { Who } from '@/design/who';
import { useActor } from '@/features/auth';
import { useToday } from '@/lib/clock';
import { departmentNames } from '@/lib/departments';

import { useMembers } from './api';
import { useDepartments } from './index';
import { filterMembers, type MemberFilters, TYPE_LABEL, TYPES, typeCount } from './people-text';

/** Team members (people.js:22-31) with a Departments tab holding the leads card (people.js:45-48). */
export default function TeamMembersPage(): React.JSX.Element {
  const actor = useActor();
  const today = useToday();
  const [search, setSearch] = useSearchParams();
  const dep = search.get('tab') === 'depts';
  const { data: members = [] } = useMembers();
  const [f, setF] = useState<MemberFilters>({ q: '', dept: '', type: '' });
  const list = filterMembers(members, f);
  const active = members.filter((p) => !p.former);
  const of = f.type === 'FORMER' ? members.length - active.length : active.length;

  const employment = (p: MemberListItem) =>
    p.former ? (
      <Chip kind="bad">{p.lastWorkingDay ? `Left ${fmt(p.lastWorkingDay)}` : 'Former member'}</Chip>
    ) : p.role === 'OWNER' ? (
      <Chip kind="neutral">Owner</Chip>
    ) : (
      <>
        <Chip
          kind={
            p.employmentType === 'PROBATION'
              ? 'warn'
              : p.employmentType === 'INTERN'
                ? 'info'
                : 'ok'
          }
        >
          {TYPE_LABEL[p.employmentType]}
        </Chip>
        {p.employmentType !== 'FULL_TIME' && p.trialEndsOn ? (
          <>
            <br />
            <small>
              {p.trialEndsOn < today ? 'Ended' : 'Ends'} {fmt(p.trialEndsOn)}
            </small>
          </>
        ) : null}
      </>
    );

  const filters = (
    <>
      <label className="search sm">
        <Icon name="search" size={16} />
        <span className="sr">Search employees</span>
        <input
          value={f.q}
          placeholder="Search employees"
          onChange={(e) => {
            setF({ ...f, q: e.currentTarget.value });
          }}
        />
      </label>
      <Select
        filter
        label="Department"
        placeholder="All departments"
        options={departmentNames(active)}
        value={f.dept}
        onChange={(dept) => {
          setF({ ...f, dept });
        }}
      />
      <Select
        filter
        label="Employment type"
        placeholder="All types"
        options={[
          ...TYPES.map((t) => ({ value: t, label: TYPE_LABEL[t] })),
          { value: 'FORMER', label: 'Former members' },
        ]}
        value={f.type}
        onChange={(type) => {
          setF({ ...f, type: type as MemberFilters['type'] });
        }}
      />
    </>
  );

  // The tabs stay at the far right so they don't move when the button next to them changes.
  const head = (
    <div className="head wfhead">
      <h1>Team members</h1>
      <div className="right">
        {dep && canAssignLeads(actor) ? (
          <Button cls="pri" icon="plus" href="/workforce?d=dept&tab=depts">
            Add department
          </Button>
        ) : null}
        {!dep && canAddMember(actor) ? (
          <Button cls="pri" icon="addperson" href="/workforce/new">
            Add team member
          </Button>
        ) : null}
        <Segmented
          label="Team members view"
          options={[
            { value: '', label: 'Team members' },
            { value: 'depts', label: 'Departments' },
          ]}
          value={dep ? 'depts' : ''}
          onChange={(v) => {
            setSearch(v ? { tab: v } : {});
          }}
        />
      </div>
    </div>
  );

  if (dep)
    return (
      <>
        {head}
        <div className="grid">
          <LeadsCard />
        </div>
      </>
    );

  return (
    <>
      {head}
      <div className="pills">
        <Pill label="Total" value={active.length} />
        <Pill label="Full time" value={typeCount(members, 'FULL_TIME')} />
        <Pill label="Probation" value={typeCount(members, 'PROBATION')} />
        <Pill label="Intern" value={typeCount(members, 'INTERN')} />
      </div>
      <div className="grid">
        <Card title="All team members" right={filters} className="people">
          <Table
            columns={[
              { label: 'Employee' },
              { label: 'Department' },
              { label: 'Line manager' },
              { label: 'Employment' },
              { label: 'Joined' },
              { label: 'Action', className: 'num', hidden: true },
            ]}
            rows={list.map((p) => ({
              key: p.id,
              href: `/workforce/${p.id}`,
              className: 'rowlink',
              cells: [
                <Link
                  key="who"
                  className="wlink"
                  to={`/workforce/${p.id}`}
                  aria-label={`View ${p.fullName}`}
                >
                  <Who person={p} sub={p.jobTitle} />
                </Link>,
                p.otherDepartments?.length ? (
                  <div key="dept">
                    {p.departmentName}
                    <small className="also">
                      Also {p.otherDepartments.map((d) => d.name).join(', ')}
                    </small>
                  </div>
                ) : (
                  p.departmentName
                ),
                p.lineManager?.fullName ?? 'None',
                <div key="type">{employment(p)}</div>,
                `${p.joinedOn > today ? 'Starts ' : ''}${fmt(p.joinedOn)}`,
                p.canEdit ? (
                  <Button
                    key="edit"
                    cls="sm"
                    icon="edit"
                    href={`/workforce/${p.id}/edit`}
                    aria-label={`Edit ${p.fullName}`}
                  >
                    Edit
                  </Button>
                ) : null,
              ],
            }))}
            empty="No matching team members"
          />
          <div className="foot">
            Showing {list.length} of {of} {f.type === 'FORMER' ? 'former' : 'team'} members
          </div>
        </Card>
      </div>
    </>
  );
}

/** Department leads (people.js:45-48). */
function LeadsCard(): React.JSX.Element {
  const actor = useActor();
  const dialog = useDialog();
  const { data: departments = [] } = useDepartments();
  const canLead = canAssignLeads(actor);

  return (
    <Card
      title="Department leads"
      className="leads"
      right={canLead ? null : <span className="small">Assigned by Admin or the Owner</span>}
    >
      <Table
        columns={[
          { label: 'Department' },
          { label: 'Lead' },
          { label: 'Team members' },
          { label: 'Action', className: 'num', hidden: true },
        ]}
        rows={departments.map((d) => ({
          key: d.id,
          cells: [
            <strong key="name">{d.name}</strong>,
            d.lead ? (
              <Who key="lead" person={d.lead} sub={d.lead.jobTitle} />
            ) : (
              <Chip key="lead" kind="warn">
                No lead yet
              </Chip>
            ),
            String(d.memberCount),
            <span key="acts" className="acts">
              <Button
                cls="sm"
                icon="addperson"
                href={dialog.href('dmem', { id: d.id, tab: 'depts' })}
                aria-label={`Members of ${d.name}`}
              >
                Members
              </Button>
              {canLead ? (
                <Button
                  cls="sm"
                  href={dialog.href('lead', { id: d.id, tab: 'depts' })}
                  aria-label={`${d.lead ? 'Change' : 'Assign'} lead for ${d.name}`}
                >
                  {d.lead ? 'Change lead' : 'Assign lead'}
                </Button>
              ) : null}
            </span>,
          ],
        }))}
      />
    </Card>
  );
}
