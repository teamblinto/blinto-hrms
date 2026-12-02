import { ApiProperty } from '@nestjs/swagger';
import type { GoogleSignInRequest } from '@repo/types';
import { IsString, MaxLength, MinLength } from 'class-validator';

export class GoogleSignInDto implements GoogleSignInRequest {
  @ApiProperty({ description: 'The `credential` field from Google Identity Services.' })
  @IsString()
  @MinLength(1)
  @MaxLength(4_096)
  credential!: string;
}
