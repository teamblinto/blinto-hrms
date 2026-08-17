import { useState } from 'react';

import pencilIcon from '@/assets/icons/pencil.svg';
import plusWhite from '@/assets/icons/plus-white.svg';
import trashIcon from '@/assets/icons/trash.svg';
import { isManager } from '@/app/navigation';
import { Badge, type BadgeTone } from '@/components/ui/badge';
import { Button, IconButton } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Icon } from '@/components/ui/icon';
import { TableFooter } from '@/components/ui/pagination';
import { DataTable, TableHeadRow, TableRow, Td, Th } from '@/components/ui/table';
import { ANNOUNCEMENTS } from '@/data/fixtures';
import type { Announcement } from '@/data/types';
import { useCurrentUser } from '@/features/auth/session-context';

import { BroadcastDialog } from './broadcast-dialog';

const STATUS_TONE: Record<Announcement['status'], BadgeTone> = {
  draft: 'neutral',
  live: 'success',
  scheduled: 'warning',
};

const PAGE_SIZE = 6;

function formatPublished(iso: string): { date: string; time: string } {
  const value = new Date(iso);

  return {
    date: value.toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' }),
    time: value.toLocaleTimeString('en-US', { hour: '2-digit', hour12: true, minute: '2-digit' }),
  };
}

export function AnnouncementsPage(): React.JSX.Element {
  const user = useCurrentUser();
  const canBroadcast = isManager(user.role);

  const [announcements, setAnnouncements] = useState<Announcement[]>(ANNOUNCEMENTS);
  const [page, setPage] = useState(1);
  const [broadcastOpen, setBroadcastOpen] = useState(false);

  const total = announcements.length;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  function remove(id: string): void {
    setAnnouncements((previous) => previous.filter((entry) => entry.id !== id));
  }

  return (
    <>
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-line-300 bg-surface-subtle px-6 py-6">
          <h1 className="font-display text-4xl font-bold text-ink-900">Active Announcements</h1>
          {canBroadcast ? (
            <Button
              size="sm"
              className="rounded-lg"
              onClick={() => setBroadcastOpen(true)}
              leadingIcon={<Icon src={plusWhite} size={12} />}
            >
              Create Event
            </Button>
          ) : null}
        </div>

        <DataTable
          label="Active announcements"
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
          {announcements.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((announcement) => {
            const published = formatPublished(announcement.publishedAt);

            return (
              <TableRow key={announcement.id}>
                <Td className="max-w-[420px] pl-6">
                  <p className="font-bold text-ink-800">{announcement.subject}</p>
                  <p className="mt-1 text-sm text-ink-500">{announcement.summary}</p>
                </Td>
                <Td className="text-ink-700">{announcement.audience}</Td>
                <Td>
                  <span className="block text-ink-700">{published.date}</span>
                  <span className="block text-sm text-ink-400">{published.time}</span>
                </Td>
                <Td>
                  <Badge tone={STATUS_TONE[announcement.status]} className="gap-1.5 capitalize">
                    <span aria-hidden="true" className="text-[8px]">
                      ●
                    </span>
                    {announcement.status}
                  </Badge>
                </Td>
                <Td className="pr-6">
                  <span className="flex items-center justify-end gap-2">
                    <IconButton label={`Edit ${announcement.subject}`}>
                      <Icon src={pencilIcon} size={16} />
                    </IconButton>
                    <IconButton
                      label={`Delete ${announcement.subject}`}
                      onClick={() => remove(announcement.id)}
                    >
                      <Icon src={trashIcon} size={16} />
                    </IconButton>
                  </span>
                </Td>
              </TableRow>
            );
          })}
        </DataTable>

        <TableFooter
          page={page}
          pageCount={pageCount}
          pageSize={PAGE_SIZE}
          total={total}
          onPageChange={setPage}
          className="border-t border-line-300"
        />
      </Card>

      <BroadcastDialog
        open={broadcastOpen}
        onClose={() => setBroadcastOpen(false)}
        onBroadcast={(announcement) => setAnnouncements((previous) => [announcement, ...previous])}
      />
    </>
  );
}
