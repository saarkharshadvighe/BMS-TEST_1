import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

export class InvitationBuilderScope1710000001000 implements MigrationInterface {
  name = 'InvitationBuilderScope1710000001000';

  async up(queryRunner: QueryRunner): Promise<void> {
    const table = await queryRunner.getTable('invitations');
    if (!table) throw new Error('invitations table is missing; migration aborted');
    if (!table.findColumnByName('organisation_id')) await queryRunner.addColumn('invitations', new TableColumn({ name: 'organisation_id', type: 'varchar', isNullable: true }));
    if (!table.findColumnByName('builder_id')) await queryRunner.addColumn('invitations', new TableColumn({ name: 'builder_id', type: 'varchar', isNullable: true }));
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    const table = await queryRunner.getTable('invitations');
    if (!table) return;
    const used = await queryRunner.query('SELECT COUNT(*) AS count FROM invitations WHERE builder_id IS NOT NULL OR organisation_id IS NOT NULL');
    if (Number(used[0]?.count ?? 0) > 0) throw new Error('Cannot reverse invitation scope migration while scoped invitations exist');
    if (table.findColumnByName('builder_id')) await queryRunner.dropColumn('invitations', 'builder_id');
    if (table.findColumnByName('organisation_id')) await queryRunner.dropColumn('invitations', 'organisation_id');
  }
}
