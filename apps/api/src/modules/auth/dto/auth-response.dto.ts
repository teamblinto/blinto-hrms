import { ApiProperty } from '@nestjs/swagger';
import type {
  AuthenticatedUser,
  AuthSessionResponse,
  LogoutResponse,
  Role,
  UserStatus,
} from '@repo/types';

/** Swagger-visible mirror of the shared `AuthenticatedUser` contract. */
export class AuthenticatedUserDto implements AuthenticatedUser {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'ada.lovelace@example.com' })
  email!: string;

  @ApiProperty({ example: 'Ada' })
  firstName!: string;

  @ApiProperty({ example: 'Lovelace' })
  lastName!: string;

  @ApiProperty({ enum: ['ADMIN', 'HR', 'EMPLOYEE'] })
  role!: Role;

  @ApiProperty({ enum: ['ACTIVE', 'SUSPENDED'] })
  status!: UserStatus;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ format: 'date-time', nullable: true })
  lastLoginAt!: string | null;
}

export class AuthSessionResponseDto implements AuthSessionResponse {
  @ApiProperty({ type: AuthenticatedUserDto })
  user!: AuthenticatedUserDto;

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
