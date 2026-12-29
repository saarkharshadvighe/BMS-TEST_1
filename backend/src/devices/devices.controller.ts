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
import { ApiBearerAuth, ApiQuery, ApiTags } from '@nestjs/swagger';
import { DevicesService } from './devices.service';
import { TankHistoryService } from './tank-history.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { RoleName } from '../common/enums/role.enum';
import { CurrentUser, AuthUser } from '../common/decorators/current-user.decorator';

@ApiTags('Devices')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('devices')
export class DevicesController {
  constructor(
    private readonly service: DevicesService,
    private readonly tankHistory: TankHistoryService,
  ) {}

  @ApiQuery({ name: 'towerId', required: false, description: 'Filter by Tower UUID' })
  @ApiQuery({ name: 'search', required: false, description: 'Search by name, MAC, or slave address' })
  @Get()
  findAll(
    @CurrentUser() user: AuthUser,
    @Query('towerId') towerId?: string,
    @Query('search') search?: string,
  ) {
    return this.service.findAll(user, towerId, search);
  }

  @Get(':id')
  findOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.findOne(user, id);
  }

  @Get(':id/tanks')
  getTanks(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.getTanksDashboard(user, id);
  }

  @Get(':id/tanks/:slotNumber/history')
  async getTankHistory(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('slotNumber') slotNumber: string,
    @Query('range') range?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('maxPoints') maxPoints?: string,
  ) {
    await this.service.findOne(user, id);
    return this.tankHistory.getTankHistory(id, Number(slotNumber), {
      range,
      from,
      to,
      maxPoints: maxPoints ? Number(maxPoints) : undefined,
    });
  }

  @Roles(
    RoleName.SUPER_ADMIN,
    RoleName.DISTRIBUTOR_ADMIN,
    RoleName.ORGANISATION_ADMIN,
    RoleName.SOCIETY_ADMIN,
    RoleName.SOCIETY_HEAD,
  )
  @Get(':id/tanks/:slotNumber/anomalies')
  async getTankAnomalies(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('slotNumber') slotNumber: string,
    @Query('limit') limit?: string,
  ) {
    await this.service.findOne(user, id);
    return this.tankHistory.getSensorAnomalies(
      id,
      Number(slotNumber),
      limit ? Number(limit) : 50,
    );
  }

  @Roles(
    RoleName.SUPER_ADMIN,
    RoleName.DISTRIBUTOR_ADMIN,
    RoleName.ORGANISATION_ADMIN,
    RoleName.SOCIETY_ADMIN,
    RoleName.SOCIETY_HEAD,
  )
  @Patch(':id/tanks/:slotNumber/name')
  renameTank(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('slotNumber') slotNumber: string,
    @Body('tankName') tankName: string,
    @Body('capacityLiters') capacityLiters?: number | string | null,
  ) {
    return this.service.renameTank(
      user,
      id,
      Number(slotNumber),
      tankName,
      capacityLiters,
    );
  }

  @Get(':id/registers')
  getRegisters(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.getRegistersDebug(user, id);
  }

  @Post(':id/registers/read')
  readRegistersLive(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: { startAddress?: number; count?: number },
  ) {
    return this.service.readRegistersLive(
      user,
      id,
      Number(dto?.startAddress ?? 150),
      Number(dto?.count ?? 79),
    );
  }

  @Roles(
    RoleName.SUPER_ADMIN,
    RoleName.DISTRIBUTOR_ADMIN,
    RoleName.ORGANISATION_ADMIN,
    RoleName.SOCIETY_ADMIN,
    RoleName.SOCIETY_HEAD,
  )
  @Patch(':id/register-bank')
  updateRegisterBank(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: { customRegisterBank: any[] },
  ) {
    return this.service.updateCustomRegisterBank(user, id, dto?.customRegisterBank);
  }

  @Roles(
    RoleName.SUPER_ADMIN,
    RoleName.DISTRIBUTOR_ADMIN,
    RoleName.ORGANISATION_ADMIN,
    RoleName.SOCIETY_ADMIN,
    RoleName.SOCIETY_HEAD,
  )
  @Patch(':id/registers/:address')
  updateRegister(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('address') address: string,
    @Body() dto: { value: number; idempotencyKey?: string; expectedStateRevision?: number },
  ) {
    return this.service.updateRegisterValue(user, id, Number(address), dto?.value, {
      idempotencyKey: dto?.idempotencyKey,
      expectedStateRevision: dto?.expectedStateRevision,
    });
  }

  @Get(':id/registers/range-poll/status')
  getRangePollingStatus(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
  ) {
    return this.service.getRangePollingStatus(user, id);
  }

  @Roles(
    RoleName.SUPER_ADMIN,
    RoleName.DISTRIBUTOR_ADMIN,
    RoleName.ORGANISATION_ADMIN,
    RoleName.SOCIETY_ADMIN,
    RoleName.SOCIETY_HEAD,
  )
  @Post(':id/registers/range-poll/start')
  startRangePolling(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: { startAddress?: number; count?: number; intervalMs?: number },
  ) {
    return this.service.startRangePolling(
      user,
      id,
      dto?.startAddress ?? 0,
      dto?.count ?? 100,
      dto?.intervalMs ?? 2000,
    );
  }

  @Roles(
    RoleName.SUPER_ADMIN,
    RoleName.DISTRIBUTOR_ADMIN,
    RoleName.ORGANISATION_ADMIN,
    RoleName.SOCIETY_ADMIN,
    RoleName.SOCIETY_HEAD,
  )
  @Post(':id/registers/range-poll/stop')
  stopRangePolling(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
  ) {
    return this.service.stopRangePolling(user, id);
  }

  @Roles(
    RoleName.SUPER_ADMIN,
    RoleName.DISTRIBUTOR_ADMIN,
    RoleName.ORGANISATION_ADMIN,
    RoleName.SOCIETY_ADMIN,
    RoleName.SOCIETY_HEAD,
  )
  @Patch(':id/slots/:slotNumber/settings')
  updateSlotSettings(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('slotNumber') slotNumber: string,
    @Body() dto: any,
  ) {
    return this.service.updateSlotSettings(user, id, Number(slotNumber), dto);
  }

  @Get(':id/commands')
  getDeviceCommands(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.getDeviceCommands(user, id);
  }

  @Get(':id/commands/:commandId')
  getDeviceCommand(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('commandId') commandId: string,
  ) {
    return this.service.getDeviceCommand(user, id, commandId);
  }

  @Roles(
    RoleName.SUPER_ADMIN,
    RoleName.DISTRIBUTOR_ADMIN,
    RoleName.ORGANISATION_ADMIN,
    RoleName.SOCIETY_ADMIN,
    RoleName.SOCIETY_HEAD,
  )
  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: any) {
    return this.service.create(user, dto);
  }

  @Roles(
    RoleName.SUPER_ADMIN,
    RoleName.DISTRIBUTOR_ADMIN,
    RoleName.ORGANISATION_ADMIN,
    RoleName.SOCIETY_ADMIN,
    RoleName.SOCIETY_HEAD,
  )
  @Patch(':id')
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: any) {
    return this.service.update(user, id, dto);
  }

  @Roles(
    RoleName.SUPER_ADMIN,
    RoleName.DISTRIBUTOR_ADMIN,
    RoleName.ORGANISATION_ADMIN,
    RoleName.SOCIETY_ADMIN,
    RoleName.SOCIETY_HEAD,
  )
  @Delete(':id')
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.remove(user, id);
  }
}
