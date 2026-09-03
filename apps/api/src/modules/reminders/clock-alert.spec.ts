import { employeeAlertText, groupAlertText, type AnnouncedEmployee } from './clock-alert.service';

function employee(overrides: Partial<AnnouncedEmployee> = {}): AnnouncedEmployee {
  return {
    firstName: 'Mukta',
    lastName: 'Rahman',
    telegramChatId: null,
    ...overrides,
  };
}

describe('announcing a clock-in to the group', () => {
  it('names the person and the time', () => {
    expect(groupAlertText(employee(), 'IN', '8:42 am')).toContain('Mukta Rahman');
    expect(groupAlertText(employee(), 'IN', '8:42 am')).toContain('clocked in');
    expect(groupAlertText(employee(), 'IN', '8:42 am')).toContain('8:42 am');
    expect(groupAlertText(employee(), 'OUT', '5:35 pm')).toContain('clocked out');
  });

  it('never tells the group how late anybody was', () => {
    /*
     * The line this feature must not cross.
     *
     * Lateness is somebody's record rather than a shared fact about the day -- which is
     * exactly why the Late Today panel was restricted to HR and to their own card. A feed
     * that added "12m late" beside a name would undo that decision quietly, in the one place
     * where every colleague reads it.
     */
    const text = groupAlertText(employee(), 'IN', '9:12 am');

    expect(text).not.toMatch(/late/i);
    expect(text).not.toMatch(/\dm\b/);
  });

  it('mentions somebody properly once they have connected a chat', () => {
    // A `tg://user?id=` link pings them, and it works without an @username -- which is
    // optional on Telegram and changeable by its owner, so not something to depend on.
    const connected = groupAlertText(employee({ telegramChatId: '987654321' }), 'IN', '8:42 am');

    expect(connected).toContain('<a href="tg://user?id=987654321">Mukta Rahman</a>');
  });

  it('falls back to a plain name for somebody who has not', () => {
    // Reads identically in the chat; it simply does not tap through to anybody.
    const text = groupAlertText(employee(), 'IN', '8:42 am');

    expect(text).toContain('<b>Mukta Rahman</b>');
    expect(text).not.toContain('tg://user');
  });

  it('escapes a name that would otherwise break the message', () => {
    /*
     * Telegram parses this as HTML and rejects a malformed message outright, so an
     * unescaped `&` or `<` in somebody's name would mean that one person's arrivals silently
     * never appeared while everybody else's did.
     */
    const text = groupAlertText(
      employee({ firstName: 'Ali & Sons', lastName: '<Ltd>' }),
      'IN',
      '9:00 am',
    );

    expect(text).toContain('Ali &amp; Sons &lt;Ltd&gt;');
    expect(text).not.toContain('<Ltd>');
  });
});

describe('the receipt sent to the person who clocked', () => {
  it('addresses them rather than naming them', () => {
    expect(employeeAlertText('IN', '8:42 am')).toBe('✅ You clocked in at <b>8:42 am</b>');
    expect(employeeAlertText('OUT', '5:35 pm')).toBe('✅ You clocked out at <b>5:35 pm</b>');
  });
});
