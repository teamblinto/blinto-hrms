import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsUUID, ValidateIf } from 'class-validator';

export class SetManagerDto {
  /**
   * Null clears the manager, which returns the person's leave to HR.
   *
   * Their own id is allowed and is the deliberate case: it records somebody nobody sits
   * above, and makes their leave theirs to approve.
   */
  @ApiPropertyOptional({
    format: 'uuid',
    nullable: true,
    description:
      'Who this person reports to. Null returns their leave to HR; their own id makes them their own manager, which lets them approve their own leave.',
  })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsUUID()
  managerUserId!: string | null;
}
