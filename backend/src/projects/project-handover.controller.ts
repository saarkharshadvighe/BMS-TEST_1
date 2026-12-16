import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser, AuthUser } from '../common/decorators/current-user.decorator';
import { RoleName } from '../common/enums/role.enum';
import { ProjectHandoverService } from './project-handover.service';

@ApiTags('Project Handover') @ApiBearerAuth() @UseGuards(JwtAuthGuard, RolesGuard) @Controller('project-handovers')
@Roles(RoleName.SUPER_ADMIN, RoleName.DISTRIBUTOR_ADMIN, RoleName.ORGANISATION_ADMIN, RoleName.BUILDER_ADMIN, RoleName.SUBBUILDER_ADMIN)
export class ProjectHandoverController {
  constructor(private readonly service: ProjectHandoverService) {}
  @Get() list(@CurrentUser() user: AuthUser, @Query('projectId') projectId?: string) { return this.service.list(user, projectId); }
  @Post() request(@CurrentUser() user: AuthUser, @Body() dto: any) { return this.service.request(user, dto); }
  @Post(':id/accept') accept(@CurrentUser() user: AuthUser, @Param('id') id: string) { return this.service.accept(user, id); }
}
