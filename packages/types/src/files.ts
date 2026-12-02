export const FILE_PURPOSES = [
  'AVATAR',
  'LEAVE_ATTACHMENT',
  'MEDICAL_CERTIFICATE',
  'CORRECTION_EVIDENCE',
  'ATTENDANCE_EXCEPTION_EVIDENCE',
  'LEAVE_EXCEPTION_EVIDENCE',
] as const;

export type FilePurpose = (typeof FILE_PURPOSES)[number];

export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const AVATAR_MIN_PX = 400;

export interface FileRef {
  id: string;
  name: string;
  contentType: string;
  sizeBytes: number;
  purpose: FilePurpose;
}
