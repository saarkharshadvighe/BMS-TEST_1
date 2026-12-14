import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CommunicationService } from '../communication/communication.service';
import { Roles } from '../common/decorators/roles.decorator';
import { RoleName } from '../common/enums/role.enum';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { RealtimeService } from './realtime.service';

@ApiTags('Realtime')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('realtime')
export class RealtimeController {
  constructor(
    private readonly realtimeService: RealtimeService,
    private readonly communicationService: CommunicationService,
  ) {}

  @Roles(RoleName.SUPER_ADMIN)
  @Get('health')
  getHealth() {
    const comm = this.communicationService.getStatusSummary();
    const realtime = this.realtimeService.getMetrics();
    const mem = process.memoryUsage();
    const status =
      comm.hardwareConnected || comm.simulationMode ? 'ok' : 'degraded';

    return {
      status,
      timestamp: new Date().toISOString(),
      communication: comm,
      realtime,
      process: {
        pid: process.pid,
        uptimeSeconds: Math.round(process.uptime()),
        memoryRssMb: Number((mem.rss / 1048576).toFixed(1)),
        heapUsedMb: Number((mem.heapUsed / 1048576).toFixed(1)),
      },
    };
  }
}
