export interface LatencyStats {
  count: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  maxMs: number;
}

class BoundedLatencySeries {
  private readonly samples: number[] = [];
  private readonly maxSamples: number;

  constructor(maxSamples = 500) {
    this.maxSamples = maxSamples;
  }

  record(ms: number) {
    if (!Number.isFinite(ms) || ms < 0) return;
    if (this.samples.length >= this.maxSamples) {
      this.samples.shift();
    }
    this.samples.push(ms);
  }

  getStats(): LatencyStats {
    if (this.samples.length === 0) {
      return { count: 0, p50Ms: 0, p95Ms: 0, p99Ms: 0, maxMs: 0 };
    }
    const sorted = [...this.samples].sort((a, b) => a - b);
    const pick = (p: number) =>
      Number(sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p))].toFixed(2));
    return {
      count: sorted.length,
      p50Ms: pick(0.5),
      p95Ms: pick(0.95),
      p99Ms: pick(0.99),
      maxMs: Number(sorted[sorted.length - 1].toFixed(2)),
    };
  }
}

export class CommunicationLatencyMetrics {
  readonly fc03 = new BoundedLatencySeries(500);
  readonly fc06Ack = new BoundedLatencySeries(500);
  readonly fc06Verified = new BoundedLatencySeries(500);
  readonly stateMerge = new BoundedLatencySeries(500);
  schedulerWakeups = 0;
  coalescedReads = 0;

  getSummary() {
    return {
      fc03: this.fc03.getStats(),
      fc06Ack: this.fc06Ack.getStats(),
      fc06Verified: this.fc06Verified.getStats(),
      stateMerge: this.stateMerge.getStats(),
      schedulerWakeups: this.schedulerWakeups,
      coalescedReads: this.coalescedReads,
    };
  }
}
