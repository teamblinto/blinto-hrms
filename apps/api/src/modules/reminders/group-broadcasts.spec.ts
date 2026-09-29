import { AnnouncementCategory, AudienceScope } from '../../database/enums';
import { ordinal } from '../calendar/calendar.service';
import {
  announcementText,
  anniversaryText,
  BROADCAST_MAX_AGE_MS,
  eventText,
  formatSpan,
  groupTestText,
  isAnnouncementPostable,
  isEventPostable,
  type PostableAnnouncement,
  type PostableEvent,
} from './group-broadcasts';

const NOW = new Date('2026-09-29T06:00:00Z');
const TODAY = '2026-09-29';
const TZ = 'Asia/Dhaka';
const TODAY_SPAN = { startDate: TODAY, endDate: TODAY };

function announcement(overrides: Partial<PostableAnnouncement> = {}): PostableAnnouncement {
  return {
    audienceScope: AudienceScope.ALL,
    publishAt: new Date(NOW.getTime() - 60_000),
    archivedAt: null,
    telegramPostedAt: null,
    ...overrides,
  };
}

function event(overrides: Partial<PostableEvent> = {}): PostableEvent {
  return {
    visibilityScope: AudienceScope.ALL,
    startDate: '2026-10-02',
    endDate: '2026-10-02',
    cancelledAt: null,
    telegramPostedAt: null,
    createdAt: new Date(NOW.getTime() - 60_000),
    ...overrides,
  };
}

describe('which announcements go to the group', () => {
  it('posts a released, organisation-wide announcement that is not over', () => {
    expect(isAnnouncementPostable(announcement(), TODAY_SPAN, NOW, TODAY)).toBe(true);
    expect(
      isAnnouncementPostable(
        announcement(),
        { startDate: '2026-10-05', endDate: '2026-10-05' },
        NOW,
        TODAY,
      ),
    ).toBe(true);
  });

  it('never posts a departmental one to a group the whole organisation reads', () => {
    expect(
      isAnnouncementPostable(
        announcement({ audienceScope: AudienceScope.DEPARTMENT }),
        TODAY_SPAN,
        NOW,
        TODAY,
      ),
    ).toBe(false);
  });

  it('does not post one twice', () => {
    expect(
      isAnnouncementPostable(announcement({ telegramPostedAt: NOW }), TODAY_SPAN, NOW, TODAY),
    ).toBe(false);
  });

  it('waits for a scheduled one to be released, and skips drafts and withdrawn ones', () => {
    const later = new Date(NOW.getTime() + 60_000);

    expect(isAnnouncementPostable(announcement({ publishAt: later }), TODAY_SPAN, NOW, TODAY)).toBe(
      false,
    );
    expect(isAnnouncementPostable(announcement({ publishAt: null }), null, NOW, TODAY)).toBe(false);
    expect(isAnnouncementPostable(announcement({ archivedAt: NOW }), TODAY_SPAN, NOW, TODAY)).toBe(
      false,
    );
  });

  it('does not post news about days that are already over', () => {
    expect(
      isAnnouncementPostable(
        announcement(),
        { startDate: '2026-09-20', endDate: '2026-09-20' },
        NOW,
        TODAY,
      ),
    ).toBe(false);
  });

  it('gives up on one released too long ago, so a newly connected group is not flooded', () => {
    const stale = new Date(NOW.getTime() - BROADCAST_MAX_AGE_MS - 1);

    expect(isAnnouncementPostable(announcement({ publishAt: stale }), TODAY_SPAN, NOW, TODAY)).toBe(
      false,
    );
  });
});

describe('which company events go to the group', () => {
  it('posts a new, organisation-wide event that is still to come or under way', () => {
    expect(isEventPostable(event(), NOW, TODAY)).toBe(true);
    expect(
      isEventPostable(event({ startDate: '2026-09-28', endDate: '2026-09-30' }), NOW, TODAY),
    ).toBe(true);
  });

  it('skips departmental, cancelled, already posted, past and stale events', () => {
    expect(isEventPostable(event({ visibilityScope: AudienceScope.DEPARTMENT }), NOW, TODAY)).toBe(
      false,
    );
    expect(isEventPostable(event({ cancelledAt: NOW }), NOW, TODAY)).toBe(false);
    expect(isEventPostable(event({ telegramPostedAt: NOW }), NOW, TODAY)).toBe(false);
    expect(
      isEventPostable(event({ startDate: '2026-09-01', endDate: '2026-09-02' }), NOW, TODAY),
    ).toBe(false);
    expect(
      isEventPostable(
        event({ createdAt: new Date(NOW.getTime() - BROADCAST_MAX_AGE_MS - 1) }),
        NOW,
        TODAY,
      ),
    ).toBe(false);
  });
});

describe('the messages', () => {
  it('names a single day, and both ends of a span the same way', () => {
    expect(formatSpan(TODAY_SPAN, TZ)).toBe('Tue, 29 Sept 2026');
    expect(formatSpan({ startDate: '2026-10-05', endDate: '2026-10-07' }, TZ)).toBe(
      'Mon, 5 Oct 2026 – Wed, 7 Oct 2026',
    );
  });

  it('escapes what came from the database and nothing else', () => {
    const text = announcementText(
      {
        title: 'Q3 <Results> & plans',
        body: 'Read me',
        category: AnnouncementCategory.GENERAL,
        span: TODAY_SPAN,
      },
      'Blinto',
      TZ,
    );

    expect(text).toContain('📢 <b>New Announcement</b>');
    expect(text).toContain('<b>Q3 &lt;Results&gt; &amp; plans</b>');
    expect(text).toContain('— Blinto HRMS');
  });

  it('marks an urgent announcement as urgent', () => {
    expect(
      announcementText(
        {
          title: 'Fire drill',
          body: 'Now',
          category: AnnouncementCategory.URGENT,
          span: TODAY_SPAN,
        },
        'Blinto',
        TZ,
      ),
    ).toContain('🚨 <b>Urgent Announcement</b>');
  });

  it('cuts a very long body short of Telegram’s limit', () => {
    const text = announcementText(
      {
        title: 'Handbook',
        body: 'x'.repeat(10_000),
        category: AnnouncementCategory.POLICY,
        span: TODAY_SPAN,
      },
      'Blinto',
      TZ,
    );

    expect(text.length).toBeLessThan(4096);
    expect(text).toContain('…');
  });

  it('gives an event its time and place when it has them', () => {
    const text = eventText(
      {
        title: 'Town hall',
        description: null,
        startDate: '2026-10-02',
        endDate: '2026-10-02',
        startTime: '15:00:00',
        endTime: '16:30:00',
        location: 'Main hall',
      },
      'Blinto',
      TZ,
    );

    expect(text).toContain('🗓️ <b>Company Event</b>');
    expect(text).toContain('🕒 15:00 – 16:30');
    expect(text).toContain('📍 Main hall');
  });

  it('congratulates one person by name, and several as a list', () => {
    expect(
      anniversaryText([{ name: 'Rafsan Ahmed', years: 3 }], TODAY, 'Blinto', TZ, ordinal),
    ).toContain('Congratulations to <b>Rafsan Ahmed</b> on their 3rd work anniversary!');

    const several = anniversaryText(
      [
        { name: 'Ayesha', years: 1 },
        { name: 'Imran', years: 2 },
      ],
      TODAY,
      'Blinto',
      TZ,
      ordinal,
    );

    expect(several).toContain('🎊 <b>Work Anniversaries</b>');
    expect(several).toContain('• <b>Ayesha</b> — 1st work anniversary');
    expect(several).toContain('• <b>Imran</b> — 2nd work anniversary');
  });

  it('says what a test message is for', () => {
    expect(groupTestText('Blinto')).toContain('connected to Blinto HRMS');
  });
});
