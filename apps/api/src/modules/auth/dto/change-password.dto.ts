import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';

/**
 * Changing your own password. The current one is required even for an account still
 * carrying an administrator-issued temporary password, so that an unattended session
 * cannot be used to lock the real owner out.
 */
export class ChangePasswordDto {
  @ApiProperty({ example: 'the-password-you-signed-in-with' })
  @IsString()
  @MinLength(1)
  currentPassword!: string;

  @ApiProperty({ example: 'Corr3ct-Horse-Battery', minLength: 12, maxLength: 128 })
  @IsString()
  @MinLength(12, { message: 'must be at least 12 characters' })
  @MaxLength(128)
  newPassword!: string;
}
