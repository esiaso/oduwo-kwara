import { IsNotEmpty, IsString, Length, Matches, MaxLength, MinLength } from 'class-validator';

export class LoginDto {
  /** Phone number or email address */
  @IsString() @IsNotEmpty() @MaxLength(200) identifier: string;
  @IsString() @IsNotEmpty() @MaxLength(200) password: string;
}

export class CodeDto {
  @IsString() @Matches(/^\d{6}$/, { message: 'Enter the 6-digit code' }) code: string;
}

export class SetupDto {
  @IsString() @Length(20, 100) token: string;
  @IsString()
  @MinLength(10, { message: 'Use at least 10 characters for your password' })
  @MaxLength(200)
  password: string;
}

export class ChangePasswordDto {
  @IsString() @IsNotEmpty() @MaxLength(200) currentPassword: string;
  @IsString()
  @MinLength(10, { message: 'Use at least 10 characters for your password' })
  @MaxLength(200)
  newPassword: string;
}
