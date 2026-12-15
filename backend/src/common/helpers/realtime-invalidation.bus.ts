export interface RealtimeInvalidationHandlers {
  invalidateUser: (userId: string) => Promise<void> | void;
  invalidateDevice: (deviceId: string) => Promise<void> | void;
  invalidateAll?: () => Promise<void> | void;
}

/**
 * Lightweight process-local bus decoupling domain mutations (Users, Devices,
 * Residential, Societies, Towers) from RealtimeService without introducing
 * circular NestJS module dependencies.
 */
class RealtimeInvalidationBusImpl {
  private readonly listeners = new Set<RealtimeInvalidationHandlers>();

  register(handlers: RealtimeInvalidationHandlers): () => void {
    this.listeners.add(handlers);
    return () => {
      this.listeners.delete(handlers);
    };
  }

  async invalidateUser(userId: string): Promise<void> {
    if (!userId) return;
    for (const l of Array.from(this.listeners)) {
      try {
        await l.invalidateUser(userId);
      } catch {}
    }
  }

  async invalidateDevice(deviceId: string): Promise<void> {
    if (!deviceId) return;
    for (const l of Array.from(this.listeners)) {
      try {
        await l.invalidateDevice(deviceId);
      } catch {}
    }
  }

  async invalidateAll(): Promise<void> {
    for (const l of Array.from(this.listeners)) {
      try {
        await l.invalidateAll?.();
      } catch {}
    }
  }
}

export const RealtimeInvalidationBus = new RealtimeInvalidationBusImpl();
