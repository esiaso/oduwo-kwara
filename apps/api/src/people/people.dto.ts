import {
  CONSENT_METHODS,
  type ConsentMethod,
  DATE_PRECISIONS,
  type DatePrecision,
  GENDERS,
  type Gender,
  MARRIAGE_STATUSES,
  MARRIAGE_TYPES,
  type MarriageStatus,
  type MarriageType,
  PARENT_KINDS,
  type ParentKind,
} from '@family/shared';
import { PickType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { IsCalendarDate, Trim } from '../common/decorators.js';

export class NextOfKinDto {
  @Trim() @IsString() @IsNotEmpty({ message: 'Enter the name of the next of kin' }) @MaxLength(120) name: string;
  @Trim() @IsOptional() @IsString() @MaxLength(60) relation?: string | null;
  @Trim() @IsOptional() @IsString() @MaxLength(30) phone?: string | null;
}

export class PersonFieldsDto {
  @Trim() @IsString() @IsNotEmpty({ message: 'Enter the full name' }) @MaxLength(120) fullName: string;
  @Trim() @IsOptional() @IsString() @MaxLength(120) otherNames?: string | null;
  @IsIn(GENDERS, { message: 'Choose male or female' }) gender: Gender;
  @IsCalendarDate({ notFuture: true }) birthDate: string;
  @IsIn(DATE_PRECISIONS) birthPrecision: DatePrecision;
  @Trim() @IsOptional() @IsString() @MaxLength(30) phone?: string | null;
  @Trim() @IsOptional() @IsEmail({}, { message: 'Enter a real email address' }) @MaxLength(200) email?: string | null;
  @Trim() @IsOptional() @IsString() @MaxLength(30) idNumber?: string | null;
  @Trim() @IsOptional() @IsString() @MaxLength(120) residence?: string | null;
  @Trim() @IsOptional() @IsString() @MaxLength(120) occupation?: string | null;
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) @MaxLength(60, { each: true }) skills?: string[];
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @ValidateNested({ each: true })
  @Type(() => NextOfKinDto)
  nextOfKin?: NextOfKinDto[];
}

export class ParentDto {
  @IsUUID() personId: string;
  @IsIn(PARENT_KINDS) kind: ParentKind;
}

export class MarriageFieldsDto {
  @IsIn(MARRIAGE_TYPES, { message: 'Choose the type of marriage' }) type: MarriageType;
  @IsIn(MARRIAGE_STATUSES) status: MarriageStatus;
  @IsOptional() @IsCalendarDate({ notFuture: true }) startDate?: string | null;
  @IsOptional() @IsCalendarDate({ notFuture: true }) endDate?: string | null;
}

export class SpouseDto extends MarriageFieldsDto {
  @IsUUID() personId: string;
}

export class ConsentDto {
  /** Who gave consent. Left out when the person gave it themselves. */
  @IsOptional() @IsUUID() givenById?: string | null;
  @IsIn(CONSENT_METHODS, { message: 'Choose how consent was given' }) method: ConsentMethod;
  @IsCalendarDate({ notFuture: true }) givenOn: string;
}

export class DeathDto {
  @IsOptional() @IsCalendarDate({ notFuture: true }) deathDate?: string | null;
  @Trim() @IsOptional() @IsString() @MaxLength(200) burialPlace?: string | null;
  @Trim() @IsOptional() @IsString() @MaxLength(2000) tribute?: string | null;
}

export class RegisterPersonDto extends PersonFieldsDto {
  @IsBoolean() isFounder: boolean = false;
  @IsArray() @ArrayMaxSize(6) @ValidateNested({ each: true }) @Type(() => ParentDto) parents: ParentDto[] = [];
  /** For someone who marries into the family */
  @IsOptional() @ValidateNested() @Type(() => SpouseDto) spouse?: SpouseDto | null;
  /** Needed when no parent, spouse or founder status is given */
  @Trim() @IsOptional() @IsString() @MaxLength(500) parentUnknownNote?: string | null;
  /** For someone who has already died */
  @IsOptional() @ValidateNested() @Type(() => DeathDto) death?: DeathDto | null;
  @IsOptional() @ValidateNested() @Type(() => ConsentDto) consent?: ConsentDto | null;
  @IsBoolean() registerAsMember: boolean = false;
  @IsOptional() @IsCalendarDate({ notFuture: true }) registeredOn?: string | null;
  /** The clerk has looked at the possible duplicates and this is someone new */
  @IsBoolean() duplicatesChecked: boolean = false;
}

export class UpdatePersonDto extends PersonFieldsDto {
  @IsBoolean() isFounder: boolean = false;
  @Trim() @IsOptional() @IsString() @MaxLength(500) parentUnknownNote?: string | null;
}

export class RemoveParentDto {
  @Trim() @IsString() @IsNotEmpty({ message: 'Give a reason' }) @MaxLength(500) reason: string;
}

export class DuplicateQuery extends PickType(PersonFieldsDto, ['fullName'] as const) {
  @IsOptional() @IsCalendarDate() birthDate?: string;
  @IsOptional() @IsIn(DATE_PRECISIONS) birthPrecision?: DatePrecision;
}

export class ReasonDto {
  @Trim() @IsString() @IsNotEmpty({ message: 'Give a reason' }) @MaxLength(500) reason: string;
}

export class WithdrawConsentDto {
  @IsCalendarDate({ notFuture: true }) withdrawnOn: string;
}

export class PeopleQuery {
  @Trim() @IsOptional() @IsString() @MaxLength(100) search?: string | null;
  @IsOptional() @IsUUID() branch?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) generation?: number;
  @IsOptional() @IsIn(['ACTIVE', 'SUSPENDED', 'ENDED', 'NON_MEMBER']) membership?: string;
  @IsOptional() @IsIn(['LIVING', 'DECEASED']) life?: string;
  /** Clerks only: people with no consent on record, or archived people */
  @IsOptional() @IsIn(['NO_CONSENT', 'ARCHIVED', 'UNCONNECTED']) show?: string;
  @Type(() => Number) @IsInt() @Min(1) page: number = 1;
}
