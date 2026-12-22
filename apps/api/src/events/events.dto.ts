import { ATTENDANCE_STATUSES, type AttendanceStatus, EVENT_KINDS, type EventKind } from '@family/shared';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { IsCalendarDate, Trim } from '../common/decorators.js';

export class EventDto {
  @IsIn(EVENT_KINDS, { message: 'Choose the kind of event' }) kind: EventKind;
  @Trim() @IsString() @IsNotEmpty({ message: 'Give the event a name' }) @MaxLength(120) title: string;
  @IsCalendarDate() date: string;
  /** Kenyan time, 24 hours */
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, { message: 'Enter the starting time' }) time: string;
  @Trim() @IsOptional() @IsString() @MaxLength(200) place?: string | null;
  @Trim() @IsOptional() @IsString() @MaxLength(4000) details?: string | null;
}

export class EventQuery {
  @IsIn(['UPCOMING', 'PAST']) when: 'UPCOMING' | 'PAST' = 'UPCOMING';
  @Type(() => Number) @IsInt() @Min(1) page: number = 1;
}

export class MinutesDto {
  @Trim() @IsOptional() @IsString() @MaxLength(50_000) minutes?: string | null;
}

class AttendanceChangeDto {
  @IsUUID() personId: string;
  /** Null when they were not there and sent no word */
  @IsOptional() @IsIn(ATTENDANCE_STATUSES) status: AttendanceStatus | null;
}

export class AttendanceDto {
  @IsArray() @ArrayMaxSize(2000) @ValidateNested({ each: true }) @Type(() => AttendanceChangeDto) changes: AttendanceChangeDto[];
}

export class AnnouncementDto {
  @Trim() @IsString() @IsNotEmpty({ message: 'Give it a heading' }) @MaxLength(120) title: string;
  @Trim() @IsString() @IsNotEmpty({ message: 'Write the announcement' }) @MaxLength(4000) body: string;
  @IsOptional() @IsCalendarDate() showUntil?: string | null;
}
