import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { BuildersService } from './builders.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { CurrentUser, AuthUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { RoleName } from '../common/enums/role.enum';
import { CreateBuilderDto } from './dto/create-builder.dto';
import { BusinessLifecycleService } from '../business-lifecycle/business-lifecycle.service';
import { assertDistributorMayCreateBusiness } from '../common/helpers/distributor-oversight.helper';

@ApiTags('Builders')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(RoleName.SUPER_ADMIN, RoleName.DISTRIBUTOR_ADMIN, RoleName.ORGANISATION_ADMIN, RoleName.BUILDER_ADMIN, RoleName.SUBBUILDER_ADMIN)
@Controller('builders')
export class BuildersController {
  constructor(private readonly service: BuildersService, private readonly lifecycle?: BusinessLifecycleService) {}

  @Get()
  findAll(
    @CurrentUser() user: AuthUser,
    @Query('distributorId') distributorId?: string,
    @Query('organisationId') organisationId?: string,
    @Query('parentBuilderId') parentBuilderId?: string,
  ) {
    return this.service.findAll(user, distributorId, organisationId, parentBuilderId);
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateBuilderDto) {
    // The Distributor adds Builders only through Invite Administrator.
    assertDistributorMayCreateBusiness(user);
    return this.service.create(user, dto);
  }

  /** Edit a builder or sub-builder inside the caller's own branch. */
  @Roles(RoleName.SUPER_ADMIN, RoleName.DISTRIBUTOR_ADMIN, RoleName.ORGANISATION_ADMIN, RoleName.BUILDER_ADMIN)
  @Patch(':id')
  async update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: any) {
    await this.service.assertDistributorMayEdit(user, id);
    return this.service.update(user, id, dto);
  }

  @Get(':id')
  findOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.findOne(user, id);
  }

  @Get(':id/overview')
  overview(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.getOverview(user, id);
  }

  // Only the Distributor workspace (and Super Admin) invites administrators.
  @Roles(RoleName.SUPER_ADMIN, RoleName.DISTRIBUTOR_ADMIN)
  @Post(':id/invite-administrator')
  inviteAdministrator(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: any) {
    return this.service.inviteAdministrator(user, id, dto);
  }

  /** What is still under it (the Remove dialog lists this). */
  @Roles(RoleName.SUPER_ADMIN, RoleName.DISTRIBUTOR_ADMIN, RoleName.ORGANISATION_ADMIN, RoleName.BUILDER_ADMIN)
  @Get(':id/removal-check')
  removalCheck(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.lifecycle!.removalCheck(user, 'builder', id);
  }

  /** Disable / enable (reversible). Its administrator cannot sign in while disabled. */
  @Roles(RoleName.SUPER_ADMIN, RoleName.DISTRIBUTOR_ADMIN, RoleName.ORGANISATION_ADMIN, RoleName.BUILDER_ADMIN)
  @Patch(':id/status')
  setStatus(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: { isEnabled?: unknown }) {
    return this.lifecycle!.setEnabled(user, 'builder', id, body?.isEnabled);
  }

  /** Soft delete; refused (409) while sub-businesses or societies remain. */
  @Roles(RoleName.SUPER_ADMIN, RoleName.DISTRIBUTOR_ADMIN, RoleName.ORGANISATION_ADMIN, RoleName.BUILDER_ADMIN)
  @Delete(':id')
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: { confirmName?: unknown }) {
    return this.lifecycle!.remove(user, 'builder', id, body?.confirmName);
  }
}
