import {
  CASE_STATUSES,
  type CaseStatus,
  CHECK_IN_REASONS,
  CHECK_IN_RESULTS,
  type CheckInReason,
  type CheckInResult,
  WELFARE_KINDS,
  type WelfareKind,
} from '@family/shared';
import { OmitType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { IsCalendarDate, Trim } from '../common/decorators.js';
import { IsAmount } from '../contributions/contributions.dto.js';

export class NeedDto {
  @IsUUID(undefined, { message: 'Choose the member' }) personId: string;
  @IsIn(WELFARE_KINDS, { message: 'Choose the kind of need' }) kind: WelfareKind;
  @Trim() @IsOptional() @IsString() @MaxLength(2000) note?: string | null;
  @IsCalendarDate({ notFuture: true }) since: string;
}

export class CaseDto {
  @IsUUID(undefined, { message: 'Choose the member' }) personId: string;
  @IsIn(WELFARE_KINDS, { message: 'Choose the kind of need' }) kind: WelfareKind;
  @Trim() @IsString() @IsNotEmpty({ message: 'Describe the situation' }) @MaxLength(4000) summary: string;
  @IsUUID(undefined, { message: 'Choose a contact person' }) contactId: string;
  @IsOptional() @IsCalendarDate() followUpOn?: string | null;
}

export class CaseFieldsDto extends OmitType(CaseDto, ['personId'] as const) {}

export class CaseQuery {
  @IsOptional() @IsIn(CASE_STATUSES) status?: CaseStatus;
  @Type(() => Number) @IsInt() @Min(1) page: number = 1;
}

export class SupportDto {
  @IsCalendarDate({ notFuture: true }) givenOn: string;
  @Trim() @IsString() @IsNotEmpty({ message: 'Say what was done or given' }) @MaxLength(2000) note: string;
  @IsOptional() @IsAmount() valueCents?: number | null;
  /** The next follow-up. Left out to clear it. */
  @IsOptional() @IsCalendarDate() followUpOn?: string | null;
}

export class CloseCaseDto {
  @Trim() @IsString() @IsNotEmpty({ message: 'Say how it ended' }) @MaxLength(2000) outcome: string;
}

class PlanMemberDto {
  @IsUUID() personId: string;
  @IsIn(CHECK_IN_REASONS, { message: 'Choose the reason' }) reason: CheckInReason;
}

export class PlanFieldsDto {
  @IsInt({ message: 'Enter the number of days' }) @Min(1) @Max(366) everyDays: number;
  @IsUUID(undefined, { message: 'Choose who will check in' }) assignedToId: string;
  @IsCalendarDate() nextDueOn: string;
}

export class PlansDto extends PlanFieldsDto {
  @IsArray()
  @ArrayMinSize(1, { message: 'Choose at least one person' })
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => PlanMemberDto)
  members: PlanMemberDto[];
}

export class CheckInDto {
  @IsCalendarDate({ notFuture: true }) doneOn: string;
  @IsIn(CHECK_IN_RESULTS, { message: 'Say how they are' }) result: CheckInResult;
  @Trim() @IsOptional() @IsString() @MaxLength(2000) note?: string | null;
  /** Sooner or later than usual */
  @IsOptional() @IsCalendarDate() nextDueOn?: string | null;
}
