import { MigrationInterface, QueryRunner } from 'typeorm';

export class InvitationReplacementFlag1710000006000 implements MigrationInterface {
  name = 'InvitationReplacementFlag1710000006000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasColumn('invitations', 'is_replacement'))) {
      await queryRunner.query(`ALTER TABLE "invitations" ADD COLUMN "is_replacement" boolean NOT NULL DEFAULT 0`);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "invitations" DROP COLUMN "is_replacement"`);
  }
}
