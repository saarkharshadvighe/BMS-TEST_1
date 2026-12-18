import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { CurrentUser, AuthUser } from '../common/decorators/current-user.decorator';
import { MaintenanceService } from './maintenance.service';
@ApiTags('Maintenance') @ApiBearerAuth() @UseGuards(JwtAuthGuard, RolesGuard) @Controller('maintenance')
export class MaintenanceController {
  constructor(private readonly service: MaintenanceService) {}
  @Get() list(@CurrentUser() user: AuthUser, @Query('societyId') societyId?: string) { return this.service.list(user, societyId); }
  @Post() create(@CurrentUser() user: AuthUser, @Body() body: any) { return this.service.create(user, body); }
  @Post(':id/assign') assign(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body('staffAssignmentId') staffAssignmentId: string) { return this.service.assign(user, id, staffAssignmentId); }
  @Patch(':id/progress') progress(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: any) { return this.service.updateProgress(user, id, body.status, Number(body.progressPercent), body.note); }
  @Post(':id/complete') complete(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body('notes') notes?: string) { return this.service.complete(user, id, notes); }
  @Post(':id/verify') verify(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: any) { return this.service.verify(user, id, body.approved === true, body.notes); }
}
