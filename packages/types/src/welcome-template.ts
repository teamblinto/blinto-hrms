/**
 * The welcome messages the bot sends when a new joiner arrives in the team group, written by
 * an administrator in Settings.
 *
 * Shared by the API, which turns a message into Telegram's HTML, and the settings screen,
 * which previews it -- one parser, so what is previewed is what is sent.
 *
 * The language is deliberately small:
 * - `{name}`, `{firstName}` and the other fields below are filled in for each person.
 * - `*text*` is bold.
 * - A line naming a field that has no value -- somebody without a manager, say -- is left
 *   out whole, so a message never reads "Working with ." Blank lines left doubled by that
 *   are collapsed.
 */

export const WELCOME_FIELDS = [
  'name',
  'firstName',
  'company',
  'role',
  'designation',
  'department',
  'manager',
  'group',
] as const;

export type WelcomeField = (typeof WELCOME_FIELDS)[number];

/** What each field is, for the help under the editor. */
export const WELCOME_FIELD_HELP: Record<WelcomeField, string> = {
  name: 'Their full name. In the group it is a mention, so they are notified.',
  firstName: 'Their first name.',
  company: "Your organisation's name.",
  role: 'Designation and department together, e.g. "Software Engineer in Engineering".',
  designation: 'Their designation.',
  department: 'Their department.',
  manager: 'Their line manager.',
  group: "The team group's name.",
};

/** Long enough for a warm message, well inside Telegram's 4096 once names are filled in. */
export const WELCOME_TEMPLATE_MAX = 1500;

export const DEFAULT_GROUP_WELCOME = [
  '🎉 *Please welcome our newest teammate!*',
  '',
  'Everyone, say hello to {name} 👋',
  '💼 Joining {company} as {role}',
  '🤝 Working with {manager}',
  '',
  '{firstName}, we are thrilled to have you on board. Drop a hello and tell us a little about yourself! 🚀',
].join('\n');

export const DEFAULT_DIRECT_WELCOME = [
  '🥳 *You are in, {firstName}!*',
  '',
  'Welcome to *{group}*, the home of the {company} team on Telegram. I have just told everyone you arrived, so expect a few hellos 💬',
  '',
  '✨ Every great journey starts with a first step, and you have just taken yours. Ask questions, meet people, and enjoy your first days. We are really glad you chose us.',
  '',
  'Your onboarding checklist has ticked this one off for you ✅',
].join('\n');

/** One run of a line: literal text, or a field to fill in, either of them bold or not. */
export type WelcomeSegment =
  | { kind: 'text'; text: string; bold: boolean }
  | { kind: 'field'; field: WelcomeField; bold: boolean };

export type WelcomeValues = Partial<Record<WelcomeField, string | null>>;

const FIELD = /\{([A-Za-z]+)\}/g;
const BOLD = /\*([^*\n]+)\*/g;

function isField(value: string): value is WelcomeField {
  return (WELCOME_FIELDS as readonly string[]).includes(value);
}

/** Splits text on `{field}`, keeping unknown names as the literal text they are. */
function fieldsIn(text: string, bold: boolean): WelcomeSegment[] {
  const segments: WelcomeSegment[] = [];
  let last = 0;

  for (const match of text.matchAll(FIELD)) {
    const name = match[1] ?? '';

    if (!isField(name)) {
      continue;
    }

    if (match.index > last) {
      segments.push({ kind: 'text', text: text.slice(last, match.index), bold });
    }

    segments.push({ kind: 'field', field: name, bold });
    last = match.index + match[0].length;
  }

  if (last < text.length) {
    segments.push({ kind: 'text', text: text.slice(last), bold });
  }

  return segments;
}

/** One line of a template as segments. A lone `*` stays a literal asterisk. */
export function parseWelcomeLine(line: string): WelcomeSegment[] {
  const segments: WelcomeSegment[] = [];
  let last = 0;

  for (const match of line.matchAll(BOLD)) {
    if (match.index > last) {
      segments.push(...fieldsIn(line.slice(last, match.index), false));
    }

    segments.push(...fieldsIn(match[1] ?? '', true));
    last = match.index + match[0].length;
  }

  if (last < line.length) {
    segments.push(...fieldsIn(line.slice(last), false));
  }

  return segments;
}

function hasValue(value: string | null | undefined): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

function isBlank(line: WelcomeSegment[]): boolean {
  return line.every((segment) => segment.kind === 'text' && segment.text.trim() === '');
}

/**
 * A template ready to render: its lines as segments, with every line naming a field that
 * has no value left out, and the blank lines that leaves behind tidied.
 */
export function welcomeLines(template: string, values: WelcomeValues): WelcomeSegment[][] {
  const kept = template
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map(parseWelcomeLine)
    .filter((line) =>
      line.every((segment) => segment.kind === 'text' || hasValue(values[segment.field])),
    );

  const tidy: WelcomeSegment[][] = [];

  for (const line of kept) {
    const previous = tidy.at(-1);

    if (isBlank(line) && (previous === undefined || isBlank(previous))) {
      continue;
    }

    tidy.push(line);
  }

  while (tidy.length > 0 && isBlank(tidy.at(-1) ?? [])) {
    tidy.pop();
  }

  return tidy;
}

/** Why a template cannot be saved, or null when it can. */
export function welcomeTemplateProblem(template: string): string | null {
  if (template.trim() === '') {
    return 'Write a message, or reset it to the default.';
  }

  if (template.length > WELCOME_TEMPLATE_MAX) {
    return `Keep it under ${String(WELCOME_TEMPLATE_MAX)} characters.`;
  }

  const unknown = [...template.matchAll(FIELD)]
    .map((match) => match[1] ?? '')
    .filter((name) => !isField(name));

  if (unknown.length > 0) {
    return `{${unknown[0] ?? ''}} is not a placeholder. Use ${WELCOME_FIELDS.map((field) => `{${field}}`).join(', ')}.`;
  }

  return null;
}

/** "Software Engineer in Engineering", or whichever half is known, or null. */
export function welcomeRole(designation: string | null, department: string | null): string | null {
  if (designation && department) {
    return `${designation} in ${department}`;
  }

  return designation ?? department ?? null;
}
