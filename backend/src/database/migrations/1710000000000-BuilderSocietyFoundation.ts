import { MigrationInterface, QueryRunner, TableColumn, TableForeignKey, TableIndex } from 'typeorm';
import { randomUUID } from 'crypto';

/**
 * Controlled foundation migration. It deliberately does not synchronize or
 * rewrite existing business rows. Existing Organisation-owned societies remain
 * unchanged; the new Builder parent is nullable.
 */
export class BuilderSocietyFoundation1710000000000 implements MigrationInterface {
  name = 'BuilderSocietyFoundation1710000000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    const society = await queryRunner.getTable('societies');
    const assignments = await queryRunner.getTable('user_role_assignments');
    if (!society || !assignments) throw new Error('Required tables are missing; migration aborted');

    if (!society.findColumnByName('builder_id')) {
      await queryRunner.addColumn('societies', new TableColumn({ name: 'builder_id', type: 'varchar', isNullable: true }));
    }
    if (!assignments.findColumnByName('builder_id')) {
      await queryRunner.addColumn('user_role_assignments', new TableColumn({ name: 'builder_id', type: 'varchar', isNullable: true }));
    }
    const refreshedSociety = await queryRunner.getTable('societies');
    const organisationColumn = refreshedSociety?.findColumnByName('organisation_id');
    if (!organisationColumn) throw new Error('societies.organisation_id is missing');
    if (!organisationColumn.isNullable) {
      await queryRunner.changeColumn('societies', 'organisation_id', new TableColumn({ name: 'organisation_id', type: organisationColumn.type, isNullable: true }));
    }

    const current = await queryRunner.query(
      `SELECT COUNT(*) AS count FROM societies WHERE deleted_at IS NULL AND organisation_id IS NULL AND builder_id IS NULL`,
    );
    const ambiguous = await queryRunner.query(
      `SELECT COUNT(*) AS count FROM societies WHERE deleted_at IS NULL AND organisation_id IS NOT NULL AND builder_id IS NOT NULL`,
    );
    if (Number(current[0]?.count ?? 0) > 0 || Number(ambiguous[0]?.count ?? 0) > 0) {
      throw new Error('Every active society must have exactly one direct Organisation or Builder parent; migration aborted');
    }

    const builderForeignKey = new TableForeignKey({
      name: 'FK_societies_builder_id', columnNames: ['builder_id'], referencedTableName: 'builders', referencedColumnNames: ['id'], onDelete: 'NO ACTION', onUpdate: 'NO ACTION',
    });
    const societyTable = await queryRunner.getTable('societies');
    if (societyTable && !societyTable.foreignKeys.some((fk) => fk.columnNames.length === 1 && fk.columnNames[0] === 'builder_id' && fk.referencedTableName === 'builders')) await queryRunner.createForeignKey('societies', builderForeignKey);
    const assignmentForeignKey = new TableForeignKey({
      name: 'FK_user_role_assignments_builder_id', columnNames: ['builder_id'], referencedTableName: 'builders', referencedColumnNames: ['id'], onDelete: 'NO ACTION', onUpdate: 'NO ACTION',
    });
    const assignmentTable = await queryRunner.getTable('user_role_assignments');
    if (assignmentTable && !assignmentTable.foreignKeys.some((fk) => fk.columnNames.length === 1 && fk.columnNames[0] === 'builder_id' && fk.referencedTableName === 'builders')) await queryRunner.createForeignKey('user_role_assignments', assignmentForeignKey);

    const refreshedSocietyIndexes = await queryRunner.getTable('societies');
    if (!refreshedSocietyIndexes?.indices.some((index) => index.name === 'IDX_societies_builder_id')) {
      await queryRunner.createIndex('societies', new TableIndex({ name: 'IDX_societies_builder_id', columnNames: ['builder_id'] }));
    }
    const refreshedAssignmentIndexes = await queryRunner.getTable('user_role_assignments');
    if (!refreshedAssignmentIndexes?.indices.some((index) => index.name === 'IDX_user_role_assignments_builder_id')) {
      await queryRunner.createIndex('user_role_assignments', new TableIndex({ name: 'IDX_user_role_assignments_builder_id', columnNames: ['builder_id'] }));
    }
    const parameter = queryRunner.connection.options.type === 'sqlite' ? '?' : '$1';
    for (const role of [
      { name: 'builder_admin', description: 'Builder administrator' },
      { name: 'subbuilder_admin', description: 'Sub-builder administrator' },
    ]) {
      const existing = await queryRunner.query(`SELECT id FROM roles WHERE name = ${parameter}`, [role.name]);
      if (existing.length === 0) {
        const placeholders = queryRunner.connection.options.type === 'sqlite' ? '?, ?, ?' : '$1, $2, $3';
        await queryRunner.query(`INSERT INTO roles (id, name, description) VALUES (${placeholders})`, [randomUUID(), role.name, role.description]);
      }
    }
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    const usage = await queryRunner.query(`SELECT COUNT(*) AS count FROM societies WHERE builder_id IS NOT NULL OR organisation_id IS NULL`);
    const assignmentUsage = await queryRunner.query(`SELECT COUNT(*) AS count FROM user_role_assignments WHERE builder_id IS NOT NULL`);
    if (Number(usage[0]?.count ?? 0) > 0 || Number(assignmentUsage[0]?.count ?? 0) > 0) throw new Error('Cannot reverse migration while Builder-owned societies or assignments exist');
    const society = await queryRunner.getTable('societies');
    const assignment = await queryRunner.getTable('user_role_assignments');
    const societyFk = society?.foreignKeys.find((fk) => fk.name === 'FK_societies_builder_id');
    const assignmentFk = assignment?.foreignKeys.find((fk) => fk.name === 'FK_user_role_assignments_builder_id');
    if (societyFk) await queryRunner.dropForeignKey('societies', societyFk);
    if (assignmentFk) await queryRunner.dropForeignKey('user_role_assignments', assignmentFk);
    if (society?.indices.some((index) => index.name === 'IDX_societies_builder_id')) await queryRunner.dropIndex('societies', 'IDX_societies_builder_id');
    if (assignment?.indices.some((index) => index.name === 'IDX_user_role_assignments_builder_id')) await queryRunner.dropIndex('user_role_assignments', 'IDX_user_role_assignments_builder_id');
    if (society?.findColumnByName('builder_id')) await queryRunner.dropColumn('societies', 'builder_id');
    if (assignment?.findColumnByName('builder_id')) await queryRunner.dropColumn('user_role_assignments', 'builder_id');
    const refreshed = await queryRunner.getTable('societies');
    const org = refreshed?.findColumnByName('organisation_id');
    if (org?.isNullable) await queryRunner.changeColumn('societies', 'organisation_id', new TableColumn({ name: 'organisation_id', type: org.type, isNullable: false }));
  }
}
