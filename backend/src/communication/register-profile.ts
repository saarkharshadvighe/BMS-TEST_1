export type RegisterSafetyClass = 'telemetry' | 'status' | 'config' | 'actuator_blocked' | 'system_unverified';
export type RegisterVerificationStatus = 'VERIFIED' | 'UNVERIFIED' | 'BLOCKED';

export interface RegisterProfileEntry {
  name: string;
  declaredAddress: number;
  wireAddress: number;
  supportedFcs: number[];
  permission: 'ro' | 'rw' | 'blocked';
  dataType: 'uint16';
  signed: false;
  scalingFactor: number | null;
  unit: string | null;
  validRange: [number, number] | null;
  pollingGroup: 'fast_telemetry' | 'operational' | 'config' | 'system' | 'blocked';
  freshnessThresholdMs: number;
  safetyClass: RegisterSafetyClass;
  verificationStatus: RegisterVerificationStatus;
  metadataSource?: 'DATA.h_macro' | 'software_fixture' | 'unverified';
  hardwareVerified?: boolean;
  notes?: string;
}

export interface ControllerRegisterProfile {
  profileId: string;
  profileVersion: string;
  controllerModel: string;
  supportedSensorCount: number;
  supportedFunctionCodes: number[];
  blockedFunctionCodes: number[];
  wireAddressingMode: 'zero-based';
  blockedRegisters: number[];
  readGroups: Array<{ group: string; startAddr: number; count: number; intervalPriority: 'high' | 'medium' | 'low' }>;
}

export const SAARK_WLM_STD_V1: ControllerRegisterProfile = {
  profileId: 'saark-wlm-std',
  profileVersion: '1.0.0',
  controllerModel: 'SAARK-WLM-8CH',
  supportedSensorCount: 8,
  supportedFunctionCodes: [3, 6],
  blockedFunctionCodes: [16],
  wireAddressingMode: 'zero-based',
  blockedRegisters: [157, 167, 177, 187, 197, 207, 217, 227, 375, 376, 377],
  readGroups: [
    { group: 'sensor_live', startAddr: 150, count: 79, intervalPriority: 'high' },
    { group: 'tank_settings', startAddr: 251, count: 77, intervalPriority: 'low' },
    { group: 'hardware_io', startAddr: 28, count: 12, intervalPriority: 'medium' },
    { group: 'sensor_ma', startAddr: 101, count: 4, intervalPriority: 'medium' },
    { group: 'comm_system', startAddr: 336, count: 17, intervalPriority: 'low' },
    { group: 'motor_io', startAddr: 375, count: 8, intervalPriority: 'low' },
    { group: 'model_info', startAddr: 385, count: 8, intervalPriority: 'low' },
    { group: 'master_slave', startAddr: 401, count: 2, intervalPriority: 'low' },
  ],
};

const KNOWN_PROFILES: Record<string, ControllerRegisterProfile> = {
  [SAARK_WLM_STD_V1.profileId]: SAARK_WLM_STD_V1,
};

export function getRegisterProfile(profileId = 'saark-wlm-std'): ControllerRegisterProfile | null {
  return KNOWN_PROFILES[profileId] ?? null;
}

export function buildDataHRegisterInventory(): RegisterProfileEntry[] {
  const entries: RegisterProfileEntry[] = [];
  entries.push({
    name: 'SENSOR_ENABLE_MASK',
    declaredAddress: 150,
    wireAddress: 150,
    supportedFcs: [3],
    permission: 'ro',
    dataType: 'uint16',
    signed: false,
    scalingFactor: null,
    unit: 'bitmask',
    validRange: [0, 65535],
    pollingGroup: 'fast_telemetry',
    freshnessThresholdMs: 15000,
    safetyClass: 'status',
    verificationStatus: 'UNVERIFIED',
    metadataSource: 'DATA.h_macro',
    hardwareVerified: false,
    notes: 'Bit ordering and write permissions not documented in DATA.h',
  });

  for (let ch = 1; ch <= 8; ch += 1) {
    const liveBase = 151 + (ch - 1) * 10;
    const liveDefs: Array<[string, number, string | null, [number, number] | null, RegisterVerificationStatus]> = [
      [`SENSOR${ch}_VALUE1`, 0, null, [0, 65535], 'UNVERIFIED'],
      [`SENSOR${ch}_FAULT`, 1, null, [0, 1], 'VERIFIED'],
      [`SENSOR${ch}_CONNECT`, 2, null, [0, 1], 'VERIFIED'],
      [`Distance${ch}`, 3, 'cm', [0, 65535], 'VERIFIED'],
      [`Water_level_CM_${ch}`, 4, 'cm', [0, 65535], 'VERIFIED'],
      [`Water_level_PCT_${ch}`, 5, '%', [0, 100], 'VERIFIED'],
      [`RELAY_ON_OFF_STATUS_${ch}`, 7, null, [0, 1], 'VERIFIED'],
    ];
    for (const [name, offset, unit, validRange, verificationStatus] of liveDefs) {
      entries.push({
        name,
        declaredAddress: liveBase + offset,
        wireAddress: liveBase + offset,
        supportedFcs: [3],
        permission: 'ro',
        dataType: 'uint16',
        signed: false,
        scalingFactor: 1,
        unit,
        validRange,
        pollingGroup: 'fast_telemetry',
        freshnessThresholdMs: 15000,
        safetyClass: offset <= 5 ? 'telemetry' : 'status',
        verificationStatus,
        metadataSource: 'DATA.h_macro',
        hardwareVerified: false,
      });
    }
    // Base + 6: RELAY_ON_OFF_CMD_1 has no assigned address in DATA.h; 2..8 remain blocked pending hardware safety verification
    entries.push({
      name: `RELAY_ON_OFF_CMD_${ch}`,
      declaredAddress: liveBase + 6,
      wireAddress: liveBase + 6,
      supportedFcs: [],
      permission: 'blocked',
      dataType: 'uint16',
      signed: false,
      scalingFactor: null,
      unit: null,
      validRange: null,
      pollingGroup: 'blocked',
      freshnessThresholdMs: 15000,
      safetyClass: 'actuator_blocked',
      verificationStatus: 'BLOCKED',
      metadataSource: 'DATA.h_macro',
      hardwareVerified: false,
      notes: ch === 1 ? 'DATA.h macro RELAY_ON_OFF_CMD_1 has no assigned register address' : 'Unverified remote relay command; kept blocked',
    });

    const setBase = 251 + (ch - 1) * 10;
    const setDefs: Array<[string, number, string | null, [number, number]]> = [
      [`SET_TANK_HEIGHT_${ch}`, 0, 'cm', [1, 2000]],
      [`SET_LOWER_LEVEL_TANK_${ch}`, 1, 'unit', [0, 2000]],
      [`SET_UPPER_LEVEL_TANK_${ch}`, 2, 'unit', [0, 2000]],
      [`SENSOR_TO_TANK_HEIGHT_CM_${ch}`, 3, 'cm', [0, 500]],
      [`SET_RELAY_CONTROL_MODE_${ch}`, 4, 'enum', [0, 2]],
      [`SET_SENSOR_TYPE_${ch}`, 5, 'enum', [0, 3]],
      [`SENSOR_MAX_LIMIT_${ch}`, 6, 'cm', [1, 2000]],
    ];
    for (const [name, offset, unit, validRange] of setDefs) {
      entries.push({
        name,
        declaredAddress: setBase + offset,
        wireAddress: setBase + offset,
        supportedFcs: [3, 6],
        permission: 'rw',
        dataType: 'uint16',
        signed: false,
        scalingFactor: 1,
        unit,
        validRange,
        pollingGroup: 'config',
        freshnessThresholdMs: 60000,
        safetyClass: 'config',
        verificationStatus: 'VERIFIED',
        metadataSource: 'DATA.h_macro',
        hardwareVerified: false,
      });
    }
  }

  for (const [addr, name] of [
    [375, 'DO_MOTOR_OFF'],
    [376, 'DO_MOTOR_ON'],
    [377, 'DO_MOTOR_ON_DELAY'],
    [378, 'DO_MOTOR_ON_DELAY_REMAING'],
    [379, 'DO_SENSRO_DEVIDER'],
    [380, 'DO_Sensor_Connect'],
    [381, 'DO_Sensor_reading'],
    [382, 'Receive_mA_Value'],
  ] as const) {
    entries.push({
      name,
      declaredAddress: addr,
      wireAddress: addr,
      supportedFcs: addr >= 378 ? [3] : [],
      permission: addr >= 378 ? 'ro' : 'blocked',
      dataType: 'uint16',
      signed: false,
      scalingFactor: null,
      unit: null,
      validRange: null,
      pollingGroup: addr >= 378 ? 'system' : 'blocked',
      freshnessThresholdMs: 60000,
      safetyClass: addr >= 378 ? 'system_unverified' : 'actuator_blocked',
      verificationStatus: addr >= 378 ? 'UNVERIFIED' : 'BLOCKED',
      metadataSource: 'DATA.h_macro',
      hardwareVerified: false,
      notes: 'Motor command semantics (latched/momentary/interlocks) unverified in DATA.h; remote write blocked',
    });
  }

  return entries;
}
