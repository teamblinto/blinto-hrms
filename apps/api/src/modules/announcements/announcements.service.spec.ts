import { lifecycleOf } from '../../common/time/lifecycle';
import type { AnnouncementEntity } from '../../database/entities';
import { AudienceScope } from '../../database/enums';
import {
  type AnnouncementReader,
  announcementSpan,
  AnnouncementsService,
  announcementStatus,
  isVisibleTo,
} from './announcements.service';

/** An ordinary employee: no management capability, so only what is addressed to them. */
function reads(departmentId: string | null): AnnouncementReader {
  return { userId: 'reader-1', manages: false, departmentId };
}

const HOUR = 3_600_000;

function announcement(overrides: Partial<AnnouncementEntity> = {}): AnnouncementEntity {
  return {
    audienceScope: AudienceScope.ALL,
    departmentId: null,
    publishAt: new Date(Date.now() - HOUR),
    archivedAt: null,
    ...overrides,
  } as AnnouncementEntity;
}

describe('an announcement’s status', () => {
  it('is derived from the release time rather than stored', () => {
    // There is no status column to disagree with: the same row reports "scheduled" before
    // its release time and "live" after it, with nothing having to run in between.
    expect(announcementStatus(announcement({ publishAt: null }))).toBe('DRAFT');
    expect(announcementStatus(announcement({ publishAt: new Date(Date.now() + HOUR) }))).toBe(
      'SCHEDULED',
    );
    expect(announcementStatus(announcement({ publishAt: new Date(Date.now() - HOUR) }))).toBe(
      'LIVE',
    );
  });

  it('reports archived whatever the release time says', () => {
    // Withdrawing a live announcement has to take it down; a row that still read "live"
    // because its publish time is past would be one nobody could actually withdraw.
    expect(
      announcementStatus(
        announcement({ archivedAt: new Date(), publishAt: new Date(Date.now() - HOUR) }),
      ),
    ).toBe('ARCHIVED');
    expect(
      announcementStatus(
        announcement({ archivedAt: new Date(), publishAt: new Date(Date.now() + HOUR) }),
      ),
    ).toBe('ARCHIVED');
  });
});

describe('who may see an announcement', () => {
  const reader = reads('dept-eng');

  it('hides one that has not been released yet', () => {
    // A scheduled announcement readable before its time is an embargo that does not hold.
    expect(isVisibleTo(announcement({ publishAt: new Date(Date.now() + HOUR) }), reader)).toBe(
      false,
    );
    expect(isVisibleTo(announcement({ publishAt: null }), reader)).toBe(false);
  });

  it('shows an organisation-wide one to everybody', () => {
    expect(isVisibleTo(announcement({ audienceScope: AudienceScope.ALL }), reader)).toBe(true);
    expect(isVisibleTo(announcement({ audienceScope: AudienceScope.ALL }), reads(null))).toBe(true);
  });

  it('shows a departmental one only inside that department', () => {
    const departmental = announcement({
      audienceScope: AudienceScope.DEPARTMENT,
      departmentId: 'dept-eng',
    });

    expect(isVisibleTo(departmental, reader)).toBe(true);
    expect(isVisibleTo(departmental, reads('dept-design'))).toBe(false);
    // Somebody with no department is not in the addressed one either.
    expect(isVisibleTo(departmental, reads(null))).toBe(false);
  });

  it('needs both halves: addressed to you and actually released', () => {
    expect(
      isVisibleTo(
        announcement({
          audienceScope: AudienceScope.DEPARTMENT,
          departmentId: 'dept-eng',
          publishAt: new Date(Date.now() + HOUR),
        }),
        reader,
      ),
    ).toBe(false);
  });
});

describe('the days an announcement is about', () => {
  const dhaka = 'Asia/Dhaka';

  it('defaults to the release day, read in the organisation’s timezone', () => {
    // 19:30 UTC on the 28th is 01:30 on the 29th in Dhaka: released on the 29th there.
    const released = announcement({
      publishAt: new Date('2026-09-28T19:30:00Z'),
      effectiveFrom: null,
      effectiveUntil: null,
    });

    expect(announcementSpan(released, dhaka)).toEqual({
      startDate: '2026-09-29',
      endDate: '2026-09-29',
    });
  });

  it('uses the stated days when there are some', () => {
    expect(
      announcementSpan(
        announcement({ effectiveFrom: '2026-10-05', effectiveUntil: '2026-10-07' }),
        dhaka,
      ),
    ).toEqual({ startDate: '2026-10-05', endDate: '2026-10-07' });
  });

  it('runs from the release day to a stated last day', () => {
    expect(
      announcementSpan(
        announcement({
          publishAt: new Date('2026-09-29T04:00:00Z'),
          effectiveFrom: null,
          effectiveUntil: '2026-10-02',
        }),
        dhaka,
      ),
    ).toEqual({ startDate: '2026-09-29', endDate: '2026-10-02' });
  });

  it('is nothing for a draft that has not been given a day', () => {
    expect(
      announcementSpan(
        announcement({ publishAt: null, effectiveFrom: null, effectiveUntil: null }),
        dhaka,
      ),
    ).toBeNull();
  });

  it('decides the lifecycle the feature table describes', () => {
    const today = '2026-09-29';
    const about = (effectiveFrom: string) =>
      lifecycleOf(
        announcementSpan(announcement({ effectiveFrom, effectiveUntil: null }), dhaka) ?? {
          startDate: '',
          endDate: '',
        },
        today,
      );

    expect(about('2026-09-29')).toBe('CURRENT'); // Office closed today
    expect(about('2026-09-30')).toBe('UPCOMING'); // Team meeting
    expect(about('2026-10-05')).toBe('UPCOMING'); // Company picnic
    expect(about('2026-09-20')).toBe('PAST'); // Previous holiday notice
  });
});

/**
 * A query builder that records what it was asked, for checking that filtering happens in the
 * database rather than in the screen that reads the result.
 */
function recordingBuilder(rows: AnnouncementEntity[] = []) {
  const wheres: string[] = [];
  const parameters: Record<string, unknown> = {};
  const builder = {
    leftJoinAndSelect: () => builder,
    where: (clause: string) => (wheres.push(clause), builder),
    andWhere: (clause: string, params?: Record<string, unknown>) => {
      wheres.push(clause);
      Object.assign(parameters, params);
      return builder;
    },
    setParameters: (params: Record<string, unknown>) => (
      Object.assign(parameters, params),
      builder
    ),
    orderBy: () => builder,
    addOrderBy: () => builder,
    skip: () => builder,
    take: () => builder,
    limit: () => builder,
    getMany: () => Promise.resolve(rows),
    getManyAndCount: () => Promise.resolve([rows, rows.length]),
  };

  return { builder, wheres, parameters };
}

function serviceWith(recording: ReturnType<typeof recordingBuilder>) {
  const repository = { createQueryBuilder: () => recording.builder };
  const settings = { timezone: () => Promise.resolve('Asia/Dhaka') };

  return new AnnouncementsService(
    repository as never,
    {} as never,
    {} as never,
    {} as never,
    settings as never,
  );
}

describe('the dashboard feed', () => {
  it('asks the database for current and upcoming announcements only', async () => {
    const recording = recordingBuilder();

    await serviceWith(recording).feed(4, reads('dept-eng'));

    const lifecycle = recording.wheres.find((clause) => clause.includes(':today'));

    // Past announcements are excluded by the query itself, never trimmed afterwards.
    expect(lifecycle).toContain('>= :today');
    // The PAST clause is the only one written with a bare `<`.
    expect(lifecycle).not.toContain('< :today');
    expect(recording.parameters.tz).toBe('Asia/Dhaka');
    expect(recording.parameters.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // Still only what has been released, to the reader's audience.
    expect(recording.wheres).toContain('announcement.publish_at <= now()');
  });

  it('reports each announcement’s lifecycle alongside its release status', async () => {
    const recording = recordingBuilder([
      announcement({
        id: 'a-1',
        title: 'Company picnic',
        body: 'Bring a friend.',
        effectiveFrom: '2999-01-01',
        effectiveUntil: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      }),
    ]);

    const [item] = await serviceWith(recording).feed(4, reads(null));

    expect(item).toMatchObject({
      status: 'LIVE',
      lifecycle: 'UPCOMING',
      effectiveFrom: '2999-01-01',
    });
  });
});

describe('the full list', () => {
  it('applies a lifecycle filter in the query when one is asked for', async () => {
    const recording = recordingBuilder();

    await serviceWith(recording).list({ page: 1, pageSize: 6, lifecycle: ['PAST'] }, reads(null));

    expect(recording.wheres.some((clause) => clause.includes('< :today'))).toBe(true);
  });

  it('keeps every announcement, past ones included, when none is asked for', async () => {
    const recording = recordingBuilder();

    await serviceWith(recording).list({ page: 1, pageSize: 6 }, reads(null));

    expect(recording.wheres.some((clause) => clause.includes(':today'))).toBe(false);
  });
});
