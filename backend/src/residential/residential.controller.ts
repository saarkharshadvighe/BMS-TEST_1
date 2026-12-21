import { PublicRateLimitGuard, PublicRateLimitMax } from '../common/guards/public-rate-limit.guard';
import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ResidentialService } from './residential.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { RoleName } from '../common/enums/role.enum';
import { CurrentUser, AuthUser } from '../common/decorators/current-user.decorator';
import {
  EmailOnlyDto,
  RegisterResidentDto,
  RegisterResidentGoogleDto,
  RejectMembershipDto,
  VerifyResidentEmailDto,
} from './dto/resident.dto';

@ApiTags('Residential')
@Controller('residential')
export class ResidentialController {
  constructor(private readonly service: ResidentialService) {}

  @UseGuards(PublicRateLimitGuard)
  @PublicRateLimitMax(60)
  @Get('societies')
  listPublicSocieties() {
    return this.service.listPublicSocieties();
  }

  /** Society name autocomplete for resident sign-up (active societies, no society code). */
  @UseGuards(PublicRateLimitGuard)
  @PublicRateLimitMax(60)
  @Get('societies/search')
  searchSocieties(@Query('q') q: string) {
    return this.service.searchSocieties(q);
  }

  @UseGuards(PublicRateLimitGuard)
  @Get('society-lookup')
  lookupSociety(@Query('code') code: string) {
    return this.service.lookupSociety(code);
  }

  @UseGuards(PublicRateLimitGuard)
  @PublicRateLimitMax(60)
  @Get('towers')
  getPublicTowers(@Query('societyId') societyId: string) {
    return this.service.getPublicTowers(societyId);
  }

  @UseGuards(PublicRateLimitGuard)
  @PublicRateLimitMax(60)
  @Get('flats')
  getPublicFlats(@Query('towerId') towerId: string) {
    return this.service.getPublicFlats(towerId);
  }

  @UseGuards(PublicRateLimitGuard)
  @Post('register')
  register(@Body() dto: RegisterResidentDto) {
    return this.service.register(dto);
  }

  @UseGuards(PublicRateLimitGuard)
  @Post('google-register')
  registerWithGoogle(@Body() dto: RegisterResidentGoogleDto) {
    return this.service.registerWithGoogle(dto);
  }

  @UseGuards(PublicRateLimitGuard)
  @Post('verify-email')
  verifyEmail(@Body() body: VerifyResidentEmailDto) {
    return this.service.verifyEmail(body.email, body.code, body.membershipId);
  }

  /** Sends a new verification code (same answer whether or not the email exists). */
  @UseGuards(PublicRateLimitGuard)
  @Post('resend-code')
  resendCode(@Body() body: EmailOnlyDto) {
    return this.service.resendVerificationCode(body.email);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get('my-membership')
  getMyMembership(@CurrentUser() user: AuthUser) {
    return this.service.getMyMembership(user);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(
    RoleName.SUPER_ADMIN,
    RoleName.DISTRIBUTOR_ADMIN,
    RoleName.ORGANISATION_ADMIN,
    RoleName.SOCIETY_ADMIN,
  )
  @Get('pending-approvals')
  getPendingApprovals(@CurrentUser() user: AuthUser) {
    return this.service.getPendingApprovals(user);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(
    RoleName.SUPER_ADMIN,
    RoleName.DISTRIBUTOR_ADMIN,
    RoleName.ORGANISATION_ADMIN,
    RoleName.SOCIETY_ADMIN,
  )
  @Post('approvals/:id/approve')
  approve(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.approveMembership(user, id);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(
    RoleName.SUPER_ADMIN,
    RoleName.DISTRIBUTOR_ADMIN,
    RoleName.ORGANISATION_ADMIN,
    RoleName.SOCIETY_ADMIN,
  )
  @Post('memberships/:id/revoke')
  revoke(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.revokeMembership(user, id);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleName.SUPER_ADMIN, RoleName.DISTRIBUTOR_ADMIN, RoleName.ORGANISATION_ADMIN, RoleName.SOCIETY_ADMIN)
  @Post('approvals/:id/reject')
  reject(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() body: RejectMembershipDto,
  ) {
    return this.service.rejectMembership(user, id, body?.reason ?? '');
  }

  /** Re-sends the "new resident request" email to the society's Society Heads. */
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleName.SUPER_ADMIN, RoleName.DISTRIBUTOR_ADMIN, RoleName.ORGANISATION_ADMIN, RoleName.SOCIETY_ADMIN)
  @Post('approvals/:id/notify')
  resendApprovalNotification(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.resendApprovalNotification(user, id);
  }
}
