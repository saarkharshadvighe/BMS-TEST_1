import { MigrationInterface, QueryRunner, TableColumn, TableIndex } from 'typeorm';

/**
 * Adds explicit invitation lifecycle state without guessing the meaning of
 * historical used_at values. Existing used invitations remain Legacy Unknown.
 */
export class InvitationState1710000002000 implements MigrationInterface {
  name = 'InvitationState1710000002000';

  async up(queryRunner: QueryRunner): Promise<void> {
    const table = await queryRunner.getTable('invitations');
    if (!table) throw new Error('invitations table is missing; migration aborted');
    const add = async (name: string, type: string, nullable = true, defaultValue?: string) => {
      const current = await queryRunner.getTable('invitations');
      if (!current?.findColumnByName(name)) {
        await queryRunner.addColumn('invitations', new TableColumn({ name, type, isNullable: nullable, default: defaultValue }));
      }
    };
    const hasStatus = !!table.findColumnByName('status');
    await add('status', 'varchar', false, "'Legacy Unknown'");
    await add('accepted_at', 'datetime');
    await add('revoked_at', 'datetime');
    await add('expired_at', 'datetime');
    await add('state_changed_at', 'datetime');
    await add('revoked_by_user_id', 'varchar');

    // Conservative backfill: used_at is intentionally not interpreted.
    if (!hasStatus) {
      await queryRunner.query(`UPDATE invitations SET status = 'Legacy Unknown', state_changed_at = used_at WHERE used_at IS NOT NULL`);
      await queryRunner.query(`UPDATE invitations SET status = 'Pending', state_changed_at = CURRENT_TIMESTAMP WHERE used_at IS NULL AND expires_at > CURRENT_TIMESTAMP`);
      await queryRunner.query(`UPDATE invitations SET status = 'Expired', expired_at = expires_at, state_changed_at = expires_at WHERE used_at IS NULL AND expires_at <= CURRENT_TIMESTAMP`);
    }
    const refreshed = await queryRunner.getTable('invitations');
    const statusColumn = refreshed?.findColumnByName('status');
    if (statusColumn && statusColumn.default !== "'Pending'") {
      await queryRunner.changeColumn('invitations', 'status', new TableColumn({ name: 'status', type: statusColumn.type, isNullable: false, default: "'Pending'" }));
    }
    if (refreshed && !refreshed.indices.some((index) => index.name === 'IDX_invitations_status')) {
      await queryRunner.createIndex('invitations', new TableIndex({ name: 'IDX_invitations_status', columnNames: ['status'] }));
    }
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    const table = await queryRunner.getTable('invitations');
    if (!table) return;
    if (table.findColumnByName('status')) await queryRunner.dropColumn('invitations', 'status');
    for (const name of ['accepted_at', 'revoked_at', 'expired_at', 'state_changed_at', 'revoked_by_user_id']) {
      const current = await queryRunner.getTable('invitations');
      if (current?.findColumnByName(name)) await queryRunner.dropColumn('invitations', name);
    }
  }
}
