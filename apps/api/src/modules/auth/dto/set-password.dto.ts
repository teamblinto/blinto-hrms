import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';

/**
 * Adding a first password to an account that has only ever signed in through Google.
 *
 * There is no `currentPassword` because there is no current password: the live session is
 * the proof, and the endpoint refuses outright if a hash already exists, so this can never
 * become a way to overwrite one without knowing it.
 */
export class SetPasswordDto {
  @ApiProperty({ example: 'Corr3ct-Horse-Battery', minLength: 12, maxLength: 128 })
  @IsString()
  @MinLength(12, { message: 'must be at least 12 characters' })
  @MaxLength(128)
  newPassword!: string;
}
