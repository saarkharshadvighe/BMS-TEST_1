import { Body, Controller, Delete, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser, AuthUser } from '../common/decorators/current-user.decorator';
import { RoleName } from '../common/enums/role.enum';
import { StaffService } from './staff.service';

@ApiTags('Staff') @ApiBearerAuth() @UseGuards(JwtAuthGuard, RolesGuard) @Controller('staff')
export class StaffController {
  constructor(private readonly service: StaffService) {}

  @Get() @Roles(RoleName.SUPER_ADMIN, RoleName.DISTRIBUTOR_ADMIN, RoleName.ORGANISATION_ADMIN, RoleName.BUILDER_ADMIN, RoleName.SUBBUILDER_ADMIN, RoleName.SOCIETY_ADMIN)
  list(@CurrentUser() user: AuthUser, @Query('societyId') societyId?: string) { return this.service.list(user, societyId); }

  @Post('assign') @Roles(RoleName.SUPER_ADMIN, RoleName.DISTRIBUTOR_ADMIN, RoleName.ORGANISATION_ADMIN, RoleName.BUILDER_ADMIN, RoleName.SUBBUILDER_ADMIN, RoleName.SOCIETY_ADMIN)
  assign(@CurrentUser() user: AuthUser, @Body() dto: any) { return this.service.assign(user, dto); }

  @Delete(':id') @Roles(RoleName.SUPER_ADMIN, RoleName.DISTRIBUTOR_ADMIN, RoleName.ORGANISATION_ADMIN, RoleName.BUILDER_ADMIN, RoleName.SUBBUILDER_ADMIN, RoleName.SOCIETY_ADMIN)
  revoke(@CurrentUser() user: AuthUser, @Param('id') id: string) { return this.service.revoke(user, id); }
}
