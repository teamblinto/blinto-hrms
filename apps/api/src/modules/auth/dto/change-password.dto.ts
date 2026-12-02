import { ApiProperty } from '@nestjs/swagger';
import { type ChangePasswordRequest, PASSWORD_RULE, PASSWORD_RULE_MESSAGE } from '@repo/types';
import { IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class ChangePasswordDto implements ChangePasswordRequest {
  @ApiProperty()
  @IsString()
  @MinLength(1, { message: 'This field is required.' })
  @MaxLength(128)
  currentPassword!: string;

  @ApiProperty({ minLength: 12, maxLength: 128 })
  @IsString()
  @MaxLength(128)
  @Matches(PASSWORD_RULE, { message: PASSWORD_RULE_MESSAGE })
  newPassword!: string;
}
