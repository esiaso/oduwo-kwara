import {
  APPEAL_KINDS,
  type AppealKind,
  CONTRIBUTION_STATES,
  type ContributionState,
  EXEMPTION_REASONS,
  type ExemptionReason,
  INCOME_KINDS,
  type IncomeKind,
  MAX_CENTS,
  PAYMENT_METHODS,
  type PaymentMethod,
} from '@family/shared';
import { applyDecorators } from '@nestjs/common';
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

const message = 'Enter an amount above zero';
/** Whole cents, so never a fraction. */
export const IsAmount = () => applyDecorators(IsInt({ message }), Min(1, { message }), Max(MAX_CENTS, { message: 'That amount is too large' }));
export const IsYear = () => applyDecorators(IsInt({ message: 'Choose a year' }), Min(1950), Max(2200));

export class YearDto {
  @IsYear() year: number;
}

export class StatusQuery {
  @Type(() => Number) @IsYear() year: number;
  @IsOptional() @IsUUID() branch?: string;
  @IsOptional() @Type(() => Number) @IsInt() generation?: number;
  /** Which fund the state filter looks at */
  @IsOptional() @IsIn(['GENERAL', 'EDUCATION']) fund?: 'GENERAL' | 'EDUCATION';
  @IsOptional() @IsIn(CONTRIBUTION_STATES) state?: ContributionState;
  @IsOptional() @Trim() @IsString() @MaxLength(100) search?: string;
  @Type(() => Number) @IsInt() @Min(1) page: number = 1;
}

export class ExemptionQuery {
  @Type(() => Number) @IsYear() year: number;
}

export class ExemptionDto {
  @IsUUID(undefined, { message: 'Choose the member' }) personId: string;
  @IsYear() year: number;
  /** Leave out to excuse them from both funds. */
  @IsOptional() @IsUUID() fundId?: string | null;
  @IsIn(EXEMPTION_REASONS, { message: 'Choose a reason' }) reason: ExemptionReason;
  @Trim() @IsOptional() @IsString() @MaxLength(500) note?: string | null;
}

export class PaymentLineDto {
  @IsUUID(undefined, { message: 'Choose the member' }) personId: string;
  @IsUUID(undefined, { message: 'Choose the fund' }) fundId: string;
  @IsAmount() amountCents: number;
}

export class PaymentDto {
  /** Chosen by the browser, so that sending the same payment twice records it once. */
  @IsOptional() @IsUUID() id?: string;
  @IsCalendarDate({ notFuture: true }) paidOn: string;
  @IsAmount() amountCents: number;
  @IsIn(PAYMENT_METHODS, { message: 'Choose how it was paid' }) method: PaymentMethod;
  @Trim() @IsOptional() @IsString() @MaxLength(60) reference?: string | null;
  /** Who paid, when it was not the member. They are recorded as the payer only. */
  @IsOptional() @IsUUID() payerPersonId?: string | null;
  @Trim() @IsOptional() @IsString() @MaxLength(120) payerName?: string | null;
  @Trim() @IsOptional() @IsString() @MaxLength(500) note?: string | null;
  @IsArray()
  @ArrayMinSize(1, { message: 'Say which member the money is for' })
  @ArrayMaxSize(60)
  @ValidateNested({ each: true })
  @Type(() => PaymentLineDto)
  lines: PaymentLineDto[];
}

export class PaymentQuery {
  @IsOptional() @Trim() @IsString() @MaxLength(100) search?: string;
  @Type(() => Number) @IsInt() @Min(1) page: number = 1;
}

export class IncomeDto {
  @IsUUID(undefined, { message: 'Choose the fund' }) fundId: string;
  @IsIn(INCOME_KINDS, { message: 'Choose the kind of income' }) kind: IncomeKind;
  @IsAmount() amountCents: number;
  @IsCalendarDate({ notFuture: true }) receivedOn: string;
  @Trim() @IsString() @IsNotEmpty({ message: 'Describe where the money came from' }) @MaxLength(200) description: string;
}

export class AppealFieldsDto {
  @Trim() @IsString() @IsNotEmpty({ message: 'Give the appeal a name' }) @MaxLength(80) name: string;
  @Trim() @IsString() @IsNotEmpty({ message: 'Describe what the appeal is for' }) @MaxLength(1000) description: string;
  @IsAmount() targetCents: number;
}

export class AppealDto extends AppealFieldsDto {
  @IsIn(APPEAL_KINDS, { message: 'Choose the kind of appeal' }) kind: AppealKind;
  @IsUUID(undefined, { message: 'Choose who the appeal is for' }) beneficiaryPersonId: string;
}
