import { monitorEventLoopDelay } from 'perf_hooks';
import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CommunicationService } from '../communication/communication.service';
import { Roles } from '../common/decorators/roles.decorator';
import { RoleName } from '../common/enums/role.enum';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { RealtimeService } from './realtime.service';

@ApiTags('Realtime')
@Controller('realtime')
export class RealtimeController {
  private readonly loopMonitor = monitorEventLoopDelay({ resolution: 20 });

  constructor(
    private readonly realtimeService: RealtimeService,
    private readonly communicationService: CommunicationService,
  ) {
    this.loopMonitor.enable();
  }

  @Get('live')
  getLiveness() {
    return {
      status: 'alive',
      pid: process.pid,
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    };
  }

  @Get('ready')
  getReadiness() {
    const comm = this.communicationService.getStatusSummary();
    const ready = comm.hardwareConnected || comm.simulationMode;
    return {
      status: ready ? 'ready' : 'not_ready',
      hardwareConnected: comm.hardwareConnected,
      simulationMode: comm.simulationMode,
      timestamp: new Date().toISOString(),
    };
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleName.SUPER_ADMIN)
  @Get('health')
  getHealth() {
    const comm = this.communicationService.getStatusSummary();
    const realtime = this.realtimeService.getMetrics();
    const mem = process.memoryUsage();
    const cpu = process.cpuUsage();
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
        heapTotalMb: Number((mem.heapTotal / 1048576).toFixed(1)),
        cpuUserMs: Math.round(cpu.user / 1000),
        cpuSystemMs: Math.round(cpu.system / 1000),
        eventLoopDelayP50Ms: Number((this.loopMonitor.percentile(50) / 1e6).toFixed(2)),
        eventLoopDelayP99Ms: Number((this.loopMonitor.percentile(99) / 1e6).toFixed(2)),
      },
    };
  }
}
