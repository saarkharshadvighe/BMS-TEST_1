import { Entity, Column, PrimaryGeneratedColumn } from 'typeorm';
@Entity('equipment_lifecycle_history') export class EquipmentLifecycleHistory {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'device_id' }) deviceId: string;
  @Column({ name: 'event_type' }) eventType: string;
  @Column({ name: 'manufacturer_name', nullable: true }) manufacturerName: string | null;
  @Column({ name: 'serial_number', nullable: true }) serialNumber: string | null;
  @Column({ name: 'from_society_id', nullable: true }) fromSocietyId: string | null;
  @Column({ name: 'to_society_id', nullable: true }) toSocietyId: string | null;
  @Column({ name: 'from_tower_id', nullable: true }) fromTowerId: string | null;
  @Column({ name: 'to_tower_id', nullable: true }) toTowerId: string | null;
  @Column({ name: 'performed_by_user_id' }) performedByUserId: string;
  @Column({ type: 'text', nullable: true }) notes: string | null;
  @Column({ name: 'created_at', default: () => 'CURRENT_TIMESTAMP' }) createdAt: Date;
}
