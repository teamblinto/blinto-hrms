import { ApiProperty } from '@nestjs/swagger';
import type {
  Permission,
  PermissionChange,
  PermissionOverride,
  Role,
  SetPermissionsInput,
  UserPermissions,
} from '@repo/types';
import { ALL_PERMISSIONS } from '@repo/types';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsBoolean,
  IsIn,
  IsOptional,
  ValidateNested,
} from 'class-validator';

export class PermissionChangeDto implements PermissionChange {
  @ApiProperty({ enum: ALL_PERMISSIONS, example: 'leave:approve' })
  @IsIn(ALL_PERMISSIONS)
  permission!: Permission;

  /**
   * `null` is a real value here, not an omission: it forgets the override and lets the
   * role's default apply again. So the field is optional to the validator, and the handler
   * reads a missing value as null.
   */
  @ApiProperty({
    type: Boolean,
    nullable: true,
    description:
      'True grants the capability, false revokes it, null returns it to whatever the role gives by default.',
  })
  @IsOptional()
  @IsBoolean()
  granted!: boolean | null;
}

export class SetPermissionsDto implements SetPermissionsInput {
  @ApiProperty({ type: [PermissionChangeDto] })
  @ValidateNested({ each: true })
  @Type(() => PermissionChangeDto)
  @ArrayMinSize(1)
  // The whole catalogue and then some: a screen saves at most one change per capability.
  @ArrayMaxSize(100)
  changes!: PermissionChangeDto[];
}

export class PermissionOverrideDto implements PermissionOverride {
  @ApiProperty({ enum: ALL_PERMISSIONS })
  permission!: Permission;

  @ApiProperty()
  granted!: boolean;
}

export class UserPermissionsDto implements UserPermissions {
  @ApiProperty({ format: 'uuid' })
  userId!: string;

  @ApiProperty({ enum: ['ADMIN', 'HR', 'EMPLOYEE'] })
  role!: Role;

  @ApiProperty({ enum: ALL_PERMISSIONS, isArray: true })
  effective!: Permission[];

  @ApiProperty({ type: [PermissionOverrideDto] })
  overrides!: PermissionOverrideDto[];
}
