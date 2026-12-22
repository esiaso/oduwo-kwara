import {
  BURSARY_STATUSES,
  type BursaryStatus,
  DECISIONS,
  type Decision,
  MAX_CENTS,
  PAYEE_KINDS,
  type PayeeKind,
  PAYMENT_METHODS,
  type PaymentMethod,
} from '@family/shared';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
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
import { IsAmount, IsYear } from '../contributions/contributions.dto.js';

export class BursaryQuery {
  @IsOptional() @IsIn(BURSARY_STATUSES) status?: BursaryStatus;
  @IsOptional() @Type(() => Number) @IsYear() year?: number;
  @IsOptional() @IsUUID() person?: string;
  @IsOptional() @Trim() @IsString() @MaxLength(100) search?: string;
  @Type(() => Number) @IsInt() @Min(1) page: number = 1;
}

export class StartQuery {
  @IsUUID() person: string;
  @Type(() => Number) @IsYear() year: number;
}

export class BursaryFieldsDto {
  @IsUUID(undefined, { message: 'Choose the school' }) schoolId: string;
  @Trim() @IsString() @IsNotEmpty({ message: 'Enter the class or year of study' }) @MaxLength(60) className: string;
  @IsInt({ message: 'Enter the fee balance' }) @Min(0) @Max(MAX_CENTS) feeBalanceCents: number;
  @IsAmount() requestedCents: number;
  @Trim() @IsString() @IsNotEmpty({ message: 'Say why help is needed' }) @MaxLength(2000) reason: string;
  @Trim() @IsString() @IsNotEmpty({ message: 'Describe the situation at home' }) @MaxLength(2000) household: string;
  @Trim() @IsOptional() @IsString() @MaxLength(500) otherSupport?: string | null;
}

export class BursaryDto extends BursaryFieldsDto {
  @IsUUID(undefined, { message: 'Choose the student' }) personId: string;
  @IsYear() year: number;
}

export class BursaryAppealDto {
  @IsAmount() requestedCents: number;
  @Trim() @IsString() @IsNotEmpty({ message: 'Say why you are appealing' }) @MaxLength(2000) reason: string;
}

export class BursaryDecisionDto {
  @IsIn(DECISIONS) decision: Decision;
  /** Needed when approving. */
  @IsOptional() @IsAmount() amountCents?: number | null;
  @Trim() @IsString() @IsNotEmpty({ message: 'Give your reason' }) @MaxLength(500) comment: string;
}

export class ScoreDto {
  @IsUUID() criterionId: string;
  @IsOptional() @IsInt({ message: 'Points must be whole numbers' }) @Min(0) @Max(100) points: number | null;
}

export class ScoresDto {
  @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => ScoreDto) scores: ScoreDto[];
}

export class CriterionDto {
  @Trim() @IsString() @IsNotEmpty({ message: 'Enter a name' }) @MaxLength(80) name: string;
  @Trim() @IsString() @IsNotEmpty({ message: 'Explain how to give points' }) @MaxLength(500) guidance: string;
  @IsInt({ message: 'Enter the most points' }) @Min(1) @Max(100) maxPoints: number;
  @IsBoolean() isActive: boolean;
}

/** Sent as a form, because the proof of payment goes with it. */
export class DisbursementDto {
  @Type(() => Number) @IsAmount() amountCents: number;
  @IsCalendarDate({ notFuture: true }) paidOn: string;
  @IsIn(PAYMENT_METHODS, { message: 'Choose how it was paid' }) method: PaymentMethod;
  @Trim() @IsOptional() @IsString() @MaxLength(60) reference?: string | null;
  @IsIn(PAYEE_KINDS, { message: 'Choose who was paid' }) payeeKind: PayeeKind;
  @Trim() @IsString() @IsNotEmpty({ message: 'Say who was paid' }) @MaxLength(120) payeeName: string;
  /** Needed when the money did not go straight to the school. */
  @Trim() @IsOptional() @IsString() @MaxLength(500) payeeReason?: string | null;
}
