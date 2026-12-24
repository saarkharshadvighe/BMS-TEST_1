import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

export class CreateDistributorApplicationDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  companyName: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  registrationNumber?: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  gstNumber?: string;

  @IsOptional()
  @IsString()
  @MaxLength(250)
  address?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  city?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  state?: string;

  @IsOptional()
  @IsString()
  @MaxLength(12)
  pinCode?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  contactName: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  designation?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(254)
  contactEmail: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(25)
  contactMobile: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  operatingRegion: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  experience?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class UpdateApplicationStatusDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  status: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  remarks?: string;
}

export class ApplicationRemarksDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  remarks?: string;
}

export class VerifyInvitationDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(256)
  token: string;
}

export class ActivateInvitationDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(256)
  token: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  password: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  confirmPassword?: string;
}
