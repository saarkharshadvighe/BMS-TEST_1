import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString, MaxLength, ValidateIf } from 'class-validator';

export class LoginDto {
  @ApiProperty({ example: 'superadmin' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(254)
  usernameOrEmail: string;

  @ApiProperty({ example: 'Saark@123' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  password: string;

  @ApiProperty({ enum: ['platform_admin', 'distributor', 'society_head', 'residential'] })
  @IsString()
  @IsNotEmpty()
  portal: string;

  @ApiProperty({ required: false })
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @IsNotEmpty()
  assignmentId?: string;
}

export class ForgotPasswordDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(254)
  emailOrUsername: string;
}

export class ResetPasswordWithTokenDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(256)
  token: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  newPassword: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  confirmPassword?: string;
}
