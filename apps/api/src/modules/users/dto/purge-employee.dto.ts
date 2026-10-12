import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsString, MaxLength, MinLength } from 'class-validator';

export class PurgeEmployeeDto {
  /**
   * The employee's full name, typed out.
   *
   * Checked on the server as well as in the dialog: the endpoint can be called without the
   * dialog, and a deletion that cannot be undone should never be one request away.
   */
  @ApiProperty({
    description: "The employee's full name, exactly as shown, to confirm the deletion.",
    example: 'Imran Hossain',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value,
  )
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  confirmName!: string;
}
