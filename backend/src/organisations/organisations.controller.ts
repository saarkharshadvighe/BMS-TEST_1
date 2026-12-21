import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { OrganisationsService } from './organisations.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { RoleName } from '../common/enums/role.enum';
import { CurrentUser, AuthUser } from '../common/decorators/current-user.decorator';
import { OrganisationOnboardingService } from './organisation-onboarding.service';
import { CreateOrganisationDto } from './dto/create-organisation.dto';
import { BusinessLifecycleService } from '../business-lifecycle/business-lifecycle.service';
import { assertDistributorMayCreateBusiness } from '../common/helpers/distributor-oversight.helper';

@ApiTags('Organisations')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('organisations')
export class OrganisationsController {
  constructor(
    private readonly service: OrganisationsService,
    private readonly onboarding: OrganisationOnboardingService,
    private readonly lifecycle?: BusinessLifecycleService,
  ) {}

  // Only the Distributor workspace (and Super Admin) invites administrators.
  @Post(':id/invite-administrator')
  @Roles(RoleName.SUPER_ADMIN, RoleName.DISTRIBUTOR_ADMIN)
  inviteAdministrator(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: any) {
    return this.onboarding.inviteAdministrator(user, id, dto);
  }

  @Get()
  findAll(
    @CurrentUser() user: AuthUser,
    @Query('distributorId') distributorId?: string,
    @Query('parentOrganisationId') parentOrganisationId?: string,
    @Query('search') search?: string,
  ) {
    return this.service.findAll(user, distributorId, search, parentOrganisationId);
  }

  @Get(':id')
  findOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.findOne(user, id);
  }

  @Get(':id/overview')
  overview(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.getOverview(user, id);
  }

  @Get(':id/hierarchy')
  hierarchy(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.getHierarchy(user, id);
  }

  @Roles(RoleName.SUPER_ADMIN, RoleName.DISTRIBUTOR_ADMIN, RoleName.ORGANISATION_ADMIN)
  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateOrganisationDto) {
    // The Distributor adds Organisations only through Invite Administrator.
    assertDistributorMayCreateBusiness(user);
    return this.service.create(user, dto);
  }

  @Roles(RoleName.SUPER_ADMIN, RoleName.DISTRIBUTOR_ADMIN, RoleName.ORGANISATION_ADMIN)
  @Patch(':id')
  async update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: any) {
    await this.service.assertDistributorMayEdit(user, id);
    return this.service.update(user, id, dto);
  }

  /** What is still under it (the Remove dialog lists this). */
  @Roles(RoleName.SUPER_ADMIN, RoleName.DISTRIBUTOR_ADMIN, RoleName.ORGANISATION_ADMIN)
  @Get(':id/removal-check')
  removalCheck(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.lifecycle!.removalCheck(user, 'organisation', id);
  }

  /** Disable / enable (reversible). Its administrator cannot sign in while disabled. */
  @Roles(RoleName.SUPER_ADMIN, RoleName.DISTRIBUTOR_ADMIN, RoleName.ORGANISATION_ADMIN)
  @Patch(':id/status')
  setStatus(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: { isEnabled?: unknown }) {
    return this.lifecycle!.setEnabled(user, 'organisation', id, body?.isEnabled);
  }

  /** Soft delete; refused (409) while sub-businesses or societies remain. */
  @Roles(RoleName.SUPER_ADMIN, RoleName.DISTRIBUTOR_ADMIN, RoleName.ORGANISATION_ADMIN)
  @Delete(':id')
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: { confirmName?: unknown }) {
    return this.lifecycle!.remove(user, 'organisation', id, body?.confirmName);
  }
}
