import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { BuildersService } from './builders.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { CurrentUser, AuthUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { RoleName } from '../common/enums/role.enum';
import { CreateBuilderDto } from './dto/create-builder.dto';

@ApiTags('Builders')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(RoleName.SUPER_ADMIN, RoleName.DISTRIBUTOR_ADMIN, RoleName.ORGANISATION_ADMIN, RoleName.BUILDER_ADMIN, RoleName.SUBBUILDER_ADMIN)
@Controller('builders')
export class BuildersController {
  constructor(private readonly service: BuildersService) {}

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
    return this.service.create(user, dto);
  }

  @Get(':id')
  findOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.findOne(user, id);
  }

  @Get(':id/overview')
  overview(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.getOverview(user, id);
  }

  @Roles(RoleName.SUPER_ADMIN, RoleName.DISTRIBUTOR_ADMIN, RoleName.ORGANISATION_ADMIN, RoleName.BUILDER_ADMIN)
  @Post(':id/invite-administrator')
  inviteAdministrator(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: any) {
    return this.service.inviteAdministrator(user, id, dto);
  }
}
