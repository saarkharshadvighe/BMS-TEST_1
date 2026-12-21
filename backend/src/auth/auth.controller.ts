import { PublicRateLimitGuard } from '../common/guards/public-rate-limit.guard';
import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiTags } from '@nestjs/swagger';
import { IsNotEmpty, IsString, ValidateIf } from 'class-validator';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { CurrentUser, AuthUser } from '../common/decorators/current-user.decorator';
import { PasswordResetService } from './password-reset.service';
import { EmailOnlyDto, ResetPasswordDto } from '../residential/dto/resident.dto';

class LoginDto {
  @ApiProperty({ example: 'superadmin' })
  @IsString()
  @IsNotEmpty()
  usernameOrEmail: string;

  @ApiProperty({ example: 'your-password' })
  @IsString()
  @IsNotEmpty()
  password: string;

  @ApiProperty({ enum: ['platform_admin', 'distributor', 'organisation', 'builder', 'society_head', 'residential', 'staff'] })
  @IsString()
  @IsNotEmpty()
  portal: string;

  @ApiProperty({ required: false })
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @IsNotEmpty()
  assignmentId?: string;
}

class FirebaseLoginDto {
  @ApiProperty({ description: 'Firebase ID token from client sign-in' })
  @IsString()
  @IsNotEmpty()
  idToken: string;

  @ApiProperty({ enum: ['platform_admin', 'distributor', 'organisation', 'builder', 'society_head', 'residential', 'staff'] })
  @IsString()
  @IsNotEmpty()
  portal: string;

  @ApiProperty({ required: false })
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @IsNotEmpty()
  assignmentId?: string;
}

class FirebaseWorkspacesDto {
  @ApiProperty({ description: 'Firebase ID token from client sign-in' })
  @IsString()
  @IsNotEmpty()
  idToken: string;
}

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly passwordReset: PasswordResetService,
  ) {}

  /** Forgot password: emails a 6-digit code (same response whether or not the account exists). */
  @UseGuards(PublicRateLimitGuard)
  @Post('forgot-password')
  forgotPassword(@Body() body: EmailOnlyDto) {
    return this.passwordReset.requestReset(body.email);
  }

  /** Forgot password: sets a new password with the emailed code. */
  @UseGuards(PublicRateLimitGuard)
  @Post('reset-password')
  resetPassword(@Body() body: ResetPasswordDto) {
    return this.passwordReset.resetPassword(body.email, body.code, body.newPassword);
  }

  @UseGuards(PublicRateLimitGuard)
  @Post('login')
  login(@Body() dto: LoginDto) {
    return this.authService.login(
      dto.usernameOrEmail,
      dto.password,
      dto.portal,
      dto.assignmentId,
    );
  }

  @UseGuards(PublicRateLimitGuard)
  @Post('firebase-login')
  firebaseLogin(@Body() dto: FirebaseLoginDto) {
    return this.authService.firebaseLogin(
      dto.idToken,
      dto.portal,
      dto.assignmentId,
    );
  }

  @UseGuards(PublicRateLimitGuard)
  @Post('firebase-workspaces')
  firebaseWorkspaces(@Body() dto: FirebaseWorkspacesDto) {
    return this.authService.resolveFirebaseWorkspaces(dto.idToken);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return user;
  }
}
