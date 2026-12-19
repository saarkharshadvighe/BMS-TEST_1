import { PublicRateLimitGuard } from '../common/guards/public-rate-limit.guard';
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
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { CurrentUser, AuthUser } from '../common/decorators/current-user.decorator';
import { SocietyOpsService } from './society-ops.service';

@ApiTags('Society Operations')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('society-ops')
export class SocietyOpsController {
  constructor(private readonly service: SocietyOpsService) {}

  @Get('dashboard')
  getDashboard(
    @CurrentUser() user: AuthUser,
    @Query('societyId') societyId?: string,
  ) {
    return this.service.getLiveDashboard(user, societyId);
  }

  @Get('staff')
  listStaff(
    @CurrentUser() user: AuthUser,
    @Query('societyId') societyId?: string,
    @Query('towerId') towerId?: string,
  ) {
    return this.service.listStaff(user, societyId, towerId);
  }

  @Post('staff')
  registerStaff(@CurrentUser() user: AuthUser, @Body() dto: any) {
    return this.service.registerStaff(user, dto);
  }

  @Patch('staff/:id')
  updateStaff(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: any,
  ) {
    return this.service.updateStaff(user, id, dto);
  }

  @Get('problems')
  listProblems(
    @CurrentUser() user: AuthUser,
    @Query('societyId') societyId?: string,
  ) {
    return this.service.listProblems(user, societyId);
  }

  @Post('problems')
  createProblem(@CurrentUser() user: AuthUser, @Body() dto: any) {
    return this.service.createProblem(user, dto);
  }

  @Patch('problems/:id/action')
  handleProblemAction(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: any,
  ) {
    return this.service.handleProblemAction(user, id, dto);
  }

  @Get('chat/channels')
  getChatChannels(
    @CurrentUser() user: AuthUser,
    @Query('societyId') societyId?: string,
  ) {
    return this.service.getChatChannels(user, societyId);
  }

  @Get('chat/messages')
  getMessages(
    @CurrentUser() user: AuthUser,
    @Query('societyId') societyId?: string,
    @Query('towerId') towerId?: string,
  ) {
    return this.service.getMessages(user, societyId, towerId);
  }

  @Post('chat/messages')
  sendMessage(@CurrentUser() user: AuthUser, @Body() dto: any) {
    return this.service.sendMessage(user, dto);
  }

  @Get('registrations')
  listRegistrations(
    @CurrentUser() user: AuthUser,
    @Query('societyId') societyId?: string,
  ) {
    return this.service.listRegistrations(user, societyId);
  }

  @Patch('registrations/:id/verify')
  verifyRegistration(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: any,
  ) {
    return this.service.verifyRegistration(user, id, dto);
  }
}

@ApiTags('Public Resident Registration')
@Controller('society-ops/public')
export class PublicSocietyOpsController {
  constructor(private readonly service: SocietyOpsService) {}

  @Get('societies')
  getPublicSocieties() {
    return this.service.getPublicSocieties();
  }

  @UseGuards(PublicRateLimitGuard)
  @Post('register')
  registerResident(@Body() dto: any) {
    return this.service.publicRegisterResident(dto);
  }
}
