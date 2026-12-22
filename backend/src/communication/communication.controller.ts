import { Body, Controller, Delete, ForbiddenException, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CommunicationService } from './communication.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { AuthUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { RoleName } from '../common/enums/role.enum';

@ApiTags('Communication')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('communication')
export class CommunicationController {
  constructor(private readonly service: CommunicationService) {}

  @Get('status')
  getStatus() {
    return this.service.getStatusSummary();
  }

  @Roles(RoleName.SUPER_ADMIN)
  @Post('connect')
  connect() {
    return this.service.connect();
  }

  @Roles(RoleName.SUPER_ADMIN)
  @Post('disconnect')
  disconnect() {
    this.service.disconnect();
    return this.service.getStatusSummary();
  }

  @Roles(RoleName.SUPER_ADMIN)
  @Patch('simulation')
  setSimulation(@Body('enabled') enabled: boolean) {
    if (this.service.isSimulationBlocked()) {
      throw new ForbiddenException('Simulation mode is disabled in production or unisolated environments');
    }
    return this.service.setSimulationMode(Boolean(enabled));
  }

  @Get('logs')
  getLogs(
    @Query('scope') scope?: string,
    @Query('topicDeviceId') topicDeviceId?: string,
  ) {
    return this.service.getModbusLogs(scope || 'registered', topicDeviceId);
  }

  @Roles(RoleName.SUPER_ADMIN)
  @Post('publish')
  publishRaw(
    @CurrentUser() user: AuthUser,
    @Body()
    dto: {
      topic: string;
      payload: string;
      format: 'hex' | 'json' | 'text';
      qos?: number;
      retain?: boolean;
    },
  ) {
    return this.service.publishMqttCommand(dto, user);
  }

  @Roles(RoleName.SUPER_ADMIN)
  @Post('modbus-command')
  sendModbusCommand(
    @CurrentUser() user: AuthUser,
    @Body()
    dto: {
      deviceId: string;
      fc: number;
      address: number;
      qtyOrValue: number;
    },
  ) {
    return this.service.sendModbusQuickCommand(dto, user);
  }

  @Roles(RoleName.SUPER_ADMIN)
  @Delete('logs')
  clearLogs() {
    return this.service.clearModbusLogs();
  }

  @Get('broker-settings')
  getBrokerSettings() {
    return this.service.getBrokerSettings();
  }

  @Roles(RoleName.SUPER_ADMIN)
  @Patch('broker-settings')
  updateBrokerSettings(@Body() dto: any) {
    return this.service.updateBrokerSettings(dto);
  }

  @Roles(RoleName.SUPER_ADMIN)
  @Get('diagnostics/status')
  getDiagnosticStatus() {
    return this.service.getDiagnosticSessionStatus();
  }

  @Roles(RoleName.SUPER_ADMIN)
  @Post('diagnostics/start')
  startDiagnostics(@Body() dto: { topicFilter?: string; ttlMs?: number }) {
    return this.service.startDiagnosticSession(dto);
  }

  @Roles(RoleName.SUPER_ADMIN)
  @Post('diagnostics/stop')
  stopDiagnostics() {
    return this.service.stopDiagnosticSession();
  }

  @Roles(RoleName.SUPER_ADMIN)
  @Get('queue-diagnostics')
  getQueueDiagnostics() {
    return this.service.getQueueDiagnostics();
  }

  @Roles(RoleName.SUPER_ADMIN)
  @Get('learning-status')
  getLearningStatus() {
    return this.service.getLearningDashboardSummary();
  }

  @Roles(RoleName.SUPER_ADMIN)
  @Post('learning-relearn')
  relearnSensor(@Body() dto: { deviceId: string; sensorSlot: number }) {
    return this.service.triggerSensorRelearn(dto.deviceId, Number(dto.sensorSlot));
  }

  @Roles(RoleName.SUPER_ADMIN)
  @Post('learning-reset')
  resetLearning(
    @Body()
    dto: {
      mode: 'selected' | 'all';
      sensors?: Array<{ deviceId: string; sensorSlot: number }>;
    },
  ) {
    return this.service.resetSensorLearning(dto);
  }

  @Roles(RoleName.SUPER_ADMIN)
  @Post('polling-selection')
  updatePollingSelection(
    @Body()
    dto: {
      mode: 'set_devices' | 'only_selected' | 'resume_all' | 'pause_all';
      deviceIds?: string[];
      autoPolling?: boolean;
    },
  ) {
    return this.service.updatePollingSelection(dto);
  }

  @Roles(RoleName.SUPER_ADMIN)
  @Patch('lora-guard')
  updateLoraGuard(@Body('loraTurnaroundMs') loraTurnaroundMs: number) {
    return this.service.updateLoraGuard(loraTurnaroundMs);
  }

  @Roles(RoleName.SUPER_ADMIN)
  @Get('commands/:commandId')
  getWriteCommand(@Param('commandId') commandId: string) {
    return this.service.getWriteCommand(commandId);
  }

  @Roles(RoleName.SUPER_ADMIN)
  @Get('commands/device/:deviceId')
  getDeviceWriteCommands(@Param('deviceId') deviceId: string) {
    return this.service.getDeviceWriteCommands(deviceId);
  }
}
