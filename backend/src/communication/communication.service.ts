import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { IHardwareCommunicationService } from './communication.interface';
import { BrokerSettings } from './entities/broker-settings.entity';

@Injectable()
export class CommunicationService implements IHardwareCommunicationService {
  readonly protocol = 'Simulation' as const;
  private simulationMode = false;

  constructor(
    @InjectRepository(BrokerSettings)
    private readonly brokerRepo: Repository<BrokerSettings>,
  ) {}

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

  async getBrokerSettings(): Promise<BrokerSettings> {
    const existing = await this.brokerRepo.find({ take: 1 });
    if (existing.length > 0) return existing[0];
    const created = this.brokerRepo.create({
      mqttHost: 'network.saark.in',
      mqttPort: 1884,
      keepAliveSeconds: 60,
      rootTopic: '',
      wireAddressingMode: 'zero-based',
      rawModbusDiagEnabled: true,
      rawModbusTopicFilter: '+/MODBUS/#',
      clientId: 'SAARK_PLATFORM_21D3599C',
    });
    return this.brokerRepo.save(created);
  }

  async updateBrokerSettings(dto: Partial<BrokerSettings>) {
    const current = await this.getBrokerSettings();
    const port =
      dto.mqttPort !== undefined ? Number(dto.mqttPort) : current.mqttPort;
    const keepAlive =
      dto.keepAliveSeconds !== undefined
        ? Number(dto.keepAliveSeconds)
        : current.keepAliveSeconds;

    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new BadRequestException('MQTT Port must be between 1 and 65535');
    }
    if (!Number.isInteger(keepAlive) || keepAlive < 5 || keepAlive > 3600) {
      throw new BadRequestException(
        'Keep Alive must be between 5 and 3600 seconds',
      );
    }

    current.mqttHost =
      dto.mqttHost !== undefined && dto.mqttHost.trim().length > 0
        ? dto.mqttHost.trim()
        : current.mqttHost;
    current.mqttPort = port;
    current.keepAliveSeconds = keepAlive;
    current.rootTopic =
      dto.rootTopic !== undefined ? dto.rootTopic.trim() : current.rootTopic;
    current.wireAddressingMode =
      dto.wireAddressingMode === 'one-based' ? 'one-based' : 'zero-based';
    current.rawModbusDiagEnabled =
      dto.rawModbusDiagEnabled !== undefined
        ? Boolean(dto.rawModbusDiagEnabled)
        : current.rawModbusDiagEnabled;
    current.rawModbusTopicFilter =
      dto.rawModbusTopicFilter !== undefined &&
      dto.rawModbusTopicFilter.trim().length > 0
        ? dto.rawModbusTopicFilter.trim()
        : current.rawModbusTopicFilter;

    const saved = await this.brokerRepo.save(current);
    return {
      ...saved,
      reconnectQueued: true,
      message: `Broker settings saved (${saved.mqttHost}:${saved.mqttPort})`,
    };
  }
}
