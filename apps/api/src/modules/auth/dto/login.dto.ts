import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';

export class LoginDto {
  @ApiProperty({ example: 'ada.lovelace@example.com' })
  @IsEmail({}, { message: 'email must be a valid email address' })
  @MaxLength(255)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  email!: string;

  /**
   * Only length-bounded, never format-checked. Rejecting a login for failing the current
   * password policy would both leak the policy and lock out users whose password predates
   * a policy change.
   */
  @ApiProperty({ example: 'Corr3ct-Horse-Battery' })
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  password!: string;
}
