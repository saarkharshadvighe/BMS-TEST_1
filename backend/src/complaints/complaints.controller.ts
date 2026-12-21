import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ComplaintsService } from './complaints.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { CurrentUser, AuthUser } from '../common/decorators/current-user.decorator';
import { CreateComplaintDto, EscalateComplaintDto, UpdateComplaintStatusDto } from './dto/complaint.dto';

@ApiTags('Complaints')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('complaints')
export class ComplaintsController {
  constructor(private readonly service: ComplaintsService) {}

  @Get()
  findAll(
    @CurrentUser() user: AuthUser,
    @Query('societyId') societyId?: string,
    @Query('status') status?: string,
    @Query('towerId') towerId?: string,
    @Query('category') category?: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    // Without "page" the response stays a plain array (existing callers); with it,
    // a page object { items, total, page, limit } with resident/society/tower names.
    return this.service.findAll(user, societyId, status, { towerId, category, search, page, limit });
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateComplaintDto) {
    return this.service.create(user, dto);
  }

  @Patch(':id/status')
  updateStatus(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() body: UpdateComplaintStatusDto,
  ) {
    return this.service.updateStatus(
      user,
      id,
      body.status,
      body.resolutionNotes,
      body.assignedToUserId,
    );
  }

  @Post(':id/escalate')
  escalate(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() body: EscalateComplaintDto,
  ) {
    return this.service.escalate(user, id, body?.level ?? '');
  }
}
