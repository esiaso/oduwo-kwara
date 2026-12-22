import {
  DECISIONS,
  type Decision,
  EXPENSE_STATUSES,
  type ExpenseStatus,
  MAX_CENTS,
  PAYMENT_METHODS,
  type PaymentMethod,
} from '@family/shared';
import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';
import { IsCalendarDate, Trim } from '../common/decorators.js';
import { IsAmount, IsYear } from '../contributions/contributions.dto.js';

export class ExpenseDto {
  @IsUUID(undefined, { message: 'Choose a category' }) categoryId: string;
  @IsUUID(undefined, { message: 'Choose the fund' }) fundId: string;
  @IsAmount() amountCents: number;
  @IsCalendarDate() expenseOn: string;
  @Trim() @IsString() @IsNotEmpty({ message: 'Say who will be paid' }) @MaxLength(120) payeeName: string;
  /** Set when the payee is in the family, so that close relatives cannot approve it. */
  @IsOptional() @IsUUID() payeePersonId?: string | null;
  /** Set when the money is welfare support for a member, who must be active when it is asked for, approved and paid. */
  @IsOptional() @IsUUID() beneficiaryPersonId?: string | null;
  @Trim() @IsString() @IsNotEmpty({ message: 'Describe the expense' }) @MaxLength(1000) description: string;
}

export class ExpenseQuery {
  @IsOptional() @IsIn(EXPENSE_STATUSES) status?: ExpenseStatus;
  @IsOptional() @IsUUID() fundId?: string;
  @IsOptional() @Trim() @IsString() @MaxLength(100) search?: string;
  @Type(() => Number) @IsInt() @Min(1) page: number = 1;
}

export class PayExpenseDto {
  @IsCalendarDate({ notFuture: true }) paidOn: string;
  @IsIn(PAYMENT_METHODS, { message: 'Choose how it was paid' }) method: PaymentMethod;
  @Trim() @IsOptional() @IsString() @MaxLength(60) reference?: string | null;
}

export class DecisionDto {
  @IsIn(DECISIONS) decision: Decision;
  /** Needed when rejecting. */
  @Trim() @IsOptional() @IsString() @MaxLength(500) comment?: string | null;
}

export class TransferDto {
  @IsUUID(undefined, { message: 'Choose the fund to take from' }) fromFundId: string;
  @IsUUID(undefined, { message: 'Choose the fund to add to' }) toFundId: string;
  @IsAmount() amountCents: number;
  @Trim() @IsString() @IsNotEmpty({ message: 'Give a reason' }) @MaxLength(500) reason: string;
}

export class ReversalDto {
  @IsOptional() @IsUUID() paymentId?: string;
  @IsOptional() @IsUUID() incomeId?: string;
  @IsOptional() @IsUUID() expenseId?: string;
  @IsOptional() @IsUUID() disbursementId?: string;
  @Trim() @IsString() @IsNotEmpty({ message: 'Give a reason' }) @MaxLength(500) reason: string;
}

export class CategoryDto {
  @Trim() @IsString() @IsNotEmpty({ message: 'Enter a name' }) @MaxLength(60) name: string;
  @IsBoolean() isActive: boolean;
}

export class BudgetQuery {
  @Type(() => Number) @IsYear() year: number;
}

export class BudgetDto {
  @IsYear() year: number;
  @IsUUID() categoryId: string;
  @IsUUID() fundId: string;
  /** 0 removes the budget. */
  @IsInt({ message: 'Enter an amount' }) @Min(0) @Max(MAX_CENTS) amountCents: number;
}
