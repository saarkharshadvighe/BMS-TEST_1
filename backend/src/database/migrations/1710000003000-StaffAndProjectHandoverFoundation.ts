import {
  MigrationInterface,
  QueryRunner,
  Table,
  TableForeignKey,
  TableIndex,
} from 'typeorm';

/**
 * Proposed foundation for Staff/Technician assignments and Project Handover.
 *
 * This migration was tested on an isolated copy before approval. It only adds
 * scoped records and does not transfer ownership during migration.
 */
export class StaffAndProjectHandoverFoundation1710000003000 implements MigrationInterface {
  name = 'StaffAndProjectHandoverFoundation1710000003000';

  async up(queryRunner: QueryRunner): Promise<void> {
    const hasTable = async (name: string) => !!(await queryRunner.getTable(name));

    if (await hasTable('roles')) {
      await queryRunner.query(
        `INSERT INTO roles (id, name, description) SELECT lower(hex(randomblob(16))), 'staff', 'Society-scoped maintenance staff' WHERE NOT EXISTS (SELECT 1 FROM roles WHERE name = 'staff')`,
      );
      await queryRunner.query(
        `INSERT INTO roles (id, name, description) SELECT lower(hex(randomblob(16))), 'technician', 'Society-scoped technical maintenance staff' WHERE NOT EXISTS (SELECT 1 FROM roles WHERE name = 'technician')`,
      );
    }

    if (!(await hasTable('staff_assignments'))) {
      await queryRunner.createTable(new Table({
        name: 'staff_assignments',
        columns: [
          { name: 'id', type: 'varchar', isPrimary: true },
          { name: 'user_id', type: 'varchar', isNullable: false },
          { name: 'society_id', type: 'varchar', isNullable: false },
          { name: 'role', type: 'varchar', isNullable: false },
          { name: 'responsibilities', type: 'text', isNullable: true },
          { name: 'is_enabled', type: 'boolean', default: true },
          { name: 'created_at', type: 'datetime', default: 'CURRENT_TIMESTAMP' },
          { name: 'updated_at', type: 'datetime', default: 'CURRENT_TIMESTAMP' },
          { name: 'created_by', type: 'varchar', isNullable: true },
          { name: 'updated_by', type: 'varchar', isNullable: true },
          { name: 'deleted_at', type: 'datetime', isNullable: true },
        ],
      }), true);
      await queryRunner.createForeignKey('staff_assignments', new TableForeignKey({
        columnNames: ['user_id'], referencedTableName: 'users', referencedColumnNames: ['id'],
      }));
      await queryRunner.createForeignKey('staff_assignments', new TableForeignKey({
        columnNames: ['society_id'], referencedTableName: 'societies', referencedColumnNames: ['id'],
      }));
      await queryRunner.createIndex('staff_assignments', new TableIndex({ name: 'IDX_staff_assignments_society', columnNames: ['society_id'] }));
      await queryRunner.createIndex('staff_assignments', new TableIndex({ name: 'IDX_staff_assignments_user', columnNames: ['user_id'] }));
    }

    if (!(await hasTable('project_handover_requests'))) {
      await queryRunner.createTable(new Table({
        name: 'project_handover_requests',
        columns: [
          { name: 'id', type: 'varchar', isPrimary: true },
          { name: 'project_id', type: 'varchar', isNullable: false },
          { name: 'source_organisation_id', type: 'varchar', isNullable: true },
          { name: 'source_builder_id', type: 'varchar', isNullable: true },
          { name: 'target_organisation_id', type: 'varchar', isNullable: true },
          { name: 'target_builder_id', type: 'varchar', isNullable: true },
          { name: 'requested_by_user_id', type: 'varchar', isNullable: false },
          { name: 'accepted_by_user_id', type: 'varchar', isNullable: true },
          { name: 'status', type: 'varchar', default: "'Pending'" },
          { name: 'reason', type: 'text', isNullable: true },
          { name: 'idempotency_key', type: 'varchar', isNullable: false, isUnique: true },
          { name: 'requested_at', type: 'datetime', default: 'CURRENT_TIMESTAMP' },
          { name: 'accepted_at', type: 'datetime', isNullable: true },
          { name: 'rejected_at', type: 'datetime', isNullable: true },
          { name: 'completed_at', type: 'datetime', isNullable: true },
          { name: 'created_at', type: 'datetime', default: 'CURRENT_TIMESTAMP' },
          { name: 'updated_at', type: 'datetime', default: 'CURRENT_TIMESTAMP' },
          { name: 'created_by', type: 'varchar', isNullable: true },
          { name: 'updated_by', type: 'varchar', isNullable: true },
        ],
      }), true);
      for (const fk of [
        ['project_id', 'projects'],
        ['requested_by_user_id', 'users'],
        ['accepted_by_user_id', 'users'],
        ['source_organisation_id', 'organisations'],
        ['target_organisation_id', 'organisations'],
        ['source_builder_id', 'builders'],
        ['target_builder_id', 'builders'],
      ]) {
        await queryRunner.createForeignKey('project_handover_requests', new TableForeignKey({
          columnNames: [fk[0]], referencedTableName: fk[1], referencedColumnNames: ['id'], onDelete: 'SET NULL',
        }));
      }
      await queryRunner.createIndex('project_handover_requests', new TableIndex({ name: 'IDX_handover_requests_project_status', columnNames: ['project_id', 'status'] }));
    }

    if (!(await hasTable('project_handover_history'))) {
      await queryRunner.createTable(new Table({
        name: 'project_handover_history',
        columns: [
          { name: 'id', type: 'varchar', isPrimary: true },
          { name: 'handover_request_id', type: 'varchar', isNullable: false },
          { name: 'entity_type', type: 'varchar', isNullable: false },
          { name: 'entity_id', type: 'varchar', isNullable: false },
          { name: 'before_owner_type', type: 'varchar', isNullable: true },
          { name: 'before_owner_id', type: 'varchar', isNullable: true },
          { name: 'after_owner_type', type: 'varchar', isNullable: true },
          { name: 'after_owner_id', type: 'varchar', isNullable: true },
          { name: 'changed_by_user_id', type: 'varchar', isNullable: false },
          { name: 'changed_at', type: 'datetime', default: 'CURRENT_TIMESTAMP' },
          { name: 'audit_snapshot', type: 'text', isNullable: true },
        ],
      }), true);
      await queryRunner.createForeignKey('project_handover_history', new TableForeignKey({
        columnNames: ['handover_request_id'], referencedTableName: 'project_handover_requests', referencedColumnNames: ['id'],
      }));
      await queryRunner.createForeignKey('project_handover_history', new TableForeignKey({
        columnNames: ['changed_by_user_id'], referencedTableName: 'users', referencedColumnNames: ['id'],
      }));
      await queryRunner.createIndex('project_handover_history', new TableIndex({ name: 'IDX_handover_history_entity', columnNames: ['entity_type', 'entity_id'] }));
    }
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    for (const table of ['project_handover_history', 'project_handover_requests', 'staff_assignments']) {
      if (await queryRunner.getTable(table)) await queryRunner.dropTable(table, true);
    }
    // Role rows are intentionally retained on rollback because they may be
    // referenced by assignments created after this migration is applied.
  }
}
