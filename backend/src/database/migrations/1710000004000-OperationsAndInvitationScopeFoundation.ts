import { MigrationInterface, QueryRunner, Table, TableColumn, TableForeignKey, TableIndex } from 'typeorm';

/**
 * Remaining schema proposal. This migration is intentionally not registered
 * with scripts/migrate.ts until explicitly approved.
 */
export class OperationsAndInvitationScopeFoundation1710000004000 implements MigrationInterface {
  name = 'OperationsAndInvitationScopeFoundation1710000004000';

  private async hasTable(q: QueryRunner, name: string) { return !!(await q.getTable(name)); }

  private async fk(q: QueryRunner, table: string, column: string, target: string, onDelete: 'SET NULL' | 'CASCADE' = 'SET NULL') {
    const current = await q.getTable(table);
    if (!current?.foreignKeys.some((key) => key.columnNames.length === 1 && key.columnNames[0] === column)) {
      await q.createForeignKey(table, new TableForeignKey({ columnNames: [column], referencedTableName: target, referencedColumnNames: ['id'], onDelete }));
    }
  }

  async up(q: QueryRunner): Promise<void> {
    const invitation = await q.getTable('invitations');
    if (!invitation?.findColumnByName('society_id')) {
      await q.addColumn('invitations', new TableColumn({ name: 'society_id', type: 'varchar', isNullable: true }));
      await this.fk(q, 'invitations', 'society_id', 'societies');
      await q.createIndex('invitations', new TableIndex({ name: 'IDX_invitations_society', columnNames: ['society_id'] }));
    }

    if (!(await this.hasTable(q, 'maintenance_tasks'))) {
      await q.createTable(new Table({ name: 'maintenance_tasks', columns: [
        { name: 'id', type: 'varchar', isPrimary: true }, { name: 'society_id', type: 'varchar' }, { name: 'tower_id', type: 'varchar', isNullable: true }, { name: 'flat_id', type: 'varchar', isNullable: true }, { name: 'device_id', type: 'varchar', isNullable: true },
        { name: 'title', type: 'varchar' }, { name: 'description', type: 'text', isNullable: true }, { name: 'priority', type: 'varchar', default: "'Normal'" }, { name: 'status', type: 'varchar', default: "'Open'" }, { name: 'progress_percent', type: 'integer', default: 0 }, { name: 'due_at', type: 'datetime', isNullable: true },
        { name: 'created_at', type: 'datetime', default: 'CURRENT_TIMESTAMP' }, { name: 'updated_at', type: 'datetime', default: 'CURRENT_TIMESTAMP' }, { name: 'created_by', type: 'varchar', isNullable: true }, { name: 'updated_by', type: 'varchar', isNullable: true }, { name: 'is_enabled', type: 'boolean', default: true }, { name: 'deleted_at', type: 'datetime', isNullable: true },
      ] }), true);
      await this.fk(q, 'maintenance_tasks', 'society_id', 'societies', 'CASCADE');
      await this.fk(q, 'maintenance_tasks', 'tower_id', 'towers'); await this.fk(q, 'maintenance_tasks', 'flat_id', 'flats'); await this.fk(q, 'maintenance_tasks', 'device_id', 'devices');
      await q.createIndex('maintenance_tasks', new TableIndex({ name: 'IDX_maintenance_tasks_society_status', columnNames: ['society_id', 'status'] }));
    }

    if (!(await this.hasTable(q, 'maintenance_task_assignments'))) {
      await q.createTable(new Table({ name: 'maintenance_task_assignments', columns: [
        { name: 'id', type: 'varchar', isPrimary: true }, { name: 'task_id', type: 'varchar' }, { name: 'staff_assignment_id', type: 'varchar' }, { name: 'assigned_by_user_id', type: 'varchar' }, { name: 'assigned_at', type: 'datetime', default: 'CURRENT_TIMESTAMP' }, { name: 'unassigned_at', type: 'datetime', isNullable: true }, { name: 'created_at', type: 'datetime', default: 'CURRENT_TIMESTAMP' },
      ] }), true);
      await this.fk(q, 'maintenance_task_assignments', 'task_id', 'maintenance_tasks', 'CASCADE'); await this.fk(q, 'maintenance_task_assignments', 'staff_assignment_id', 'staff_assignments', 'CASCADE'); await this.fk(q, 'maintenance_task_assignments', 'assigned_by_user_id', 'users');
      await q.createIndex('maintenance_task_assignments', new TableIndex({ name: 'IDX_task_assignments_task', columnNames: ['task_id'] }));
    }

    if (!(await this.hasTable(q, 'maintenance_task_progress'))) {
      await q.createTable(new Table({ name: 'maintenance_task_progress', columns: [
        { name: 'id', type: 'varchar', isPrimary: true }, { name: 'task_id', type: 'varchar' }, { name: 'status', type: 'varchar' }, { name: 'progress_percent', type: 'integer', default: 0 }, { name: 'note', type: 'text', isNullable: true }, { name: 'changed_by_user_id', type: 'varchar' }, { name: 'created_at', type: 'datetime', default: 'CURRENT_TIMESTAMP' },
      ] }), true);
      await this.fk(q, 'maintenance_task_progress', 'task_id', 'maintenance_tasks', 'CASCADE'); await this.fk(q, 'maintenance_task_progress', 'changed_by_user_id', 'users');
      await q.createIndex('maintenance_task_progress', new TableIndex({ name: 'IDX_task_progress_task_created', columnNames: ['task_id', 'created_at'] }));
    }

    if (!(await this.hasTable(q, 'maintenance_task_completions'))) {
      await q.createTable(new Table({ name: 'maintenance_task_completions', columns: [
        { name: 'id', type: 'varchar', isPrimary: true }, { name: 'task_id', type: 'varchar' }, { name: 'completed_by_user_id', type: 'varchar' }, { name: 'completed_at', type: 'datetime', default: 'CURRENT_TIMESTAMP' }, { name: 'verification_status', type: 'varchar', default: "'Pending'" }, { name: 'verified_by_user_id', type: 'varchar', isNullable: true }, { name: 'verified_at', type: 'datetime', isNullable: true }, { name: 'notes', type: 'text', isNullable: true },
      ] }), true);
      await this.fk(q, 'maintenance_task_completions', 'task_id', 'maintenance_tasks', 'CASCADE'); await this.fk(q, 'maintenance_task_completions', 'completed_by_user_id', 'users'); await this.fk(q, 'maintenance_task_completions', 'verified_by_user_id', 'users');
      await q.createIndex('maintenance_task_completions', new TableIndex({ name: 'IDX_task_completions_task', columnNames: ['task_id'] }));
    }

    if (!(await this.hasTable(q, 'society_head_appointments'))) {
      await q.createTable(new Table({ name: 'society_head_appointments', columns: [
        { name: 'id', type: 'varchar', isPrimary: true }, { name: 'society_id', type: 'varchar' }, { name: 'user_id', type: 'varchar' }, { name: 'invitation_id', type: 'varchar', isNullable: true }, { name: 'status', type: 'varchar', default: "'Active'" }, { name: 'appointed_by_user_id', type: 'varchar' }, { name: 'appointed_at', type: 'datetime', default: 'CURRENT_TIMESTAMP' }, { name: 'revoked_by_user_id', type: 'varchar', isNullable: true }, { name: 'revoked_at', type: 'datetime', isNullable: true }, { name: 'created_at', type: 'datetime', default: 'CURRENT_TIMESTAMP' },
      ] }), true);
      await this.fk(q, 'society_head_appointments', 'society_id', 'societies', 'CASCADE'); await this.fk(q, 'society_head_appointments', 'user_id', 'users'); await this.fk(q, 'society_head_appointments', 'invitation_id', 'invitations'); await this.fk(q, 'society_head_appointments', 'appointed_by_user_id', 'users'); await this.fk(q, 'society_head_appointments', 'revoked_by_user_id', 'users');
      await q.createIndex('society_head_appointments', new TableIndex({ name: 'IDX_head_appointments_society_status', columnNames: ['society_id', 'status'] }));
    }

    if (!(await this.hasTable(q, 'society_notices'))) {
      await q.createTable(new Table({ name: 'society_notices', columns: [
        { name: 'id', type: 'varchar', isPrimary: true }, { name: 'society_id', type: 'varchar' }, { name: 'author_user_id', type: 'varchar' }, { name: 'title', type: 'varchar' }, { name: 'body', type: 'text' }, { name: 'status', type: 'varchar', default: "'Draft'" }, { name: 'published_at', type: 'datetime', isNullable: true }, { name: 'expires_at', type: 'datetime', isNullable: true }, { name: 'created_at', type: 'datetime', default: 'CURRENT_TIMESTAMP' }, { name: 'updated_at', type: 'datetime', default: 'CURRENT_TIMESTAMP' }, { name: 'deleted_at', type: 'datetime', isNullable: true },
      ] }), true);
      await this.fk(q, 'society_notices', 'society_id', 'societies', 'CASCADE'); await this.fk(q, 'society_notices', 'author_user_id', 'users');
      await q.createIndex('society_notices', new TableIndex({ name: 'IDX_society_notices_society_status', columnNames: ['society_id', 'status'] }));
    }

    if (!(await this.hasTable(q, 'equipment_lifecycle_history'))) {
      await q.createTable(new Table({ name: 'equipment_lifecycle_history', columns: [
        { name: 'id', type: 'varchar', isPrimary: true }, { name: 'device_id', type: 'varchar' }, { name: 'event_type', type: 'varchar' }, { name: 'manufacturer_name', type: 'varchar', isNullable: true }, { name: 'serial_number', type: 'varchar', isNullable: true }, { name: 'from_society_id', type: 'varchar', isNullable: true }, { name: 'to_society_id', type: 'varchar', isNullable: true }, { name: 'from_tower_id', type: 'varchar', isNullable: true }, { name: 'to_tower_id', type: 'varchar', isNullable: true }, { name: 'performed_by_user_id', type: 'varchar' }, { name: 'notes', type: 'text', isNullable: true }, { name: 'created_at', type: 'datetime', default: 'CURRENT_TIMESTAMP' },
      ] }), true);
      await this.fk(q, 'equipment_lifecycle_history', 'device_id', 'devices', 'CASCADE'); await this.fk(q, 'equipment_lifecycle_history', 'from_society_id', 'societies'); await this.fk(q, 'equipment_lifecycle_history', 'to_society_id', 'societies'); await this.fk(q, 'equipment_lifecycle_history', 'from_tower_id', 'towers'); await this.fk(q, 'equipment_lifecycle_history', 'to_tower_id', 'towers'); await this.fk(q, 'equipment_lifecycle_history', 'performed_by_user_id', 'users');
      await q.createIndex('equipment_lifecycle_history', new TableIndex({ name: 'IDX_equipment_history_device_created', columnNames: ['device_id', 'created_at'] }));
    }
  }

  async down(q: QueryRunner): Promise<void> {
    for (const table of ['equipment_lifecycle_history', 'society_notices', 'society_head_appointments', 'maintenance_task_completions', 'maintenance_task_progress', 'maintenance_task_assignments', 'maintenance_tasks']) {
      if (await this.hasTable(q, table)) await q.dropTable(table, true);
    }
    const invitation = await q.getTable('invitations');
    if (invitation?.findColumnByName('society_id')) await q.dropColumn('invitations', 'society_id');
  }
}
