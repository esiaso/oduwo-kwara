import { IsIn, IsInt, IsOptional, IsUUID, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { IsYear } from '../contributions/contributions.dto.js';

export class ReportQuery {
  /** This year when left out. The bursary report then covers every year. */
  @IsOptional() @Type(() => Number) @IsYear() year?: number;
  @IsOptional() @IsUUID() branch?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) generation?: number;
}

export class ReportFileQuery extends ReportQuery {
  @IsIn(['pdf', 'xlsx'], { message: 'Choose PDF or Excel' }) format: 'pdf' | 'xlsx';
}
