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
import { OrganisationsService } from './organisations.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { RoleName } from '../common/enums/role.enum';
import { CurrentUser, AuthUser } from '../common/decorators/current-user.decorator';
import { OrganisationOnboardingService } from './organisation-onboarding.service';
import { CreateOrganisationDto } from './dto/create-organisation.dto';

@ApiTags('Organisations')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('organisations')
export class OrganisationsController {
  constructor(private readonly service: OrganisationsService, private readonly onboarding: OrganisationOnboardingService) {}

  @Post(':id/invite-administrator')
  @Roles(RoleName.SUPER_ADMIN, RoleName.DISTRIBUTOR_ADMIN, RoleName.ORGANISATION_ADMIN)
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
    return this.service.create(user, dto);
  }

  @Roles(RoleName.SUPER_ADMIN, RoleName.DISTRIBUTOR_ADMIN, RoleName.ORGANISATION_ADMIN)
  @Patch(':id')
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: any) {
    return this.service.update(user, id, dto);
  }
}
