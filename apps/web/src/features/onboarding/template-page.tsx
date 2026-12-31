import { dayLabel, docLine, usedFor } from '@repo/domain';
import type { TemplateTask } from '@repo/types';
import { useNavigate, useParams } from 'react-router-dom';

import { useDialog } from '@/app/dialog-url';
import { Breadcrumb } from '@/design/breadcrumb';
import { Button } from '@/design/button';
import { Card } from '@/design/card';
import { useConfirm } from '@/design/confirm-context';
import { Icon } from '@/design/icons';
import { PageHead } from '@/design/page-head';
import { Table, type TableRow } from '@/design/table';
import { useToast } from '@/design/toast-context';
import { errorText } from '@/lib/api-client';
import { runSave } from '@/lib/run-save';

import { useDeleteTemplate, useOnboardingSetup, useRemoveTemplateTask } from './api';
import { phaseOfDays, PHASES } from './text';

/** One template with its tasks (`templatePage`, onboarding.js). */
export default function TemplatePage(): React.JSX.Element | null {
  const { templateId = '' } = useParams();
  const navigate = useNavigate();
  const dialog = useDialog();
  const confirm = useConfirm();
  const toast = useToast();
  const { data } = useOnboardingSetup();
  const remove = useDeleteTemplate();
  const removeTask = useRemoveTemplateTask();
  if (!data) return null;
  const t = data.templates.find((x) => x.id === templateId);
  if (!t)
    return (
      <div className="card empty">
        <b>Template not found</b>
        <Button href="/onboarding?tab=tpl">Back to templates</Button>
      </div>
    );

  const fail = (cause: unknown) => {
    toast(errorText(cause));
  };
  const drop = (k: TemplateTask) => {
    void confirm({
      title: 'Remove this task?',
      text: `"${k.title}" is removed from the template. Checklists in use keep it.`,
      yes: 'Remove task',
    }).then((yes) => {
      if (!yes) return;
      runSave(removeTask, k.id, {
        onSuccess: () => {
          toast('Task removed');
        },
        onError: fail,
      });
    });
  };
  const list = [...t.tasks].sort((a, b) => a.dueDays - b.dueDays);
  const row = (k: TemplateTask): TableRow => {
    const doc = docLine(k.title, k.note);
    return {
      key: k.id,
      cells: [
        {
          className: 'wrap',
          content: (
            <>
              <strong>{k.title}</strong>
              {doc ? <small>{doc}</small> : null}
            </>
          ),
        },
        k.typeName,
        k.dueDays ? `${dayLabel(k.dueDays)} after joining` : 'On the joining day',
        <span key="a" className="acts">
          <Button
            cls="sm"
            icon="edit"
            href={dialog.href('otask', { id: `tpl-${t.id}|${k.id}` })}
            aria-label={`Edit ${k.title}`}
          >
            Edit
          </Button>
          <button
            type="button"
            className="iconbtn sm"
            aria-label={`Remove ${k.title}`}
            onClick={() => {
              drop(k);
            }}
          >
            <Icon name="del" size={16} />
          </button>
        </span>,
      ],
    };
  };
  const one = new Set(list.map((k) => phaseOfDays(k.dueDays))).size < 2;

  return (
    <>
      <Breadcrumb items={[{ label: 'Templates', to: '/onboarding?tab=tpl' }]} current={t.name} />
      <PageHead
        title={t.name}
        sub={`Used for: ${usedFor(t, data.templates.length)}`}
        right={
          <>
            <Button
              disabled={remove.isPending}
              onClick={() => {
                void confirm({
                  title: 'Delete this template?',
                  text: `${t.name} can't be used for new employees any more. Checklists in use stay.`,
                  yes: 'Delete template',
                }).then((yes) => {
                  if (!yes) return;
                  runSave(remove, t.id, {
                    onSuccess: () => {
                      toast('Template deleted');
                      void navigate('/onboarding?tab=tpl');
                    },
                    onError: fail,
                  });
                });
              }}
            >
              Delete
            </Button>
            <Button icon="edit" href={dialog.href('tpl', { id: t.id })}>
              Edit details
            </Button>
            <Button cls="pri" icon="plus" href={dialog.href('otask', { id: `tpl-${t.id}` })}>
              Add task
            </Button>
          </>
        }
      />
      <div className="grid">
        <Card title="Tasks">
          <Table
            columns={[
              { label: 'Task' },
              { label: 'Type' },
              { label: 'Due' },
              { label: 'Action', className: 'num' },
            ]}
            rows={
              one
                ? list.map(row)
                : PHASES.flatMap((name, i) => {
                    const l = list.filter((k) => phaseOfDays(k.dueDays) === i);
                    return l.length ? [{ key: name, cells: [], heading: name }, ...l.map(row)] : [];
                  })
            }
            empty="No tasks yet. Add the first one."
          />
        </Card>
      </div>
    </>
  );
}
