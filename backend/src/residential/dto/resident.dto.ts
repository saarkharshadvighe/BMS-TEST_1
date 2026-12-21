import {
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

export const RESIDENT_PASSWORD_MIN = 8;
export const RESIDENT_TYPES = ['Owner', 'Tenant', 'Family Member'] as const;

/** Password: at least 8 characters with at least one letter and one number. */
export const RESIDENT_PASSWORD_RULE = /^(?=.*[A-Za-z])(?=.*\d).{8,128}$/;
export const RESIDENT_PASSWORD_MESSAGE =
  'Password must be 8–128 characters and contain at least one letter and one number';

export class RegisterResidentDto {
  @IsString() @IsNotEmpty() @MaxLength(64)
  societyId: string;

  /** The society's join code: required as a second check after society name search. */
  @IsString() @IsNotEmpty({ message: 'Society code is required' }) @MaxLength(32)
  societyCode: string;

  @IsString() @IsNotEmpty() @MaxLength(64)
  towerId: string;

  @IsString() @IsNotEmpty() @MaxLength(64)
  flatId: string;

  @IsOptional() @IsIn(RESIDENT_TYPES as unknown as string[])
  residentType?: string;

  @IsString() @IsNotEmpty({ message: 'Full name is required' }) @MaxLength(120)
  fullName: string;

  @IsEmail({}, { message: 'Enter a valid email address' }) @MaxLength(254)
  email: string;

  @IsString() @Matches(/^[0-9+\-\s()]{7,20}$/, { message: 'Enter a valid mobile number' })
  mobile: string;

  @IsString() @Matches(RESIDENT_PASSWORD_RULE, { message: RESIDENT_PASSWORD_MESSAGE })
  password: string;
}

export class RegisterResidentGoogleDto {
  @IsString() @IsNotEmpty()
  idToken: string;

  @IsString() @IsNotEmpty() @MaxLength(64)
  societyId: string;

  @IsString() @IsNotEmpty({ message: 'Society code is required' }) @MaxLength(32)
  societyCode: string;

  @IsString() @IsNotEmpty() @MaxLength(64)
  towerId: string;

  @IsString() @IsNotEmpty() @MaxLength(64)
  flatId: string;

  @IsOptional() @IsIn(RESIDENT_TYPES as unknown as string[])
  residentType?: string;

  @IsString() @IsNotEmpty() @MaxLength(120)
  fullName: string;

  @IsString() @Matches(/^[0-9+\-\s()]{7,20}$/, { message: 'Enter a valid mobile number' })
  mobile: string;
}

export class VerifyResidentEmailDto {
  @IsEmail() @MaxLength(254)
  email: string;

  @IsString() @Matches(/^\d{6}$/, { message: 'Enter the 6-digit code' })
  code: string;

  @IsOptional() @IsString() @MaxLength(64)
  membershipId?: string;
}

export class EmailOnlyDto {
  @IsEmail({}, { message: 'Enter a valid email address' }) @MaxLength(254)
  email: string;
}

export class ResetPasswordDto {
  @IsEmail() @MaxLength(254)
  email: string;

  @IsString() @Matches(/^\d{6}$/, { message: 'Enter the 6-digit code' })
  code: string;

  @IsString() @MinLength(RESIDENT_PASSWORD_MIN) @MaxLength(128)
  newPassword: string;
}

export class RejectMembershipDto {
  @IsOptional() @IsString() @MaxLength(500)
  reason?: string;
}
