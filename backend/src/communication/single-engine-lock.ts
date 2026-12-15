import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

export interface SingleEngineLockHandle {
  lockPath: string;
  pid: number;
  release: () => void;
}

function isPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err: any) {
    return err?.code === 'EPERM';
  }
}

/**
 * Enforces single-active-polling-engine ownership on a host using atomic O_CREAT|O_EXCL
 * lockfile creation and stale-PID recovery. Cross-host exclusivity requires deployment controls.
 */
export function acquireSingleEngineLock(
  lockPath = process.env.SINGLE_ENGINE_LOCK_PATH || path.join(os.tmpdir(), 'saark-bms-polling-engine.lock'),
): SingleEngineLockHandle {
  if (process.env.MULTI_REPLICA === 'true') {
    throw new Error('Unsupported multi-replica configuration: only one active polling engine is permitted');
  }
  if (process.env.IOT_WORKER_ENABLED === 'true') {
    throw new Error('Conflict: standalone iot-stack worker cannot run alongside backend polling engine');
  }

  const resolved = path.resolve(lockPath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });

  const tryCreate = () => {
    const fd = fs.openSync(resolved, 'wx');
    try {
      const payload = JSON.stringify({
        pid: process.pid,
        hostname: os.hostname(),
        startedAt: new Date().toISOString(),
        engine: 'nestjs-backend',
      });
      fs.writeFileSync(fd, payload, 'utf8');
    } finally {
      fs.closeSync(fd);
    }
  };

  try {
    tryCreate();
  } catch (err: any) {
    if (err?.code !== 'EEXIST') throw err;
    let existingPid = 0;
    try {
      const raw = fs.readFileSync(resolved, 'utf8');
      existingPid = Number(JSON.parse(raw)?.pid || 0);
    } catch {}
    if (existingPid && existingPid !== process.pid && isPidAlive(existingPid)) {
      throw new Error(
        `Single-engine conflict: active polling engine already running (PID ${existingPid}, lock ${resolved})`,
      );
    }
    // Recover stale lock from terminated process
    fs.rmSync(resolved, { force: true });
    tryCreate();
  }

  let released = false;
  return {
    lockPath: resolved,
    pid: process.pid,
    release: () => {
      if (released) return;
      released = true;
      try {
        const raw = fs.readFileSync(resolved, 'utf8');
        const ownerPid = Number(JSON.parse(raw)?.pid || 0);
        if (!ownerPid || ownerPid === process.pid) {
          fs.rmSync(resolved, { force: true });
        }
      } catch {
        // Already removed
      }
    },
  };
}
