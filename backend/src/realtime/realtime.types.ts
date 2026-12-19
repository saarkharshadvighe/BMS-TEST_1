import { DeviceAvailability } from '../communication/device-runtime-state';
import { RegisterValidity } from '../communication/device-state.store';

export const REALTIME_SCHEMA_VERSION = 2;

export interface RealtimeClientMessage {
  type:
    | 'auth'
    | 'device:subscribe'
    | 'device:unsubscribe'
    | 'scope:subscribe'
    | 'scope:unsubscribe'
    | 'device:resync'
    | 'ping';
  token?: string;
  deviceId?: string;
  towerId?: string;
  lastRevision?: number;
}

export interface DeviceSnapshotPayload {
  schemaVersion: number;
  deviceId: string;
  sessionEpoch: number;
  configGeneration: number;
  streamSeq: number;
  stateRevision: number;
  metadataRevision: number;
  persistedRevision: number;
  availability: DeviceAvailability;
  connectionStatus: 'Connected' | 'Not Connected';
  lastSuccessAt: string | null;
  dataAgeMs: number | null;
  isStale: boolean;
  registerValues: number[];
  registerValidity: RegisterValidity[];
  registerObservedAtMs: number[];
  desiredRegisters: Record<number, number>;
  persistencePending: boolean;
  persistenceError: string | null;
}

export interface DeviceDeltaPayload {
  schemaVersion: number;
  deviceId: string;
  sessionEpoch: number;
  configGeneration: number;
  streamSeq: number;
  baseRevision: number;
  stateRevision: number;
  metadataRevision: number;
  persistedRevision: number;
  availability: DeviceAvailability;
  connectionStatus: 'Connected' | 'Not Connected';
  isStale: boolean;
  observationAt: string | null;
  observedAddresses?: number[];
  changedRegisters: Record<number, number>;
  desiredRegisters?: Record<number, number>;
  persistenceStatus: 'clean' | 'pending' | 'persisted' | 'error';
  persistenceError?: string | null;
  metadataOnly?: boolean;
}
