import { IsUUID } from 'class-validator';
import { MarriageFieldsDto } from '../people/people.dto.js';

export class CreateMarriageDto extends MarriageFieldsDto {
  @IsUUID() partnerAId: string;
  @IsUUID() partnerBId: string;
}
