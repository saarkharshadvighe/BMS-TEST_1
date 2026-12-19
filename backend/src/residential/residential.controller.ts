import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ResidentialService } from './residential.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { RoleName } from '../common/enums/role.enum';
import { CurrentUser, AuthUser } from '../common/decorators/current-user.decorator';

@ApiTags('Residential')
@Controller('residential')
export class ResidentialController {
  constructor(private readonly service: ResidentialService) {}

  @Get('society-lookup')
  lookupSociety(@Query('code') code: string) {
    return this.service.lookupSociety(code);
  }

  @Get('towers')
  getPublicTowers(@Query('societyId') societyId: string) {
    return this.service.getPublicTowers(societyId);
  }

  @Get('flats')
  getPublicFlats(@Query('towerId') towerId: string) {
    return this.service.getPublicFlats(towerId);
  }

  @Post('register')
  register(@Body() dto: any) {
    return this.service.register(dto);
  }

  @Post('verify-email')
  verifyEmail(@Body() body: { email: string; code: string; membershipId?: string }) {
    return this.service.verifyEmail(body.email, body.code, body.membershipId);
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

  /** Society Head: add a resident directly to a flat of its own society (temporary password). */
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleName.SOCIETY_ADMIN)
  @Post('residents')
  addResident(@CurrentUser() user: AuthUser, @Body() dto: any) {
    return this.service.addResidentDirect(user, dto);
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
    @Body() body: { reason: string },
  ) {
    return this.service.rejectMembership(user, id, body?.reason);
  }
}
