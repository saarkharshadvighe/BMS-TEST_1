import { MigrationInterface, QueryRunner } from 'typeorm';

export class BusinessOnboardingAndEmailStatus1710000005000
  implements MigrationInterface
{
  name = 'BusinessOnboardingAndEmailStatus1710000005000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasColumn('organisations', 'email'))) {
      await queryRunner.query(`ALTER TABLE "organisations" ADD COLUMN "email" varchar`);
    }
    if (!(await queryRunner.hasColumn('organisations', 'city'))) {
      await queryRunner.query(`ALTER TABLE "organisations" ADD COLUMN "city" varchar`);
    }
    if (!(await queryRunner.hasColumn('organisations', 'state'))) {
      await queryRunner.query(`ALTER TABLE "organisations" ADD COLUMN "state" varchar`);
    }
    if (!(await queryRunner.hasColumn('organisations', 'gstin'))) {
      await queryRunner.query(`ALTER TABLE "organisations" ADD COLUMN "gstin" varchar`);
    }

    if (!(await queryRunner.hasColumn('builders', 'email'))) {
      await queryRunner.query(`ALTER TABLE "builders" ADD COLUMN "email" varchar`);
    }
    if (!(await queryRunner.hasColumn('builders', 'address'))) {
      await queryRunner.query(`ALTER TABLE "builders" ADD COLUMN "address" varchar`);
    }
    if (!(await queryRunner.hasColumn('builders', 'gstin'))) {
      await queryRunner.query(`ALTER TABLE "builders" ADD COLUMN "gstin" varchar`);
    }
    if (!(await queryRunner.hasColumn('builders', 'rera'))) {
      await queryRunner.query(`ALTER TABLE "builders" ADD COLUMN "rera" varchar`);
    }

    if (!(await queryRunner.hasColumn('invitations', 'designation'))) {
      await queryRunner.query(`ALTER TABLE "invitations" ADD COLUMN "designation" varchar`);
    }
    if (!(await queryRunner.hasColumn('invitations', 'email_send_status'))) {
      await queryRunner.query(`ALTER TABLE "invitations" ADD COLUMN "email_send_status" varchar`);
    }
    if (!(await queryRunner.hasColumn('invitations', 'last_sent_at'))) {
      await queryRunner.query(`ALTER TABLE "invitations" ADD COLUMN "last_sent_at" datetime`);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "invitations" DROP COLUMN "last_sent_at"`);
    await queryRunner.query(`ALTER TABLE "invitations" DROP COLUMN "email_send_status"`);
    await queryRunner.query(`ALTER TABLE "invitations" DROP COLUMN "designation"`);
    await queryRunner.query(`ALTER TABLE "builders" DROP COLUMN "rera"`);
    await queryRunner.query(`ALTER TABLE "builders" DROP COLUMN "gstin"`);
    await queryRunner.query(`ALTER TABLE "builders" DROP COLUMN "address"`);
    await queryRunner.query(`ALTER TABLE "builders" DROP COLUMN "email"`);
    await queryRunner.query(`ALTER TABLE "organisations" DROP COLUMN "gstin"`);
    await queryRunner.query(`ALTER TABLE "organisations" DROP COLUMN "state"`);
    await queryRunner.query(`ALTER TABLE "organisations" DROP COLUMN "city"`);
    await queryRunner.query(`ALTER TABLE "organisations" DROP COLUMN "email"`);
  }
}
