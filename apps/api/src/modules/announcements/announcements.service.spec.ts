import type { AnnouncementEntity } from '../../database/entities';
import { AudienceScope } from '../../database/enums';
import { type AnnouncementReader, announcementStatus, isVisibleTo } from './announcements.service';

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
