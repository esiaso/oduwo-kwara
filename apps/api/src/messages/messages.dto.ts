import {
  MESSAGE_CHANNELS,
  MESSAGE_KINDS,
  MESSAGE_STATUSES,
  type MessageChannel,
  type MessageKind,
  type MessageStatus,
} from '@family/shared';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsIn, IsInt, IsOptional, Min, ValidateNested } from 'class-validator';

export class MessageQuery {
  @IsOptional() @IsIn(MESSAGE_KINDS) kind?: MessageKind;
  @IsOptional() @IsIn(MESSAGE_STATUSES) status?: MessageStatus;
  @Type(() => Number) @IsInt() @Min(1) page: number = 1;
}

class TurnedOffDto {
  @IsIn(MESSAGE_KINDS) kind: MessageKind;
  @IsIn(MESSAGE_CHANNELS) channel: MessageChannel;
}

export class MessageChoicesDto {
  @IsArray() @ArrayMaxSize(12) @ValidateNested({ each: true }) @Type(() => TurnedOffDto) off: TurnedOffDto[];
}
