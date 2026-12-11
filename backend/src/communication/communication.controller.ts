import { Body, Controller, Get, Patch, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CommunicationService } from './communication.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';

@ApiTags('Communication')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('communication')
export class CommunicationController {
  constructor(private readonly service: CommunicationService) {}

  @Get('status')
  getStatus() {
    return this.service.getStatusSummary();
  }

  @Patch('simulation')
  setSimulation(@Body('enabled') enabled: boolean) {
    return this.service.setSimulationMode(Boolean(enabled));
  }
}
