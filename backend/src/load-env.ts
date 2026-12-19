import { existsSync } from 'fs';
import * as path from 'path';

/**
 * Loads backend/.env for every start command (`npm run start`, `start:dev`, `start:prod`,
 * `start:local`), so the database and secrets do not silently fall back to defaults.
 * Variables already set in the environment (for example on a hosting provider) win, and
 * test runs never read .env. Imported first by main.ts, before any module reads
 * process.env at load time (such as JWT_SECRET).
 */
const isTestRun =
  process.env.NODE_ENV === 'test' ||
  process.env.MQTT_TEST_ISOLATED === 'true' ||
  Boolean(process.env.JEST_WORKER_ID);

if (!isTestRun && process.env.SKIP_DOTENV !== 'true') {
  // dist/load-env.js and src/load-env.ts both sit one level below backend/.
  const envPath = path.join(__dirname, '..', '.env');
  const loadEnvFile = (process as any).loadEnvFile as ((file: string) => void) | undefined;
  if (existsSync(envPath) && typeof loadEnvFile === 'function') {
    loadEnvFile(envPath);
  }
}
