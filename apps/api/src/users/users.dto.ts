import { ROLES, type Role } from '@family/shared';
import { ArrayNotEmpty, ArrayUnique, IsArray, IsEmail, IsIn, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { Trim } from '../common/decorators.js';

export class SaveUserDto {
  @Trim() @IsString() @IsNotEmpty({ message: 'Enter a name' }) @MaxLength(120) displayName: string;
  @Trim() @IsOptional() @IsString() @MaxLength(30) phone?: string | null;
  @Trim() @IsOptional() @IsEmail({}, { message: 'Enter a real email address' }) @MaxLength(200) email?: string | null;
  /** The user's own record in the family tree */
  @IsOptional() @IsUUID() personId?: string | null;
  @IsArray()
  @ArrayNotEmpty({ message: 'Choose at least one role' })
  @ArrayUnique()
  @IsIn(ROLES, { each: true })
  roles: Role[];
}
