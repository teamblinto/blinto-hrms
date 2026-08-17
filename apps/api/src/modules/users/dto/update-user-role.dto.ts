import { ApiProperty } from '@nestjs/swagger';
import { IsEnum } from 'class-validator';

import { Role, UserStatus } from '../../../generated/prisma/enums';

export class UpdateUserRoleDto {
  @ApiProperty({ enum: Role })
  @IsEnum(Role)
  role!: Role;
}

export class UpdateUserStatusDto {
  @ApiProperty({ enum: UserStatus })
  @IsEnum(UserStatus)
  status!: UserStatus;
}
