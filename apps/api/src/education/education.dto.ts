import { MAX_CENTS, SCHOOL_STATES, type SchoolState } from '@family/shared';
import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';
import { Trim } from '../common/decorators.js';
import { IsAmount, IsYear } from '../contributions/contributions.dto.js';

export const STUDENT_FILTERS = ['MISSING', 'IN_SCHOOL', 'NEEDS_SUPPORT', 'OUT_OF_SCHOOL', 'COMPLETED'] as const;
export type StudentFilter = (typeof STUDENT_FILTERS)[number];

export class StudentQuery {
  @Type(() => Number) @IsYear() year: number;
  @IsOptional() @IsIn(STUDENT_FILTERS) show?: StudentFilter;
  @IsOptional() @IsUUID() level?: string;
  @IsOptional() @IsUUID() branch?: string;
  @IsOptional() @Trim() @IsString() @MaxLength(100) search?: string;
  @Type(() => Number) @IsInt() @Min(1) page: number = 1;
}

export class SchoolRecordDto {
  @IsIn(SCHOOL_STATES, { message: 'Choose whether they are in school' }) state: SchoolState;
  @IsOptional() @IsUUID() schoolId?: string | null;
  @IsOptional() @IsUUID() levelId?: string | null;
  @Trim() @IsOptional() @IsString() @MaxLength(60) className?: string | null;
  @Trim() @IsOptional() @IsString() @MaxLength(60) admissionNo?: string | null;
  @IsOptional() @IsBoolean() isBoarding?: boolean;
  @IsOptional() @IsInt() @Min(0) @Max(MAX_CENTS) feesCents?: number | null;
  @IsOptional() @IsInt() @Min(0) @Max(MAX_CENTS) feeBalanceCents?: number | null;
  @Trim() @IsOptional() @IsString() @MaxLength(500) performanceNote?: string | null;
  @IsOptional() @IsBoolean() needsSupport?: boolean;
  @Trim() @IsOptional() @IsString() @MaxLength(1000) supportReason?: string | null;
  @IsOptional() @IsAmount() supportCents?: number | null;
  /** Why they are out of school, or what they completed. */
  @Trim() @IsOptional() @IsString() @MaxLength(500) outcomeNote?: string | null;
}

export class SchoolDto {
  @Trim() @IsString() @IsNotEmpty({ message: 'Enter the name of the school' }) @MaxLength(120) name: string;
  @Trim() @IsOptional() @IsString() @MaxLength(120) place?: string | null;
  @Trim() @IsOptional() @IsString() @MaxLength(300) paymentDetails?: string | null;
  @IsBoolean() isActive: boolean;
}

export class LevelDto {
  @Trim() @IsString() @IsNotEmpty({ message: 'Enter a name' }) @MaxLength(80) name: string;
  @IsBoolean() isActive: boolean;
}
