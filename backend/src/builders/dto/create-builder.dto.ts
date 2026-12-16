import { IsBoolean, IsOptional, IsString } from 'class-validator';

export class CreateBuilderDto {
  @IsString()
  name: string;

  @IsOptional() @IsString() code?: string;
  @IsOptional() @IsString() distributorId?: string;
  @IsOptional() @IsString() organisationId?: string;
  @IsOptional() @IsString() parentBuilderId?: string;
  @IsOptional() @IsBoolean() isSubBuilder?: boolean;
  @IsOptional() @IsString() city?: string;
  @IsOptional() @IsString() state?: string;
  @IsOptional() @IsString() contact?: string;
}
