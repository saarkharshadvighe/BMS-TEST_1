import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Resident "Report an issue": where the problem is ("My flat" / "Common area")
 * and the water readings shown to the resident when the report was sent
 * (JSON text). Both optional, so existing complaints and clients are unchanged.
 */
export class ComplaintLocationSensorSnapshot1710000009000 implements MigrationInterface {
  name = 'ComplaintLocationSensorSnapshot1710000009000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const columns: Array<{ name: string }> = await queryRunner.query(`PRAGMA table_info("complaints")`);
    if (!columns.some((c) => c.name === 'location')) {
      await queryRunner.query(`ALTER TABLE "complaints" ADD COLUMN "location" varchar NULL`);
    }
    if (!columns.some((c) => c.name === 'sensor_snapshot')) {
      await queryRunner.query(`ALTER TABLE "complaints" ADD COLUMN "sensor_snapshot" text NULL`);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "complaints" DROP COLUMN "sensor_snapshot"`);
    await queryRunner.query(`ALTER TABLE "complaints" DROP COLUMN "location"`);
  }
}
