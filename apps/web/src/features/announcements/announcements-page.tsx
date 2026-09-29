import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import pencilIcon from '@/assets/icons/pencil.svg';
import plusWhite from '@/assets/icons/plus-white.svg';
import trashIcon from '@/assets/icons/trash.svg';
import { Button, IconButton } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EnumBadge } from '@/components/ui/enum-badge';
import { EmptyState } from '@/components/ui/states';
import { Icon } from '@/components/ui/icon';
import { PageHeader } from '@/components/ui/page-header';
import { TableFooter } from '@/components/ui/pagination';
import { DataTable, TableHeadRow, TableRow, Td, Th } from '@/components/ui/table';
import { useAnnouncements, useArchiveAnnouncement } from '@/data/queries';
import type { Announcement } from '@/data/types';
import { can } from '@/features/auth/permissions';
import { useCurrentUser } from '@/features/auth/session-context';
import { useClearSection } from '@/features/notifications/use-clear-section';
import { TabStrip } from '@/features/settings/settings-shared';
import {
  formatDaySpan,
  isLifecycleTab,
  LIFECYCLE_TABS,
  type LifecycleTab,
  lifecycleQuery,
} from '@/lib/lifecycle';

import { BroadcastDialog } from './broadcast-dialog';

const PAGE_SIZE = 6;

/** A draft has no release time yet, so there is no date to render for it. */
function formatPublished(iso: string | null): { date: string; time: string } {
  if (!iso) {
    return { date: 'Not scheduled', time: '' };
  }

  const value = new Date(iso);

  return {
    date: value.toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' }),
    time: value.toLocaleTimeString('en-US', { hour: '2-digit', hour12: true, minute: '2-digit' }),
  };
}

export function AnnouncementsPage(): React.JSX.Element {
  // Visiting the section retires its sidebar count.
  useClearSection('ANNOUNCEMENT');

  const user = useCurrentUser();
  const canBroadcast = can(user, 'announcement:manage');

  const [page, setPage] = useState(1);
  const [broadcastOpen, setBroadcastOpen] = useState(false);
  const [editing, setEditing] = useState<Announcement | null>(null);

  // The tab lives in the URL, so "View all" from the dashboard, a bookmark and the back
  // button all land on the same view.
  const [searchParams, setSearchParams] = useSearchParams();
  const requested = searchParams.get('when');
  const tab: LifecycleTab = isLifecycleTab(requested) ? requested : 'all';

  function changeTab(next: string): void {
    setPage(1);
    setSearchParams(next === 'all' ? {} : { when: next }, { replace: true });
  }

  // Paging and the lifecycle filter both happen on the server, so the table shows one page
  // of exactly what was asked for rather than a slice of whatever the client loaded.
  const { data, isPending } = useAnnouncements(page, PAGE_SIZE, lifecycleQuery(tab));
  const archive = useArchiveAnnouncement();

  const announcements = data?.items ?? [];
  const total = data?.total ?? 0;
  const pageCount = data?.totalPages ?? 1;

  return (
    <>
      <PageHeader
        title="Announcements"
        description="Everything broadcast to the organisation, newest first — current, upcoming and past."
        actions={
          canBroadcast ? (
            <Button
              className="rounded-lg"
              onClick={() => setBroadcastOpen(true)}
              leadingIcon={<Icon src={plusWhite} size={12} />}
            >
              New Announcement
            </Button>
          ) : null
        }
      />

      <div className="mb-4">
        <TabStrip
          label="Show announcements"
          tabs={LIFECYCLE_TABS}
          active={tab}
          onChange={changeTab}
        />
      </div>

      <Card className="overflow-hidden">
        <DataTable
          label="Announcements"
          minWidth={900}
          head={
            <TableHeadRow className="bg-surface-subtle">
              <Th className="pl-6 text-xl text-ink-800">Subject</Th>
              <Th className="text-xl text-ink-800">Audience</Th>
              <Th className="text-xl text-ink-800">Date</Th>
              <Th className="text-xl text-ink-800">Status</Th>
              <Th className="pr-6 text-right text-xl text-ink-800">Action</Th>
            </TableHeadRow>
          }
        >
          {announcements.map((announcement) => {
            const published = formatPublished(announcement.publishedAt);

            return (
              <TableRow key={announcement.id}>
                <Td label="Subject" className="max-w-[420px] pl-6">
                  <p className="font-bold text-ink-800">{announcement.subject}</p>
                  <p className="mt-1 text-sm text-ink-500">{announcement.summary}</p>
                </Td>
                <Td label="Audience" className="text-ink-700">
                  {announcement.audience}
                </Td>
                <Td label="Date">
                  <span className="block text-ink-700">{published.date}</span>
                  <span className="block text-sm text-ink-400">{published.time}</span>
                  {announcement.effectiveFrom ? (
                    <span className="mt-1 block text-sm text-ink-500">
                      For {formatDaySpan(announcement.effectiveFrom, announcement.effectiveUntil)}
                    </span>
                  ) : null}
                </Td>
                <Td label="Status">
                  <span className="flex flex-wrap gap-1.5">
                    {/* Where it sits relative to today, which is what a reader asks first. */}
                    {announcement.lifecycle ? (
                      <EnumBadge value={announcement.lifecycle} dot />
                    ) : null}
                    {/* The release state only while it is not simply out: a draft or a
                        scheduled item is something its author needs flagged. */}
                    {announcement.status === 'live' ? null : (
                      <EnumBadge value={announcement.status} />
                    )}
                  </span>
                </Td>
                <Td className="pr-6">
                  {canBroadcast ? (
                    <span className="flex items-center justify-end gap-2">
                      <IconButton
                        label={`Edit ${announcement.subject}`}
                        onClick={() => setEditing(announcement)}
                      >
                        <Icon src={pencilIcon} size={16} />
                      </IconButton>
                      <IconButton
                        label={`Withdraw ${announcement.subject}`}
                        disabled={archive.isPending}
                        onClick={() => {
                          archive.mutate(announcement.id);
                        }}
                      >
                        <Icon src={trashIcon} size={16} />
                      </IconButton>
                    </span>
                  ) : null}
                </Td>
              </TableRow>
            );
          })}
        </DataTable>

        {!isPending && announcements.length === 0 ? (
          tab === 'all' ? (
            <EmptyState
              title="Nothing announced yet"
              description={
                canBroadcast
                  ? 'Use New Announcement to broadcast something to the organisation.'
                  : 'Announcements from HR and administrators will appear here.'
              }
            />
          ) : (
            <EmptyState
              title={`No ${tab} announcements`}
              description="Try another tab to see the rest."
            />
          )
        ) : null}

        <TableFooter
          page={page}
          pageCount={pageCount}
          pageSize={PAGE_SIZE}
          total={total}
          onPageChange={setPage}
          className="border-t border-line-300"
        />
      </Card>

      {/* Mounted only while open and keyed by what it is editing, so each opening starts
          from the right values rather than the previous announcement's. */}
      {broadcastOpen || editing ? (
        <BroadcastDialog
          key={editing?.id ?? 'new'}
          open
          announcement={editing}
          onClose={() => {
            setBroadcastOpen(false);
            setEditing(null);
          }}
        />
      ) : null}
    </>
  );
}
