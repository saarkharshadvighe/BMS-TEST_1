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
import { SocietiesService } from './societies.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { RoleName } from '../common/enums/role.enum';
import { CurrentUser, AuthUser } from '../common/decorators/current-user.decorator';

@ApiTags('Societies')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('societies')
export class SocietiesController {
  constructor(private readonly service: SocietiesService) {}

  @Get()
  findAll(
    @CurrentUser() user: AuthUser,
    @Query('organisationId') organisationId?: string,
    @Query('search') search?: string,
    @Query('builderId') builderId?: string,
  ) {
    return this.service.findAll(user, organisationId, search, builderId);
  }

  @Get(':id')
  findOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.findOne(user, id);
  }

  @Get(':id/head-status')
  headStatus(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.getHeadStatus(user, id);
  }

  @Get(':id/head-history')
  headHistory(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.getHeadHistory(user, id);
  }

  @Roles(RoleName.SUPER_ADMIN, RoleName.DISTRIBUTOR_ADMIN, RoleName.ORGANISATION_ADMIN, RoleName.BUILDER_ADMIN, RoleName.SUBBUILDER_ADMIN)
  @Post(':id/revoke-head')
  revokeHead(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.revokeHead(user, id);
  }

  @Roles(RoleName.SUPER_ADMIN, RoleName.ORGANISATION_ADMIN, RoleName.BUILDER_ADMIN)
  @Post(':id/replace-head')
  replaceHead(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: { fullName: string; email: string; mobile?: string; temporaryPassword?: string }) {
    return this.service.replaceHead(user, id, dto);
  }

  /** New temporary password for the active Head (returned once, emailed, must be changed on sign-in). */
  @Roles(RoleName.SUPER_ADMIN, RoleName.ORGANISATION_ADMIN, RoleName.BUILDER_ADMIN)
  @Post(':id/head/reset-password')
  resetHeadPassword(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.resetHeadPassword(user, id);
  }

  @Roles(
    RoleName.SUPER_ADMIN,
    RoleName.DISTRIBUTOR_ADMIN,
    RoleName.ORGANISATION_ADMIN,
    RoleName.BUILDER_ADMIN,
    RoleName.SUBBUILDER_ADMIN,
  )
  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: any) {
    return this.service.create(user, dto);
  }

  @Roles(
    RoleName.SUPER_ADMIN,
    RoleName.DISTRIBUTOR_ADMIN,
    RoleName.ORGANISATION_ADMIN,
    RoleName.BUILDER_ADMIN,
    RoleName.SUBBUILDER_ADMIN,
    RoleName.SOCIETY_ADMIN,
  )
  @Patch(':id')
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: any) {
    return this.service.update(user, id, dto);
  }

  /**
   * Appoint a Society Head with credentials (full name, email, mobile,
   * temporary password; `replace: true` to replace the active Head). Only the
   * Organisation or Builder that owns the society (or Super Admin) appoints;
   * the Distributor can view Heads.
   */
  @Roles(RoleName.SUPER_ADMIN, RoleName.ORGANISATION_ADMIN, RoleName.BUILDER_ADMIN)
  @Post(':id/appoint-head')
  appointHead(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: { fullName: string; email: string; mobile?: string; temporaryPassword: string; replace?: boolean },
  ) {
    return this.service.appointHead(user, id, dto);
  }
}
