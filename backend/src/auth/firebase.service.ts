import { Injectable, ConflictException, BadRequestException, Logger } from '@nestjs/common';
import {
  initializeApp,
  getApps,
  applicationDefault,
} from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { existsSync, readFileSync } from 'fs';
import { homedir } from 'os';
import { join } from 'path';

@Injectable()
export class FirebaseService {
  private readonly logger = new Logger(FirebaseService.name);
  private readonly configured: boolean;

  /** True when Admin SDK credentials (or the test emulator) are available. */
  isConfigured(): boolean {
    return this.configured;
  }

  /**
   * Service-account file, or Application Default Credentials from `gcloud auth
   * application-default login`, or FIREBASE_USE_ADC=true on Google Cloud runtimes.
   */
  private static credentialsAvailable(credentialsPath: string | undefined): boolean {
    if (credentialsPath) return existsSync(credentialsPath);
    if (process.env.FIREBASE_USE_ADC === 'true') return true;
    const adcFile = process.env.APPDATA
      ? join(process.env.APPDATA, 'gcloud', 'application_default_credentials.json')
      : join(homedir(), '.config', 'gcloud', 'application_default_credentials.json');
    return existsSync(adcFile);
  }

  constructor() {
    const emulator = process.env.FIREBASE_AUTH_EMULATOR_HOST;
    if (
      emulator &&
      (emulator !== '127.0.0.1:9099' ||
        process.env.NODE_ENV !== 'test' ||
        process.env.SQLITE_DB_PATH !== ':memory:')
    ) {
      throw new Error('Auth emulator requires test mode and in-memory SQLite');
    }
    const credentialsPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
    this.configured = Boolean(emulator) || FirebaseService.credentialsAvailable(credentialsPath);
    if (!this.configured) {
      this.logger.warn(
        (credentialsPath
          ? 'GOOGLE_APPLICATION_CREDENTIALS points to a missing file.'
          : 'No Firebase credentials found (GOOGLE_APPLICATION_CREDENTIALS is not set).') +
          ' Google sign-in is unavailable; new accounts are created with backend passwords only.',
      );
    }
    if (getApps().length === 0) {
      initializeApp({
        ...(emulator ? {} : { credential: applicationDefault() }),
        projectId: emulator ? 'demo-saark-bms' : FirebaseService.resolveProjectId(credentialsPath),
      });
    }
  }

  /**
   * Firebase project whose ID tokens are accepted: FIREBASE_PROJECT_ID, else the
   * `project_id` in the service-account file, else the original `saark-bms`.
   */
  private static resolveProjectId(credentialsPath: string | undefined): string {
    const fromEnv = process.env.FIREBASE_PROJECT_ID?.trim();
    if (fromEnv) return fromEnv;
    if (credentialsPath && existsSync(credentialsPath)) {
      try {
        const projectId = JSON.parse(readFileSync(credentialsPath, 'utf8'))?.project_id;
        if (typeof projectId === 'string' && projectId.trim()) return projectId.trim();
      } catch {
        // Unreadable file: fall through; verifyIdToken will report the credential problem.
      }
    }
    return 'saark-bms';
  }

  async verifyToken(idToken: string) {
    try {
      return await getAuth().verifyIdToken(idToken, true);
    } catch (err: any) {
      this.logger.warn(
        `verifyIdToken failed (${err?.code || 'unknown'}): ${err?.message || err}`,
      );
      throw err;
    }
  }

  async createUser(
    email: string,
    password: string,
    displayName?: string,
  ): Promise<string> {
    const record = await getAuth().createUser({
      email,
      password,
      displayName,
    });
    return record.uid;
  }

  async deleteUser(uid: string): Promise<void> {
    await getAuth().deleteUser(uid);
  }

  /** Keeps a Firebase identity's password in step with the backend password (no-op without Firebase). */
  async updatePassword(uid: string, password: string): Promise<boolean> {
    if (!this.configured) return false;
    await getAuth().updateUser(uid, { password });
    return true;
  }

  async withIdentity<T>(
    email: string,
    password: string,
    displayName: string,
    persist: (uid: string | null) => Promise<T>,
  ): Promise<T> {
    if (!this.configured) {
      // No Firebase credentials: the account uses its backend (bcrypt) password only and
      // signs in through /auth/login. It can be linked to Firebase later.
      this.logger.warn('Firebase not configured; creating a backend-password-only account.');
      return persist(null);
    }
    let uid: string;
    try {
      uid = await this.createUser(email, password, displayName);
    } catch (err: any) {
      if (err?.code === 'auth/email-already-exists') {
        throw new ConflictException('An account with this email already exists');
      }
      throw new BadRequestException(
        err?.message || 'Failed to provision Firebase identity',
      );
    }
    try {
      return await persist(uid);
    } catch (error) {
      await this.deleteUser(uid).catch(() => undefined);
      throw error;
    }
  }
}
