import { Entity, Column, ManyToOne, JoinColumn } from 'typeorm';
import { BaseAuditEntity } from '../../common/entities/base.entity';
import { Tower } from '../../towers/entities/tower.entity';

@Entity('flats')
export class Flat extends BaseAuditEntity {
  @Column({ name: 'tower_id' })
  towerId: string;

  @ManyToOne(() => Tower)
  @JoinColumn({ name: 'tower_id' })
  tower: Tower;

  @Column({ name: 'floor_number', type: 'integer', default: 1 })
  floorNumber: number;

  @Column({ name: 'flat_number' })
  flatNumber: string;

  @Column({ name: 'flat_type', default: 'Residential' })
  flatType: string; // 'Residential' | 'Common Area'

  @Column({ name: 'occupancy_status', default: 'Vacant' })
  occupancyStatus: string; // 'Occupied' | 'Vacant' | 'Maintenance'

  @Column({ nullable: true })
  notes: string;
}
