import { MEMBERSHIP_STATUSES, type MembershipStatus } from '@family/shared';
import { IsIn, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { IsCalendarDate, Trim } from '../common/decorators.js';

export class RegisterMemberDto {
  /** Today if left out */
  @IsOptional() @IsCalendarDate({ notFuture: true }) registeredOn?: string | null;
}

export class ChangeMembershipDto {
  @IsIn(MEMBERSHIP_STATUSES) status: MembershipStatus;
  @IsCalendarDate({ notFuture: true }) effectiveOn: string;
  @Trim() @IsString() @IsNotEmpty({ message: 'Give a reason' }) @MaxLength(500) reason: string;
}
