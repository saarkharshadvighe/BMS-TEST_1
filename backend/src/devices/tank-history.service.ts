import {
  BadRequestException,
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, LessThan, Repository } from 'typeorm';
import { v4 as uuidv4 } from 'uuid';
import { TankHistory } from './entities/tank-history.entity';
import { SensorAnomalyEvent } from './entities/sensor-anomaly-event.entity';
import { SensorLearningProfile } from './entities/sensor-learning-profile.entity';
import { Device } from './entities/device.entity';
import { CommunicationService } from '../communication/communication.service';
import { ValidationDecision } from '../communication/sensor-validator';
import {
  formatIstDateTime12h,
  getIstDayStartUtc,
  getIstMinuteBucket,
  toIstShiftedDate,
} from '../common/utils/ist-time';

interface PendingHistoryRow {
  id: string;
  tankId: string;
  deviceId: string;
  sensorSlot: number;
  observedAtUtc: Date;
  minuteBucket: string;
  waterLevelPct: number;
  waterLevelCm: number | null;
  estimatedLiters: number | null;
  value1: number;
  quality: string;
  observationSeq: number;
  profileVersion: string;
}

interface PendingAnomalyRow {
  tankId: string;
  deviceId: string;
  sensorSlot: number;
  detectedAtUtc: Date;
  anomalyType: string;
  severity: string;
  rawValue1: number | null;
  rawPct: number | null;
  acceptedPct: number | null;
  reason: string | null;
  observationSeq: number;
}

@Injectable()
export class TankHistoryService implements OnModuleInit, OnModuleDestroy {
  private readonly historyByBucket = new Map<string, PendingHistoryRow>();
  private anomalyQueue: PendingAnomalyRow[] = [];
  private flushTimer: NodeJS.Timeout | null = null;
  private retentionTimer: NodeJS.Timeout | null = null;
  private midnightTimer: NodeJS.Timeout | null = null;
  private unsubValidation: (() => void) | null = null;
  private flushing = false;
  private cleaningRetention = false;

  constructor(
    @InjectRepository(TankHistory)
    private readonly historyRepo: Repository<TankHistory>,
    @InjectRepository(SensorAnomalyEvent)
    private readonly anomalyRepo: Repository<SensorAnomalyEvent>,
    @InjectRepository(SensorLearningProfile)
    private readonly profileRepo: Repository<SensorLearningProfile>,
    @InjectRepository(Device)
    private readonly deviceRepo: Repository<Device>,
    private readonly commService: CommunicationService,
  ) {}

  async onModuleInit() {
    await this.restoreLearningProfiles().catch(() => {});
    this.unsubValidation = this.commService.stateStore.onSensorValidation((ev) => {
      this.enqueueValidationEvent(ev.deviceId, ev.tankId, ev.sensorSlot, ev.decision);
      this.persistLearningSnapshot(ev.deviceId, ev.sensorSlot).catch(() => {});
    });

    this.flushTimer = setInterval(() => {
      this.flushBatches().catch(() => {});
    }, 500);
    if (typeof this.flushTimer.unref === 'function') this.flushTimer.unref();

    // Automatic history deletion is disabled by default to preserve all historical data.
    // Opt-in only when ENABLE_HISTORY_RETENTION === 'true'.
    if (process.env.ENABLE_HISTORY_RETENTION === 'true') {
      this.cleanupTwoDayRetention().catch(() => {});
      this.retentionTimer = setInterval(() => {
        this.cleanupTwoDayRetention().catch(() => {});
      }, 15 * 60 * 1000);
      if (typeof this.retentionTimer.unref === 'function') this.retentionTimer.unref();

      this.scheduleNextIstMidnightCleanup();
    }
  }

  async onModuleDestroy() {
    if (this.unsubValidation) {
      this.unsubValidation();
      this.unsubValidation = null;
    }
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
      this.flushTimer = null;
    }
    if (this.retentionTimer) {
      clearInterval(this.retentionTimer);
      this.retentionTimer = null;
    }
    if (this.midnightTimer) {
      clearTimeout(this.midnightTimer);
      this.midnightTimer = null;
    }
    await this.flushBatches();
  }

  private scheduleNextIstMidnightCleanup() {
    if (this.midnightTimer) clearTimeout(this.midnightTimer);
    const now = new Date();
    const tomorrowIstMidnightUtc = getIstDayStartUtc(now, -1);
    const delayMs = Math.max(1000, tomorrowIstMidnightUtc.getTime() - now.getTime() + 1000);
    this.midnightTimer = setTimeout(() => {
      this.cleanupTwoDayRetention().catch(() => {});
      this.scheduleNextIstMidnightCleanup();
    }, delayMs);
    if (typeof this.midnightTimer.unref === 'function') this.midnightTimer.unref();
  }

  async restoreLearningProfiles(): Promise<void> {
    const rows = await this.profileRepo.find();
    for (const r of rows) {
      let parsed: any = null;
      if (r.profileJson) {
        try {
          parsed = JSON.parse(r.profileJson);
        } catch {}
      }
      this.commService.stateStore.sensorValidator.restoreLearningProfile(
        {
          gatewayId: r.gatewayId,
          deviceId: r.deviceId,
          sensorSlot: r.sensorSlot,
          tankId: r.tankId,
        },
        {
          learningState: r.learningState as any,
          relearningRequired: r.relearningRequired,
          learnedProfile: parsed,
          offlineSinceMs: r.offlineSinceUtc ? r.offlineSinceUtc.getTime() : null,
          learningStartedAtMs: r.learningStartedAtUtc ? r.learningStartedAtUtc.getTime() : null,
          learningCompletedAtMs: r.learningCompletedAtUtc ? r.learningCompletedAtUtc.getTime() : null,
          profileVersion: r.profileVersion,
        },
      );
    }
  }

  async persistLearningSnapshot(deviceId: string, sensorSlot: number): Promise<void> {
    const all = this.commService.stateStore.sensorValidator.getAllLearningSnapshots();
    const snap = all.find(
      (s) => s.identity.deviceId === deviceId && s.identity.sensorSlot === sensorSlot,
    );
    if (!snap) return;

    await this.profileRepo.query(
      `INSERT INTO "sensor_learning_profiles" (
        "id", "gateway_id", "device_id", "sensor_slot", "tank_id",
        "learning_state", "relearning_required", "learning_started_at_utc",
        "learning_completed_at_utc", "offline_since_utc", "profile_version",
        "profile_json", "updated_at_utc"
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
      ON CONFLICT("gateway_id", "device_id", "sensor_slot", "tank_id") DO UPDATE SET
        "learning_state" = excluded."learning_state",
        "relearning_required" = excluded."relearning_required",
        "learning_started_at_utc" = excluded."learning_started_at_utc",
        "learning_completed_at_utc" = excluded."learning_completed_at_utc",
        "offline_since_utc" = excluded."offline_since_utc",
        "profile_version" = excluded."profile_version",
        "profile_json" = excluded."profile_json",
        "updated_at_utc" = datetime('now')`,
      [
        uuidv4(),
        snap.identity.gatewayId,
        snap.identity.deviceId,
        snap.identity.sensorSlot,
        snap.identity.tankId,
        snap.learningState,
        snap.relearningRequired ? 1 : 0,
        snap.learningStartedAtMs ? new Date(snap.learningStartedAtMs).toISOString() : null,
        snap.learningCompletedAtMs ? new Date(snap.learningCompletedAtMs).toISOString() : null,
        snap.offlineSinceMs ? new Date(snap.offlineSinceMs).toISOString() : null,
        snap.learnedProfile?.profileVersion ?? 1,
        snap.learnedProfile ? JSON.stringify(snap.learnedProfile) : null,
      ],
    );
  }

  enqueueValidationEvent(
    deviceId: string,
    tankId: string,
    sensorSlot: number,
    decision: ValidationDecision,
  ) {
    if (decision.accepted && decision.lastKnownGood) {
      const lkg = decision.lastKnownGood;
      const minuteBucket = getIstMinuteBucket(lkg.acceptedAtMs);
      const key = `${tankId}::${minuteBucket}`;
      // Store at most one qualified fresh observation per tank per IST calendar minute (latest wins)
      this.historyByBucket.set(key, {
        id: uuidv4(),
        tankId,
        deviceId,
        sensorSlot,
        observedAtUtc: new Date(lkg.acceptedAtMs),
        minuteBucket,
        waterLevelPct: lkg.waterLevelPct,
        waterLevelCm: lkg.waterLevelCm,
        estimatedLiters: null,
        value1: lkg.value1,
        quality: decision.quality,
        observationSeq: lkg.observationSeq,
        profileVersion: `saark-wlm-std@v${decision.profileVersion}`,
      });
    } else if (!decision.accepted && decision.anomalyType) {
      const cand = decision.latestCandidate;
      this.anomalyQueue.push({
        tankId,
        deviceId,
        sensorSlot,
        detectedAtUtc: new Date(cand.timestampMs),
        anomalyType: decision.anomalyType,
        severity: decision.quality === 'SENSOR_FAULT' ? 'CRITICAL' : 'SUSPECTED',
        rawValue1: cand.value1,
        rawPct: cand.waterLevelPct,
        acceptedPct: decision.lastKnownGood?.waterLevelPct ?? null,
        reason: decision.reasons.join('; ') || null,
        observationSeq: cand.observationSeq,
      });
    }

    if (this.historyByBucket.size + this.anomalyQueue.length >= 50) {
      this.flushBatches().catch(() => {});
    }
  }

  async flushBatches(): Promise<void> {
    if (this.flushing) return;
    if (this.historyByBucket.size === 0 && this.anomalyQueue.length === 0) return;
    this.flushing = true;
    try {
      if (this.historyByBucket.size > 0) {
        const batch = Array.from(this.historyByBucket.values()).slice(0, 200);
        for (const row of batch) {
          this.historyByBucket.delete(`${row.tankId}::${row.minuteBucket}`);
        }
        for (const row of batch) {
          await this.historyRepo.query(
            `INSERT INTO "tank_history" (
              "id", "tank_id", "device_id", "sensor_slot", "observed_at_utc", "minute_bucket",
              "water_level_pct", "water_level_cm", "estimated_liters", "value1", "quality",
              "observation_seq", "profile_version"
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT("tank_id", "minute_bucket") DO UPDATE SET
              "observed_at_utc" = excluded."observed_at_utc",
              "water_level_pct" = excluded."water_level_pct",
              "water_level_cm" = excluded."water_level_cm",
              "estimated_liters" = excluded."estimated_liters",
              "value1" = excluded."value1",
              "quality" = excluded."quality",
              "observation_seq" = excluded."observation_seq",
              "profile_version" = excluded."profile_version"
            WHERE excluded."observation_seq" >= "tank_history"."observation_seq"`,
            [
              row.id,
              row.tankId,
              row.deviceId,
              row.sensorSlot,
              row.observedAtUtc.toISOString(),
              row.minuteBucket,
              row.waterLevelPct,
              row.waterLevelCm,
              row.estimatedLiters,
              row.value1,
              row.quality,
              row.observationSeq,
              row.profileVersion,
            ],
          );
        }
      }
      if (this.anomalyQueue.length > 0) {
        const batch = this.anomalyQueue.splice(0, 200);
        await this.anomalyRepo.insert(batch);
      }
    } finally {
      this.flushing = false;
    }
  }

  /**
   * Two-calendar-day IST retention: keeps Today and Yesterday in Asia/Kolkata.
   * Deletes only TankHistory rows older than Yesterday 00:00:00 IST.
   * Never deletes learning profiles, LKG, tank metadata, or anomaly events.
   */
  async cleanupTwoDayRetention(nowUtc = new Date()): Promise<{ deleted: number; cutoffUtc: string }> {
    if (this.cleaningRetention) {
      return { deleted: 0, cutoffUtc: getIstDayStartUtc(nowUtc, 1).toISOString() };
    }
    this.cleaningRetention = true;
    try {
      const cutoffIso = getIstDayStartUtc(nowUtc, 1).toISOString();
      await this.historyRepo.query(
        `DELETE FROM "tank_history" WHERE "observed_at_utc" < ?`,
        [cutoffIso],
      );
      const countRes = await this.historyRepo.query(
        `SELECT changes() AS cnt`,
      );
      const deleted = Number(countRes?.[0]?.cnt ?? 0);
      return { deleted, cutoffUtc: cutoffIso };
    } finally {
      this.cleaningRetention = false;
    }
  }

  async getTankHistory(
    deviceId: string,
    sensorSlot: number,
    opts: { range?: string; from?: string; to?: string; maxPoints?: number },
  ) {
    await this.flushBatches();
    const now = new Date();
    const yesterdayStartUtc = getIstDayStartUtc(now, 1);
    const todayStartUtc = getIstDayStartUtc(now, 0);
    let start: Date;
    let end = now;

    switch (opts.range) {
      case '1h':
        start = new Date(now.getTime() - 3600 * 1000);
        break;
      case '6h':
        start = new Date(now.getTime() - 6 * 3600 * 1000);
        break;
      case '12h':
        start = new Date(now.getTime() - 12 * 3600 * 1000);
        break;
      case '24h':
        start = new Date(now.getTime() - 24 * 3600 * 1000);
        break;
      case 'today':
        start = todayStartUtc;
        break;
      case 'yesterday':
        start = yesterdayStartUtc;
        end = new Date(todayStartUtc.getTime() - 1);
        break;
      case 'available':
        start = new Date(0);
        break;
      case 'custom': {
        start = opts.from ? new Date(opts.from) : new Date(0);
        end = opts.to ? new Date(opts.to) : now;
        if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) {
          throw new BadRequestException('Invalid custom date range');
        }
        break;
      }
      default:
        start = new Date(now.getTime() - 24 * 3600 * 1000);
    }

    const rows = await this.historyRepo
      .createQueryBuilder('h')
      .where('h.device_id = :deviceId', { deviceId })
      .andWhere('h.sensor_slot = :sensorSlot', { sensorSlot })
      .andWhere('julianday(h.observed_at_utc) >= julianday(:startIso)', {
        startIso: start.toISOString(),
      })
      .andWhere('julianday(h.observed_at_utc) <= julianday(:endIso)', {
        endIso: end.toISOString(),
      })
      .orderBy('julianday(h.observed_at_utc)', 'ASC')
      .take(3000)
      .getMany();

    const maxPoints = Math.min(500, Math.max(20, Number(opts.maxPoints || 240)));
    const dev = await this.deviceRepo.findOne({ where: { id: deviceId } });
    const slotCfg = Array.isArray((dev as any)?.sensorSlots)
      ? (dev as any).sensorSlots.find((s: any) => Number(s.slotNumber) === sensorSlot)
      : null;
    const cap = Number(slotCfg?.capacityLiters) > 0 ? Number(slotCfg.capacityLiters) : null;

    let minPct: number | null = null;
    let maxPct: number | null = null;
    let sumPct = 0;
    for (const r of rows) {
      if (minPct === null || r.waterLevelPct < minPct) minPct = r.waterLevelPct;
      if (maxPct === null || r.waterLevelPct > maxPct) maxPct = r.waterLevelPct;
      sumPct += r.waterLevelPct;
    }

    let sampled = rows;
    if (rows.length > maxPoints) {
      const step = rows.length / maxPoints;
      sampled = [];
      for (let i = 0; i < maxPoints; i++) {
        sampled.push(rows[Math.min(rows.length - 1, Math.floor(i * step))]);
      }
      sampled[sampled.length - 1] = rows[rows.length - 1];
    }

    const points = sampled.map((r) => ({
      timestamp: r.observedAtUtc.toISOString(),
      timestampIst: formatIstDateTime12h(r.observedAtUtc),
      minuteBucket: r.minuteBucket,
      waterLevelPct: r.waterLevelPct,
      waterLevelCm: r.waterLevelCm,
      estimatedLiters: cap !== null ? Math.round((cap * r.waterLevelPct) / 100) : r.estimatedLiters,
      value1: r.value1,
      quality: r.quality,
    }));

    return {
      deviceId,
      sensorSlot,
      tankId: slotCfg?.tankId || `${deviceId}::slot${sensorSlot}`,
      tankName: slotCfg?.tankName || `Tank ${sensorSlot}`,
      range: opts.range || '24h',
      retainedFromIst: formatIstDateTime12h(yesterdayStartUtc),
      from: start.toISOString(),
      to: end.toISOString(),
      sampleCount: rows.length,
      minPct,
      maxPct,
      avgPct: rows.length > 0 ? Number((sumPct / rows.length).toFixed(2)) : null,
      points,
    };
  }

  async getSensorAnomalies(deviceId: string, sensorSlot: number, limit = 50) {
    await this.flushBatches();
    const rows = await this.anomalyRepo.find({
      where: { deviceId, sensorSlot },
      order: { detectedAtUtc: 'DESC' },
      take: Math.min(200, Math.max(1, limit)),
    });
    return rows.map((r) => ({
      ...r,
      detectedAtIst: formatIstDateTime12h(r.detectedAtUtc),
    }));
  }
}
