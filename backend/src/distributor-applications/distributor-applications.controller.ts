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

  @Post('distributor-applications')
  submit(@Body() dto: any) {
    return this.service.submit(dto);
  }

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

  @Post('invitations/verify')
  verifyInvitation(@Body() body: { token: string }) {
    return this.service.verifyInvitation(body.token);
  }

  @Post('invitations/activate')
  @UseGuards(OptionalJwtAuthGuard)
  activateInvitation(
    @Body() body: { token: string; password: string },
    @CurrentUser() user: AuthUser | null,
  ) {
    return this.service.activateInvitation(body.token, body.password, user);
  }
}
