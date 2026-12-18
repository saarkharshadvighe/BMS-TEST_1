import { Injectable, ConflictException, BadRequestException, Logger } from '@nestjs/common';
import {
  initializeApp,
  getApps,
  applicationDefault,
} from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

@Injectable()
export class FirebaseService {
  private readonly logger = new Logger(FirebaseService.name);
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
    if (getApps().length === 0) {
      initializeApp({
        ...(emulator ? {} : { credential: applicationDefault() }),
        projectId: emulator ? 'demo-saark-bms' : 'saark-bms',
      });
    }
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

  async withIdentity<T>(
    email: string,
    password: string,
    displayName: string,
    persist: (uid: string) => Promise<T>,
  ): Promise<T> {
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
