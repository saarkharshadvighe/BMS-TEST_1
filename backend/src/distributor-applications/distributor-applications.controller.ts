import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { DistributorApplicationsService } from './distributor-applications.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { RoleName } from '../common/enums/role.enum';
import { CurrentUser, AuthUser } from '../common/decorators/current-user.decorator';
import { OptionalJwtAuthGuard } from '../common/guards/optional-jwt-auth.guard';
import { RateLimit, RateLimitGuard } from '../common/guards/rate-limit.guard';
import {
  ActivateInvitationDto,
  ApplicationRemarksDto,
  CreateDistributorApplicationDto,
  UpdateApplicationStatusDto,
  VerifyInvitationDto,
} from './dto/distributor-applications.dto';

const strictPipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
});

@ApiTags('Distributor Applications & Invitations')
@Controller()
@UsePipes(strictPipe)
export class DistributorApplicationsController {
  constructor(private readonly service: DistributorApplicationsService) {}

  @UseGuards(RateLimitGuard)
  @RateLimit({ bucket: 'dist-apply', maxRequests: 10, windowMs: 15 * 60 * 1000 })
  @Post('distributor-applications')
  submit(@Body() dto: CreateDistributorApplicationDto) {
    return this.service.submit(dto);
  }

  @UseGuards(RateLimitGuard)
  @RateLimit({ bucket: 'dist-status', maxRequests: 30, windowMs: 15 * 60 * 1000 })
  @Get('distributor-applications/status')
  checkStatus(
    @Query('referenceNumber') referenceNumber: string,
    @Query('contact') contact: string,
  ) {
    return this.service.findByReference(referenceNumber, contact);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleName.SUPER_ADMIN)
  @Get('admin/distributor-applications')
  findAllAdmin() {
    return this.service.findAllAdmin();
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleName.SUPER_ADMIN)
  @Patch('admin/distributor-applications/:id/status')
  updateStatus(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() body: UpdateApplicationStatusDto,
  ) {
    return this.service.updateStatus(user, id, body.status, body.remarks);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleName.SUPER_ADMIN)
  @Post('admin/distributor-applications/:id/approve')
  approve(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() body: ApplicationRemarksDto,
  ) {
    return this.service.approve(user, id, body?.remarks);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleName.SUPER_ADMIN)
  @Post('admin/distributor-applications/:id/reject')
  reject(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() body: ApplicationRemarksDto,
  ) {
    return this.service.reject(user, id, body?.remarks ?? '');
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleName.SUPER_ADMIN)
  @Post('admin/distributor-applications/:id/resend-invitation')
  resendInvitation(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.resendInvitation(user, id);
  }

  @UseGuards(RateLimitGuard)
  @RateLimit({ bucket: 'inv-verify', maxRequests: 20, windowMs: 15 * 60 * 1000 })
  @Post('invitations/verify')
  verifyInvitation(@Body() body: VerifyInvitationDto) {
    return this.service.verifyInvitation(body.token);
  }

  @UseGuards(RateLimitGuard, OptionalJwtAuthGuard)
  @RateLimit({ bucket: 'inv-activate', maxRequests: 10, windowMs: 15 * 60 * 1000 })
  @Post('invitations/activate')
  activateInvitation(
    @Body() body: ActivateInvitationDto,
    @CurrentUser() user: AuthUser | null,
  ) {
    return this.service.activateInvitation(
      body.token,
      body.password,
      user,
      body.confirmPassword,
    );
  }
}
