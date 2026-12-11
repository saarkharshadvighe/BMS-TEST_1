export interface IHardwareCommunicationService {
  readonly protocol: 'MQTT' | 'LoRaWAN' | 'Modbus' | 'Simulation';
  isHardwareConnected(): boolean;
  getConnectionStatus(deviceId: string): Promise<'Not Connected' | 'Connected'>;
}
