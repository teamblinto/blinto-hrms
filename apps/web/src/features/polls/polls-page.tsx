import type { Poll } from '@repo/types';
import { useState } from 'react';

import plusWhite from '@/assets/icons/plus-white.svg';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Icon } from '@/components/ui/icon';
import { PageHeader } from '@/components/ui/page-header';
import { TableFooter } from '@/components/ui/pagination';
import { EmptyState, LoadingState } from '@/components/ui/states';
import { usePolls } from '@/data/queries';
import { can } from '@/features/auth/permissions';
import { useCurrentUser } from '@/features/auth/session-context';

import { PollCard } from './poll-card';
import { PollDialog } from './poll-dialog';

const PAGE_SIZE = 10;

/**
 * The poll board.
 *
 * Everyone reaches it, because a poll is put to the whole organisation and an employee who
 * could not open the page could not answer the question being asked of them. HR and
 * administrators additionally get the controls for running one.
 *
 * Cards rather than a table. A poll's content is its result -- a bar per answer with a
 * percentage against it -- and that does not fit a row without becoming a link to somewhere
 * the reader has to go to do the one thing the page is for.
 */
export function PollsPage(): React.JSX.Element {
  const user = useCurrentUser();
  const canManage = can(user, 'poll:manage');

  const [page, setPage] = useState(1);
  const [composing, setComposing] = useState(false);
  const [editing, setEditing] = useState<Poll | null>(null);

  // Paged on the server, so the page shows a page rather than a slice of whatever the client
  // happened to have loaded.
  const { data, isPending } = usePolls(page, PAGE_SIZE);

  const polls = data?.items ?? [];

  return (
    <>
      <PageHeader
        title="Polls"
        description="Questions put to the organisation. One vote each, and you can change your answer while a poll is open."
        actions={
          canManage ? (
            <Button
              className="rounded-lg"
              onClick={() => setComposing(true)}
              leadingIcon={<Icon src={plusWhite} size={12} />}
            >
              New Poll
            </Button>
          ) : null
        }
      />

      {isPending ? (
        <LoadingState cards={2} className="mt-6 xl:grid-cols-1" />
      ) : polls.length === 0 ? (
        <Card className="mt-6">
          <EmptyState
            title="No polls yet"
            description={
              canManage
                ? 'Use New Poll to ask the organisation something and see how the answers divide.'
                : 'Polls opened by HR and administrators will appear here for you to answer.'
            }
          />
        </Card>
      ) : (
        <div className="mt-6 flex flex-col gap-5">
          {polls.map((poll) => (
            <PollCard key={poll.id} poll={poll} canManage={canManage} onEdit={setEditing} />
          ))}

          <Card>
            <TableFooter
              page={page}
              pageCount={data?.totalPages ?? 1}
              pageSize={PAGE_SIZE}
              total={data?.total ?? 0}
              onPageChange={setPage}
            />
          </Card>
        </div>
      )}

      {/* Mounted only while open and keyed by what it is editing, so each opening starts from
          the right values rather than the previous poll's. */}
      {composing || editing ? (
        <PollDialog
          key={editing?.id ?? 'new'}
          poll={editing}
          onClose={() => {
            setComposing(false);
            setEditing(null);
          }}
        />
      ) : null}
    </>
  );
}
