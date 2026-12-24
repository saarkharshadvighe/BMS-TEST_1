import { IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class PublicRegisterResidentDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  fullName: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(254)
  email: string;

  @IsOptional()
  @IsString()
  @MaxLength(25)
  contactNumber?: string;

  @IsOptional()
  @IsString()
  @MaxLength(25)
  mobile?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  username: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  password: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  confirmPassword?: string;

  @IsUUID()
  societyId: string;

  @IsOptional()
  @IsUUID()
  requestedTowerId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  flatNumber?: string;
}
