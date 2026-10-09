/**
 * Onboarding a new employee, and getting them into the team's Telegram group.
 *
 * Two contracts that meet in one checklist. The onboarding record is what HR enters when
 * somebody joins -- the documents they owe and whether their welcome gift has been handed
 * over -- and the team group is the one Telegram chat every employee is invited to. The
 * checklist an employee sees is built from both, so neither side needs to know the other's
 * storage.
 */

/**
 * Whether the welcome gift has been handed over.
 *
 * Three answers rather than a checkbox, because "no" means two different things: not yet,
 * which keeps onboarding open, and not applicable, which closes it. HR picks one; nothing is
 * typed.
 */
export const GIFT_STATUS_VALUES = ['HANDED_OVER', 'NOT_HANDED_OVER', 'NOT_APPLICABLE'] as const;

export type GiftStatus = (typeof GIFT_STATUS_VALUES)[number];

/** The longest a document's name may be. Long enough for "Signed NDA (both pages)". */
export const ONBOARDING_DOCUMENT_NAME_MAX = 120;

/** How many documents one person may be asked for. A checklist, not a filing system. */
export const ONBOARDING_DOCUMENTS_MAX = 30;

/** One document a new employee owes HR, and whether it has arrived. */
export interface OnboardingDocument {
  id: string;
  name: string;
  submitted: boolean;
  /** When HR ticked it, or null while it is outstanding. */
  submittedAt: string | null;
  /** Who ticked it, by name. Null while outstanding, or when that account has gone. */
  submittedByName: string | null;
}

/**
 * What each line of the checklist is about.
 *
 * `DOCUMENT` lines come from the onboarding record, one per document. The two Telegram lines
 * are read live from the employee's own account and from the team group, so they tick
 * themselves the moment the person connects or joins.
 */
export type OnboardingItemKind = 'DOCUMENT' | 'GIFT' | 'TELEGRAM_CONNECTED' | 'TELEGRAM_GROUP';

/**
 * Where one line stands.
 *
 * `NOT_APPLICABLE` is done, and shown as such: a gift that was never going to be given, or a
 * team group the organisation has not set up, must not hold onboarding open forever.
 */
export type OnboardingItemState = 'DONE' | 'PENDING' | 'NOT_APPLICABLE';

export interface OnboardingItem {
  /** Stable within one checklist: `document:<id>`, `gift`, `telegram-connected`, `telegram-group`. */
  key: string;
  kind: OnboardingItemKind;
  label: string;
  state: OnboardingItemState;
  /** When it was done, when that is known. */
  completedAt: string | null;
  /** Who did it, by name, when somebody other than the employee did. */
  completedByName: string | null;
}

/**
 * One person's onboarding, as both HR and the employee read it.
 *
 * `status` is derived from the items, never typed by anybody -- except that HR may close it
 * early, which is recorded as who and when, and may reopen it.
 */
export interface Onboarding {
  userId: string;
  status: 'IN_PROGRESS' | 'COMPLETED';
  /** True when HR chose "None" for documents, which hides the submitted list entirely. */
  documentsNotRequired: boolean;
  documents: OnboardingDocument[];
  giftStatus: GiftStatus;
  items: OnboardingItem[];
  doneCount: number;
  totalCount: number;
  startedAt: string;
  startedByName: string | null;
  completedAt: string | null;
  /** Null when it completed by itself, as the last item was ticked. */
  completedByName: string | null;
}

/**
 * The answer to "is there an onboarding?", wrapped so that "no" is a value.
 *
 * A bare `null` body is an empty response over HTTP, which a client cannot tell from a
 * failure; an object with a null field is unambiguous.
 */
export interface OnboardingResponse {
  onboarding: Onboarding | null;
}

/** One person still being onboarded, for the list HR works from. */
export interface OnboardingSummary {
  userId: string;
  fullName: string;
  employeeCode: string | null;
  avatarUrl: string | null;
  doneCount: number;
  totalCount: number;
  startedAt: string;
}

/** One document in a save. An `id` keeps an existing row; none adds one. */
export interface OnboardingDocumentInput {
  id?: string;
  name: string;
  submitted: boolean;
}

/**
 * Starting or editing someone's onboarding. The whole record each time, so a save is the
 * checklist as HR sees it on screen -- a document missing from the list is a document removed.
 */
export interface SaveOnboardingInput {
  documentsNotRequired: boolean;
  documents: OnboardingDocumentInput[];
  giftStatus: GiftStatus;
}

/**
 * Where one employee stands with the team group.
 *
 * - `NOT_CONFIGURED`: no team group is set up, so there is nothing to join.
 * - `NOT_CONNECTED`: they have not connected Telegram, so the bot cannot reach them.
 * - `NOT_INVITED`: connected, and no live invite -- never sent, expired, or revoked.
 * - `LINK_SENT`: an invite is waiting for them to tap it.
 * - `JOINED`: they are in the group.
 * - `LEFT`: they were in it, and left or were removed.
 */
export type TeamGroupState =
  'NOT_CONFIGURED' | 'NOT_CONNECTED' | 'NOT_INVITED' | 'LINK_SENT' | 'JOINED' | 'LEFT';

export interface TeamGroupStatus {
  state: TeamGroupState;
  /** The group's name, when one is set up. */
  groupTitle: string | null;
  /**
   * The invite link itself -- only ever to its own recipient, and only while it is live.
   * HR sees that one was sent and when it expires, never the link: it is the person's to use.
   */
  inviteLink: string | null;
  inviteExpiresAt: string | null;
  joinedAt: string | null;
}

/**
 * Whether the bot can actually invite people into the team group.
 *
 * Asked of Telegram rather than assumed: the bot must be an administrator there with the
 * right to invite users, and that is set inside Telegram where this application cannot see
 * it change.
 */
export interface TeamGroupHealth {
  /** A bot token is configured. */
  botConfigured: boolean;
  /** The group's name, or null when no team group is set. */
  groupTitle: string | null;
  botIsMember: boolean;
  botIsAdmin: boolean;
  canInviteUsers: boolean;
  /** Everything above holds: invites will work. */
  ready: boolean;
  /** What to do about it, in a sentence, when not ready. */
  problem: string | null;
}

/** What inviting everybody who is still outside the group did. */
export interface TeamGroupBulkInviteResult {
  invited: number;
  alreadyMembers: number;
  failed: number;
}
