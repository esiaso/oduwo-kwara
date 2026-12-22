import { ApiProperty } from '@nestjs/swagger';
import { IsDefined, IsOptional } from 'class-validator';
import { IsCalendarDate } from '../common/decorators.js';

export class UpdateSettingDto {
  @ApiProperty({ oneOf: [{ type: 'string' }, { type: 'number' }] })
  @IsDefined()
  value: string | number;

  /** When the new value starts. Today if left out. */
  @IsOptional()
  @IsCalendarDate()
  effectiveFrom?: string;
}
