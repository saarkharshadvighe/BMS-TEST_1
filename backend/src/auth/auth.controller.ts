import { Body, Controller, Get, Post, UseGuards, UsePipes, ValidationPipe } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RateLimit, RateLimitGuard } from '../common/guards/rate-limit.guard';
import { CurrentUser, AuthUser } from '../common/decorators/current-user.decorator';
import { ForgotPasswordDto, LoginDto, ResetPasswordWithTokenDto } from './dto/auth.dto';

const strictPipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
});

@ApiTags('Auth')
@Controller('auth')
@UsePipes(strictPipe)
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('login')
  @UseGuards(RateLimitGuard)
  @RateLimit({
    bucket: 'auth_login_ip',
    maxRequests: Number(process.env.LOGIN_IP_MAX_REQUESTS || 30),
    windowMs: 15 * 60 * 1000,
  })
  login(@Body() dto: LoginDto) {
    return this.authService.login(
      dto.usernameOrEmail,
      dto.password,
      dto.portal,
      dto.assignmentId,
    );
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return user;
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post('logout')
  logout(@CurrentUser() user: AuthUser) {
    return this.authService.logout(user);
  }

  @Post('forgot-password')
  @UseGuards(RateLimitGuard)
  @RateLimit({
    bucket: 'auth_forgot_ip',
    maxRequests: 10,
    windowMs: 15 * 60 * 1000,
  })
  forgotPassword(@Body() dto: ForgotPasswordDto) {
    return this.authService.requestPasswordReset(dto.emailOrUsername);
  }

  @Post('reset-password')
  @UseGuards(RateLimitGuard)
  @RateLimit({
    bucket: 'auth_reset_ip',
    maxRequests: 10,
    windowMs: 15 * 60 * 1000,
  })
  resetPassword(@Body() dto: ResetPasswordWithTokenDto) {
    return this.authService.confirmPasswordReset(
      dto.token,
      dto.newPassword,
      dto.confirmPassword,
    );
  }
}
