import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export class OnboardingBusinessDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsEmail()
  email: string;

  @Matches(/^\d{10}$/, { message: 'Business phone must be 10 digits' })
  phone: string;

  @IsString()
  @IsNotEmpty()
  city: string;

  @IsString()
  @IsNotEmpty()
  state: string;

  @IsOptional()
  @IsString()
  address?: string;

  @IsOptional()
  @IsString()
  gstin?: string;

  @IsOptional()
  @IsString()
  rera?: string;
}

export class OnboardingAdminDto {
  @IsString()
  @IsNotEmpty()
  fullName: string;

  @IsEmail()
  email: string;

  @Matches(/^\d{10}$/, { message: 'Admin mobile must be 10 digits' })
  mobile: string;

  @IsOptional()
  @IsString()
  designation?: string;
}

export class CreateBusinessWithAdminDto {
  @IsIn(['ORGANISATION', 'SUB_ORGANISATION', 'BUILDER', 'SUB_BUILDER'])
  businessType: 'ORGANISATION' | 'SUB_ORGANISATION' | 'BUILDER' | 'SUB_BUILDER';

  @ValidateNested()
  @Type(() => OnboardingBusinessDto)
  business: OnboardingBusinessDto;

  @ValidateNested()
  @Type(() => OnboardingAdminDto)
  admin: OnboardingAdminDto;
}

export class InviteAdminToExistingBusinessDto {
  @IsIn(['ORGANISATION', 'BUILDER'])
  businessType: 'ORGANISATION' | 'BUILDER';

  @IsString()
  @IsNotEmpty()
  businessId: string;

  @IsString()
  @IsNotEmpty()
  fullName: string;

  @IsEmail()
  email: string;

  @Matches(/^\d{10}$/, { message: 'Admin mobile must be 10 digits' })
  mobile: string;

  @IsOptional()
  @IsString()
  designation?: string;

  @IsOptional()
  @IsBoolean()
  replace?: boolean;
}
