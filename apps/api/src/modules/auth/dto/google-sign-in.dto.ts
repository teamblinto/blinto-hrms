import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';

/** The identity token produced by the Google sign-in button in the browser. */
export class GoogleSignInDto {
  @ApiProperty({ description: 'The `credential` field from Google Identity Services.' })
  @IsString()
  @MinLength(1)
  // Generous, but bounded: a Google identity token is well under this, and an unbounded
  // string on a public endpoint is an invitation to post megabytes at the verifier.
  @MaxLength(4_096)
  idToken!: string;
}
