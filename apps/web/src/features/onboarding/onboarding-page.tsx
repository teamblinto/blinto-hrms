import { canManage, fmt, usedFor } from '@repo/domain';
import type { HrChecklist, OnboardingOverview } from '@repo/types';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';

import { useDialog } from '@/app/dialog-url';
import { Button } from '@/design/button';
import { Card } from '@/design/card';
import { useConfirm } from '@/design/confirm-context';
import { Icon } from '@/design/icons';
import { PageHead } from '@/design/page-head';
import { Segmented } from '@/design/segmented';
import { Table } from '@/design/table';
import { useToast } from '@/design/toast-context';
import { Who } from '@/design/who';
import { useActor } from '@/features/auth';
import { errorText } from '@/lib/api-client';
import { runSave } from '@/lib/run-save';

import { useDeleteHrList, useMyOnboarding, useOnboardingOverview, useOnboardingSetup } from './api';
import { HrCard } from './hr-checklist';
import { Progress } from './progress';
import { TaskFilter, TaskTable } from './task-table';
import { isFull, type TaskView } from './text';

/** Onboarding (onboarding.js): HR's work and templates; a new employee sees their own list. */
export default function OnboardingPage(): React.JSX.Element {
  return canManage(useActor()) ? <HrPage /> : <MyPage />;
}

function MyPage(): React.JSX.Element | null {
  const { data } = useMyOnboarding();
  const [view, setView] = useState<TaskView>('');
  if (!data) return null;
  const b = data.board;

  return (
    <>
      <PageHead title="Onboarding" />
      {b ? (
        <>
          <div className="card obbar">
            <b>{isFull(b) ? 'All done' : 'Progress'}</b>
            <Progress done={b.done} total={b.total} />
          </div>
          <div className="grid">
            <Card
              title="Your first day"
              className="obt"
              right={<TaskFilter board={b} view={view} onChange={setView} />}
            >
              <TaskTable board={b} view={view} />
            </Card>
          </div>
        </>
      ) : (
        <div className="card empty">
          <b>No onboarding tasks</b>
          <p>You have finished everything assigned to you.</p>
        </div>
      )}
    </>
  );
}

function HrPage(): React.JSX.Element {
  const [search, setSearch] = useSearchParams();
  const templates = search.get('tab') === 'tpl';

  return (
    <>
      <div className="head wfhead">
        <h1>Onboarding</h1>
        <div className="right">
          {templates ? (
            <Button cls="pri" icon="plus" href="/onboarding?d=tpl&tab=tpl">
              New template
            </Button>
          ) : null}
          <Segmented
            label="Onboarding view"
            options={[
              { value: '', label: 'To do' },
              { value: 'tpl', label: 'Templates' },
            ]}
            value={templates ? 'tpl' : ''}
            onChange={(v) => {
              setSearch(v ? { tab: v } : {});
            }}
          />
        </div>
      </div>
      {templates ? <Templates /> : <ToDo />}
    </>
  );
}

const NewHrList = ({ tab }: { tab: string }): React.JSX.Element => {
  const dialog = useDialog();

  return (
    <Button cls="sm" icon="plus" href={dialog.href('hrlist', tab ? { tab } : {})}>
      New HR checklist
    </Button>
  );
};

/** What new employees sent and HR has not checked yet (`checkCard`). */
function CheckCard({ list }: { list: OnboardingOverview['toCheck'] }): React.JSX.Element | null {
  if (!list.length) return null;

  return (
    <div className="grid">
      <Card title="Waiting for your check">
        <Table
          columns={[
            { label: 'Employee' },
            { label: 'What they sent' },
            { label: 'Checklist' },
            { label: 'Sent on' },
            { label: 'Action', className: 'num' },
          ]}
          rows={list.map((x) => ({
            key: x.person.id,
            cells: [
              <Who key="who" person={x.person} sub={x.person.jobTitle} />,
              { content: 'Employee information', className: 'wrap' },
              x.total === null ? (
                'No checklist'
              ) : (
                <Progress key="p" done={x.done ?? 0} total={x.total} />
              ),
              fmt(x.sentOn),
              // Check opens the person's checklist, so HR sees everything that is done and left.
              <Button
                key="a"
                cls="sm pri"
                href={`/${x.total === null ? 'workforce' : 'onboarding'}/${x.person.id}`}
                aria-label={`Check Employee information from ${x.person.fullName}`}
              >
                Check
              </Button>,
            ],
          }))}
        />
      </Card>
    </div>
  );
}

function ToDo(): React.JSX.Element | null {
  const { data } = useOnboardingOverview();
  if (!data) return null;
  if (!data.toCheck.length && !data.hr.length)
    return (
      <div className="card empty">
        <b>Nothing to do now</b>
        <p>Information to check shows here. To see a checklist, open the person in Team members.</p>
        <Button href="/workforce">Open Team members</Button>
      </div>
    );

  return (
    <>
      <CheckCard list={data.toCheck} />
      <HrCard
        list={data.hr}
        lists={data.checklists.length}
        right={
          <>
            <Button cls="sm" href="/onboarding?tab=tpl">
              All checklists
            </Button>
            <NewHrList tab="" />
          </>
        }
      />
    </>
  );
}

/** The Templates tab: checklists for employees and for HR (`templatesTab`, `hrTemplate`). */
function Templates(): React.JSX.Element | null {
  const { data } = useOnboardingSetup();
  if (!data) return null;
  const { templates, checklists } = data;

  return (
    <>
      <div className="grid">
        <Card title="Employee checklists">
          <Table
            columns={[
              { label: 'Template' },
              { label: 'Used for' },
              { label: 'Tasks' },
              { label: 'Active checklists' },
              { label: 'Action', className: 'num' },
            ]}
            rows={templates.map((t) => {
              const to = `/onboarding/templates/${t.id}`;
              return {
                key: t.id,
                href: to,
                className: 'rowlink',
                cells: [
                  <Link key="n" className="wlink" to={to}>
                    <strong>{t.name}</strong>
                  </Link>,
                  usedFor(t, templates.length),
                  String(t.tasks.length),
                  String(t.active),
                  <span key="a" className="acts">
                    <Button cls="sm" icon="edit" href={to} aria-label={`Edit tasks of ${t.name}`}>
                      Edit tasks
                    </Button>
                  </span>,
                ],
              };
            })}
            empty="No templates yet"
          />
          <div className="foot">
            A new employee gets the checklist for their job title, then their department, then the
            one for everyone else.
          </div>
        </Card>
      </div>
      <HrLists lists={checklists} />
    </>
  );
}

function HrLists({ lists }: { lists: HrChecklist[] }): React.JSX.Element {
  const dialog = useDialog();
  const confirm = useConfirm();
  const toast = useToast();
  const remove = useDeleteHrList();

  return (
    <div className="grid">
      <Card title="HR checklists" right={<NewHrList tab="tpl" />}>
        <Table
          columns={[
            { label: 'Checklist' },
            { label: 'Used for' },
            { label: 'Items' },
            { label: 'In progress' },
            { label: 'Action', className: 'num' },
          ]}
          rows={lists.map((l) => {
            const to = dialog.href('hrlist', { id: l.id, tab: 'tpl' });
            return {
              key: l.id,
              href: to,
              className: 'rowlink',
              cells: [
                <Link key="n" className="wlink" to={to}>
                  <strong>{l.name}</strong>
                </Link>,
                usedFor(l, lists.length),
                String(l.items.length),
                String(l.inProgress),
                <span key="a" className="acts">
                  <Button cls="sm" icon="edit" href={to} aria-label={`Edit ${l.name}`}>
                    Edit list
                  </Button>
                  {l.general ? null : (
                    <button
                      type="button"
                      className="iconbtn sm"
                      aria-label={`Delete ${l.name}`}
                      disabled={remove.isPending}
                      onClick={() => {
                        void confirm({
                          title: 'Delete this HR checklist?',
                          text: `${l.name} will be removed. Checklists in progress move to the next one that fits. Items already ticked stay.`,
                          yes: 'Delete checklist',
                        }).then((yes) => {
                          if (!yes) return;
                          runSave(remove, l.id, {
                            onSuccess: () => {
                              toast('HR checklist deleted');
                            },
                            onError: (cause) => {
                              toast(errorText(cause));
                            },
                          });
                        });
                      }}
                    >
                      <Icon name="del" size={16} />
                    </button>
                  )}
                </span>,
              ],
            };
          })}
        />
      </Card>
    </div>
  );
}
