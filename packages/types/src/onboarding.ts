import type { IsoDate, PersonRef } from './common';

export const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] as const;
export const RELATIONS = [
  'Father',
  'Mother',
  'Spouse',
  'Brother',
  'Sister',
  'Son',
  'Daughter',
  'Relative',
  'Friend',
] as const;

/** Personal information: only the person and HR, Admin or Owner above them can read it. */
export interface InformationFields {
  phone: string;
  bloodGroup: string;
  birthDate: IsoDate;
  address: string;
  emergencyPhone: string;
  relation: string;
}

/** CHECK waits for HR, AGAIN = HR asked for a change. */
export type InformationStatus = 'MISSING' | 'CHECK' | 'AGAIN' | 'DONE';

export interface InformationState {
  status: InformationStatus;
  sentOn: IsoDate | null;
  askedNote: string | null;
  askedOn: IsoDate | null;
  approvedByName: string | null;
  approvedOn: IsoDate | null;
  remindedOn: IsoDate | null;
}

export interface MyInformation extends InformationState {
  phone: string | null; // the number on file, also before the rest is filled in
  fields: InformationFields | null;
}

export interface PersonInformation extends MyInformation {
  person: PersonRef;
  locked: boolean; // a new employee who cannot use the other pages yet
  canCheck: boolean;
  canRemind: boolean;
}

export interface AskAgainRequest {
  note: string;
}

/** The one page a new employee can open now; null once the HRMS is open for them. */
export type FirstDayGate = 'INFORMATION' | 'READING' | null;

/** What finishing a task means: mark it done, or read it. */
export type TaskKind = 'TODO' | 'READ';

export interface TaskType {
  id: string;
  name: string;
  kind: TaskKind;
  uses: number; // a type in use can only be renamed
}

export interface OnboardingTask {
  id: string;
  title: string;
  typeId: string;
  kind: TaskKind;
  note: string | null; // HR's instructions, with links
  builtin: 'TEAM' | null; // text the HRMS writes: "Your team and who to ask"
  free: boolean; // does not keep the HRMS locked
  dueOn: IsoDate;
  phase: 0 | 1 | 2 | 3; // day 1, first week, first month, later
  state: 'PENDING' | 'OVERDUE' | 'DONE';
  doneOn: IsoDate | null;
  doneByName: string | null; // when someone else marked it done
  givenOn: IsoDate;
  givenByName: string;
  followedUpOn: IsoDate | null;
}

export interface OnboardingBoard {
  person: PersonRef;
  startsOn: IsoDate;
  templateName: string;
  givenOn: IsoDate;
  givenByName: string;
  information: InformationState;
  tasks: OnboardingTask[];
  done: number; // tasks plus the employee information
  total: number;
  completedOn: IsoDate | null;
}

/** "Your team and who to ask". */
export interface TeamInfo {
  departmentName: string | null;
  jobTitle: string | null;
  managerName: string | null;
  hrName: string | null;
  hrDepartmentName: string | null;
}

export interface MyOnboarding {
  board: OnboardingBoard | null;
  team: TeamInfo;
}

/** 0 before they start, 1 first day, 2 first week. */
export type HrPhase = 0 | 1 | 2;

export interface HrItem {
  id: string;
  title: string;
  phase: HrPhase;
  doneOn: IsoDate | null;
  doneByName: string | null;
}

/** HR's own list for one new employee. */
export interface HrProgress {
  person: PersonRef;
  startsOn: IsoDate;
  checklistId: string | null;
  checklistName: string;
  items: HrItem[];
}

export interface OnboardingOverview {
  toCheck: { person: PersonRef; sentOn: IsoDate; done: number | null; total: number | null }[];
  hr: HrProgress[]; // with something left, or finished today
  checklists: { id: string; name: string }[];
}

export interface PersonOnboarding {
  board: OnboardingBoard;
  hr: HrProgress;
  /** Why the HRMS is still locked for them; null when it is open. */
  waiting: { left: number; onlyRead: boolean; empty: boolean } | null;
  team: TeamInfo;
  checklists: { id: string; name: string }[];
}

export interface TemplateTask {
  id: string;
  title: string;
  typeId: string;
  typeName: string;
  kind: TaskKind;
  note: string | null;
  builtin: 'TEAM' | null;
  free: boolean;
  dueDays: number; // after joining
}

/** Who a template or HR checklist is for; both empty = everyone else. */
export interface JobMatch {
  departmentId: string | null;
  departmentName: string | null;
  jobTitle: string | null;
}

export interface OnboardingTemplate extends JobMatch {
  id: string;
  name: string;
  tasks: TemplateTask[];
  active: number; // checklists in use with something left
}

export interface HrChecklist extends JobMatch {
  id: string;
  name: string;
  general: boolean; // the one that always stays
  items: { id: string; title: string; phase: HrPhase }[];
  inProgress: number;
}

export interface OnboardingSetup {
  templates: OnboardingTemplate[];
  types: TaskType[];
  checklists: HrChecklist[];
  jobTitles: string[];
}

export interface SaveTemplateRequest {
  name: string;
  departmentId: string | null;
  jobTitle: string | null;
  copyFromId?: string | null; // only when creating
}

export interface SaveTemplateTaskRequest {
  title: string;
  typeId: string;
  note: string | null;
  dueDays: number;
}

export interface SavePersonTaskRequest {
  title: string;
  typeId: string;
  note: string | null;
  dueOn: IsoDate;
}

/** The whole list; a row without id is new, a missing one is removed. */
export interface SaveTaskTypesRequest {
  types: { id: string | null; name: string; kind: TaskKind }[];
}

export interface SaveHrChecklistRequest {
  name: string;
  departmentId: string | null;
  jobTitle: string | null;
  items: { id: string | null; title: string; phase: HrPhase }[];
}
