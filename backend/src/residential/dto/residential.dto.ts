import { IsIn, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class RegisterResidentDto {
  @IsUUID()
  societyId: string;

  @IsUUID()
  towerId: string;

  @IsOptional()
  @IsUUID()
  flatId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  flatNumber?: string;

  @IsOptional()
  @IsIn(['Owner', 'Tenant', 'Family Member'])
  residentType?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  fullName: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(254)
  email: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(25)
  mobile: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  password: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  confirmPassword?: string;
}

export class VerifyEmailDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(254)
  email: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(16)
  code: string;
}

export class RejectMembershipDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason: string;
}
