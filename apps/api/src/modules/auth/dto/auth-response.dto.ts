import { ApiProperty } from '@nestjs/swagger';
import type {
  AuthenticatedUser,
  AuthSessionResponse,
  LogoutResponse,
  Permission,
  ProvisionedCredentials,
  Role,
  SessionUser,
  UserStatus,
} from '@repo/types';

/** Swagger-visible mirror of the shared `AuthenticatedUser` contract. */
export class AuthenticatedUserDto implements AuthenticatedUser {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({
    example: 'BLT-0007',
    nullable: true,
    description: 'Null while a signup is pending; issued on approval.',
  })
  @ApiProperty({
    nullable: true,
    example: 'EMP-1042',
    description: "The company's own identifier, entered by HR. What screens display.",
  })
  employeeId!: string | null;

  @ApiProperty({ nullable: true, format: 'uuid' })
  employeeTypeId!: string | null;

  @ApiProperty({ nullable: true, example: 'Probation' })
  employeeTypeName!: string | null;

  @ApiProperty({ nullable: true, example: 3, description: 'Months of probation or contract.' })
  employmentDurationMonths!: number | null;

  @ApiProperty({
    nullable: true,
    format: 'date',
    description:
      'Computed from the joining date and the duration for a type that has one; stated by HR for a permanent type, which is how a probation served before this system existed is recorded.',
  })
  employmentPeriodEndDate!: string | null;

  @ApiProperty({
    nullable: true,
    format: 'date',
    description: 'The day annual leave starts counting from. Null when none is earned.',
  })
  annualLeaveEligibleFrom!: string | null;

  @ApiProperty({
    example: false,
    description: 'Whether shift reminders reach this person on Telegram.',
  })
  telegramLinked!: boolean;

  @ApiProperty({ nullable: true, example: 'imran_h' })
  telegramUsername!: string | null;

  employeeCode!: string | null;

  @ApiProperty({ example: 'ada.lovelace@example.com' })
  email!: string;

  @ApiProperty({ example: 'Ada' })
  firstName!: string;

  @ApiProperty({ example: 'Lovelace' })
  lastName!: string;

  @ApiProperty({ example: 'Ada Lovelace' })
  fullName!: string;

  @ApiProperty({ example: '+880 1700 000000', nullable: true })
  phone!: string | null;

  @ApiProperty({
    example: 'UI/UX Designer',
    nullable: true,
    description: 'Job title. Unrelated to `role`, which is the access level.',
  })
  designation!: string | null;

  @ApiProperty({ example: 'Design', nullable: true })
  department!: string | null;

  @ApiProperty({ format: 'uuid', nullable: true })
  departmentId!: string | null;

  @ApiProperty({ format: 'uuid', nullable: true })
  designationId!: string | null;

  @ApiProperty({
    nullable: true,
    format: 'uuid',
    description:
      "Who signs off this person's leave. Null means no manager is named and it falls to HR; equal to their own id means they approve their own.",
  })
  managerUserId!: string | null;

  @ApiProperty({ nullable: true, example: 'Rafsan Zahid' })
  managerName!: string | null;

  @ApiProperty({ nullable: true })
  avatarUrl!: string | null;

  @ApiProperty({ format: 'date', nullable: true, example: '2024-03-30' })
  joinedOn!: string | null;

  @ApiProperty({ enum: ['ADMIN', 'HR', 'EMPLOYEE'] })
  role!: Role;

  @ApiProperty({ enum: ['PENDING', 'ACTIVE', 'SUSPENDED'] })
  status!: UserStatus;

  @ApiProperty({ example: '08:30', nullable: true })
  shiftStartTime!: string | null;

  @ApiProperty({
    example: false,
    description: 'Only ever true for the seeded administrator, until its password is replaced.',
  })
  mustChangePassword!: boolean;

  @ApiProperty({
    example: false,
    description: 'False for an account that has only ever signed in through Google.',
  })
  hasPassword!: boolean;

  @ApiProperty({ example: true, description: 'Whether a Google account is linked.' })
  hasGoogle!: boolean;

  @ApiProperty({
    format: 'date-time',
    nullable: true,
    description:
      'When this employee was offboarded, or null while they still work here. A soft delete, so attendance and leave history outlive the employment.',
  })
  deletedAt!: string | null;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ format: 'date-time', nullable: true })
  lastLoginAt!: string | null;
}

/** The signed-in person: the profile plus their effective permissions. */
export class SessionUserDto extends AuthenticatedUserDto implements SessionUser {
  @ApiProperty({
    type: [String],
    example: ['user:read:self', 'leave:self'],
    description:
      'Everything this person may do: their role\x27s defaults with any per-person overrides applied.',
  })
  permissions!: Permission[];
}

export class AuthSessionResponseDto implements AuthSessionResponse {
  @ApiProperty({ type: SessionUserDto })
  user!: SessionUserDto;

  @ApiProperty({
    example: 900,
    description: 'Access token lifetime in seconds. Tokens themselves travel in cookies.',
  })
  expiresIn!: number;
}

export class LogoutResponseDto implements LogoutResponse {
  @ApiProperty({ example: true })
  success!: true;

  @ApiProperty({ example: 1 })
  revokedSessions!: number;
}

/** Returned once when an administrator resets somebody's password. */
export class ProvisionedCredentialsDto implements ProvisionedCredentials {
  @ApiProperty({ type: AuthenticatedUserDto })
  employee!: AuthenticatedUserDto;

  @ApiProperty({
    example: 'Xk4p-Qm91-Tz7v',
    description: 'Shown exactly once. The account must change it at first sign-in.',
  })
  temporaryPassword!: string;
}
