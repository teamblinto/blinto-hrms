import { BadRequestException } from '@nestjs/common';
import {
  DEFAULT_DIRECT_WELCOME,
  DEFAULT_GROUP_WELCOME,
  WELCOME_TEMPLATE_MAX,
  welcomeLines,
  welcomeRole,
  welcomeTemplateProblem,
  type WelcomeValues,
} from '@repo/types';

import { storedWelcome } from '../configuration/configuration.controller';
import { renderWelcome, type WelcomePerson } from './team-group.service';

const PERSON: WelcomePerson = {
  telegramUserId: '42',
  firstName: 'Imran',
  fullName: 'Imran Hossain',
  designation: 'Software Engineer',
  department: 'Engineering',
  managerName: 'Tanvir Ahmed',
};

/** A template's lines as plain text, the way the preview reads them. */
function plain(template: string, values: WelcomeValues): string[] {
  return welcomeLines(template, values).map((line) =>
    line
      .map((segment) => (segment.kind === 'text' ? segment.text : (values[segment.field] ?? '')))
      .join(''),
  );
}

describe('the welcome message language', () => {
  it('fills in each placeholder', () => {
    expect(
      plain('Hi {firstName} from {company}', { firstName: 'Imran', company: 'Blinto' }),
    ).toEqual(['Hi Imran from Blinto']);
  });

  it('leaves out a line whose placeholder has no value, and the gap it leaves', () => {
    expect(
      plain('Hello {name}\n\n🤝 Working with {manager}\n\nBye', { name: 'Imran', manager: null }),
    ).toEqual(['Hello Imran', '', 'Bye']);
  });

  it('drops blank lines at the end and doubled ones in the middle', () => {
    expect(plain('\n\nA\n\n\n\nB\n\n', {})).toEqual(['A', '', 'B']);
  });

  it('marks *text* bold, placeholders inside it too, and leaves a lone * alone', () => {
    const [line] = welcomeLines('*Hi {firstName}!* 5 * 3', { firstName: 'Imran' });

    expect(line).toEqual([
      { kind: 'text', text: 'Hi ', bold: true },
      { kind: 'field', field: 'firstName', bold: true },
      { kind: 'text', text: '!', bold: true },
      { kind: 'text', text: ' 5 * 3', bold: false },
    ]);
  });

  it('accepts the defaults', () => {
    expect(welcomeTemplateProblem(DEFAULT_GROUP_WELCOME)).toBeNull();
    expect(welcomeTemplateProblem(DEFAULT_DIRECT_WELCOME)).toBeNull();
  });

  it.each([
    ['   ', /Write a message/],
    ['x'.repeat(WELCOME_TEMPLATE_MAX + 1), /under 1500/],
    ['Hello {fullname}', /\{fullname\} is not a placeholder/],
  ])('refuses %#', (template, problem) => {
    expect(welcomeTemplateProblem(template)).toMatch(problem);
  });

  it.each([
    ['Software Engineer', 'Engineering', 'Software Engineer in Engineering'],
    ['Software Engineer', null, 'Software Engineer'],
    [null, 'Engineering', 'Engineering'],
    [null, null, null],
  ])('describes the role from %s and %s', (designation, department, role) => {
    expect(welcomeRole(designation, department)).toBe(role);
  });
});

describe('a welcome message as Telegram receives it', () => {
  it('reads like the screenshot by default, with a mention', () => {
    const text = renderWelcome(DEFAULT_GROUP_WELCOME, PERSON, 'Blinto', 'Blinto Team');

    expect(text).toContain('<b>Please welcome our newest teammate!</b>');
    expect(text).toContain('say hello to <a href="tg://user?id=42">Imran Hossain</a>');
    expect(text).toContain('Joining Blinto as Software Engineer in Engineering');
    expect(text).toContain('Working with Tanvir Ahmed');
  });

  it("escapes both the administrator's text and the person's details", () => {
    const text = renderWelcome(
      'Hi <team> & {firstName} *{designation}*',
      { ...PERSON, firstName: 'A<B>', designation: 'R&D' },
      'Blinto',
      'Team',
    );

    expect(text).toBe('Hi &lt;team&gt; &amp; A&lt;B&gt; <b>R&amp;D</b>');
  });
});

describe('saving a welcome message', () => {
  it('stores null for the default, asked for or written out identically', () => {
    expect(storedWelcome(null, DEFAULT_GROUP_WELCOME, 'Group')).toBeNull();
    expect(
      storedWelcome(`${DEFAULT_GROUP_WELCOME}\n\n`, DEFAULT_GROUP_WELCOME, 'Group'),
    ).toBeNull();
    expect(
      storedWelcome(DEFAULT_GROUP_WELCOME.replace(/\n/g, '\r\n'), DEFAULT_GROUP_WELCOME, 'Group'),
    ).toBeNull();
  });

  it('stores a changed message, with its line endings tidied', () => {
    expect(storedWelcome('Hi {name}\r\nWelcome!  \n', DEFAULT_GROUP_WELCOME, 'Group')).toBe(
      'Hi {name}\nWelcome!',
    );
  });

  it('refuses a message that cannot be sent, naming which one', () => {
    let refusal: unknown;

    try {
      storedWelcome('Hi {fullname}', DEFAULT_GROUP_WELCOME, 'The group welcome');
    } catch (error) {
      refusal = error;
    }

    expect(refusal).toBeInstanceOf(BadRequestException);
    expect((refusal as BadRequestException).getResponse()).toMatchObject({
      code: 'WELCOME_TEMPLATE_INVALID',
    });
    expect(((refusal as BadRequestException).getResponse() as { message: string }).message).toMatch(
      /^The group welcome: \{fullname\}/,
    );
  });
});
