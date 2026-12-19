import { PublicRateLimitGuard } from '../common/guards/public-rate-limit.guard';
import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { DistributorApplicationsService } from './distributor-applications.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { RoleName } from '../common/enums/role.enum';
import { CurrentUser, AuthUser } from '../common/decorators/current-user.decorator';
import { OptionalJwtAuthGuard } from '../common/guards/optional-jwt-auth.guard';

@ApiTags('Distributor Applications & Invitations')
@Controller()
export class DistributorApplicationsController {
  constructor(private readonly service: DistributorApplicationsService) {}

  @UseGuards(PublicRateLimitGuard)
  @Post('distributor-applications')
  submit(@Body() dto: any) {
    return this.service.submit(dto);
  }

  @Get('public/distributors/:id/business-application-profile')
  publicDistributorProfile(@Param('id') id: string) {
    return this.service.publicDistributorProfile(id);
  }

  @UseGuards(PublicRateLimitGuard)
  @Post('public/business-applications')
  submitBusinessApplication(@Body() dto: any) {
    return this.service.submitBusinessApplication(dto);
  }

  @UseGuards(PublicRateLimitGuard)
  @Post('builder-applications')
  submitBuilder(@Body() dto: any) {
    return this.service.submit({ ...dto, businessType: 'builder' });
  }

  @UseGuards(PublicRateLimitGuard)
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
  findAllAdmin(@CurrentUser() user: AuthUser) {
    return this.service.findAllAdmin(user);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleName.SUPER_ADMIN)
  @Patch('admin/distributor-applications/:id/status')
  updateStatus(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() body: { status: string; remarks?: string },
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
    @Body() body: { remarks?: string },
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
    @Body() body: { remarks: string },
  ) {
    return this.service.reject(user, id, body?.remarks);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleName.SUPER_ADMIN)
  @Post('admin/distributor-applications/:id/resend-invitation')
  resendInvitation(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.resendInvitation(user, id);
  }

  @UseGuards(PublicRateLimitGuard)
  @Post('invitations/verify')
  verifyInvitation(@Body() body: { token: string }) {
    return this.service.verifyInvitation(body.token);
  }

  @UseGuards(PublicRateLimitGuard)
  @Post('invitations/activate')
  @UseGuards(OptionalJwtAuthGuard)
  activateInvitation(
    @Body() body: { token: string; password: string },
    @CurrentUser() user: AuthUser | null,
  ) {
    return this.service.activateInvitation(body.token, body.password, user);
  }

  @UseGuards(PublicRateLimitGuard)
  @Post('invitations/activate-firebase')
  activateInvitationWithFirebase(
    @Body() body: { token: string; idToken: string },
  ) {
    return this.service.activateInvitationWithFirebase(body.token, body.idToken);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleName.SUPER_ADMIN, RoleName.DISTRIBUTOR_ADMIN, RoleName.ORGANISATION_ADMIN, RoleName.BUILDER_ADMIN, RoleName.SUBBUILDER_ADMIN)
  @Get('admin/invitations')
  listInvitations(
    @CurrentUser() user: AuthUser,
    @Query('organisationId') organisationId?: string,
    @Query('builderId') builderId?: string,
  ) {
    return this.service.listInvitations(user, organisationId, builderId);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Post('admin/invitations')
  @Roles(RoleName.SUPER_ADMIN, RoleName.DISTRIBUTOR_ADMIN, RoleName.ORGANISATION_ADMIN, RoleName.BUILDER_ADMIN, RoleName.SUBBUILDER_ADMIN, RoleName.SOCIETY_ADMIN)
  createManagedInvitation(@CurrentUser() user: AuthUser, @Body() body: any) {
    return this.service.createManagedInvitation(user, body);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleName.SUPER_ADMIN, RoleName.DISTRIBUTOR_ADMIN, RoleName.ORGANISATION_ADMIN, RoleName.BUILDER_ADMIN, RoleName.SUBBUILDER_ADMIN)
  @Post('admin/invitations/:id/revoke')
  revokeInvitation(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.revokeInvitation(user, id);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleName.SUPER_ADMIN, RoleName.DISTRIBUTOR_ADMIN, RoleName.ORGANISATION_ADMIN, RoleName.BUILDER_ADMIN, RoleName.SUBBUILDER_ADMIN)
  @Post('admin/invitations/:id/resend')
  resendManagedInvitation(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.resendManagedInvitation(user, id);
  }
}
