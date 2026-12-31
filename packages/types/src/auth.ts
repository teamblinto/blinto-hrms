import type { IsoDate, IsoDateTime, PersonRef } from './common';
import type { FirstDayGate } from './onboarding';

export interface LoginRequest {
  email: string;
  password: string;
}

export interface GoogleSignInRequest {
  credential: string;
}

export interface ChangePasswordRequest {
  currentPassword: string;
  newPassword: string;
}

export interface SessionUser extends PersonRef {
  legalName: string; // first and last name; `fullName` is the nickname when there is one
  nickname: string | null;
  email: string;
  phone: string | null;
  employmentTypeSince: IsoDate;
  leadsDepartmentId: string | null;
  leadsDepartmentName: string | null;
  hasPassword: boolean;
  mustChangePassword: boolean;
  isSystemAccount: boolean;
}

export interface SessionResponse {
  user: SessionUser;
  gate: FirstDayGate; // the one page a new employee can open now; null = everything
  orgTimezone: string;
  today: IsoDate;
  serverNow: IsoDateTime;
}

export const PASSWORD_RULE = /^(?=.*[A-Z])(?=.*\d).{12,}$/; // D6
export const PASSWORD_RULE_MESSAGE = 'Use at least 12 characters, 1 uppercase letter and 1 number.';
