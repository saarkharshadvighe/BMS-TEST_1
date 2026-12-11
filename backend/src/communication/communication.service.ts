import { Injectable } from '@nestjs/common';
import { IHardwareCommunicationService } from './communication.interface';

@Injectable()
export class CommunicationService implements IHardwareCommunicationService {
  readonly protocol = 'Simulation' as const;
  private simulationMode = false;

  isHardwareConnected(): boolean {
    return false;
  }

  async getConnectionStatus(): Promise<'Not Connected'> {
    return 'Not Connected';
  }

  getStatusSummary() {
    return {
      hardwareConnected: false,
      simulationMode: this.simulationMode,
      statusLabel: 'Not Connected',
      supportedFutureProtocols: ['LoRaWAN', 'MQTT', 'Modbus RTU/TCP'],
    };
  }

  setSimulationMode(enabled: boolean) {
    this.simulationMode = enabled;
    return this.getStatusSummary();
  }
}
