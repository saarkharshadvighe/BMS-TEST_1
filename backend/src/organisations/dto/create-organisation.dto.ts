import { IsBoolean, IsInt, IsOptional, IsString, Min } from 'class-validator';

export class CreateOrganisationDto {
  @IsString()
  name: string;

  @IsOptional() @IsString() distributorId?: string;
  @IsOptional() @IsString() parentOrganisationId?: string;
  @IsOptional() @IsBoolean() isSubOrganisation?: boolean;
  @IsOptional() @IsString() address?: string;
  @IsOptional() @IsString() pincode?: string;
  @IsOptional() @IsString() contact?: string;
  @IsOptional() @IsInt() @Min(1) deviceLimit?: number;
  @IsOptional() @IsString() logoUrl?: string;
  @IsOptional() @IsString() themeUrl?: string;
  @IsOptional() @IsBoolean() isEnabled?: boolean;
  @IsOptional() @IsBoolean() isPaid?: boolean;
}
