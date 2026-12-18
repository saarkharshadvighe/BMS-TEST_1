import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddUserFirebaseUid1710000005000 implements MigrationInterface {
  public async up(q: QueryRunner): Promise<void> {
    const cols: Array<{ name: string }> = await q.query(`PRAGMA table_info('users')`);
    if (!cols.some((c) => c.name === 'firebase_uid')) {
      await q.query(`ALTER TABLE "users" ADD COLUMN "firebase_uid" varchar(128)`);
    }
    await q.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_users_firebase_uid" ON "users" ("firebase_uid")`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX IF EXISTS "UQ_users_firebase_uid"`);
  }
}
