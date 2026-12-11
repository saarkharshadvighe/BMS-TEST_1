import { Entity, Column, ManyToOne, OneToMany, JoinColumn } from 'typeorm';
import { BaseAuditEntity } from '../../common/entities/base.entity';
import { Society } from '../../societies/entities/society.entity';
import { Device } from '../../devices/entities/device.entity';

@Entity('towers')
export class Tower extends BaseAuditEntity {
  @Column({ name: 'society_id' })
  societyId: string;

  @ManyToOne(() => Society, (soc) => soc.towers)
  @JoinColumn({ name: 'society_id' })
  society: Society;

  @Column()
  name: string;

  @Column({ nullable: true })
  code: string;

  @Column({ type: 'integer', nullable: true })
  floors: number;

  @Column({ type: 'integer', nullable: true })
  flats: number;

  @Column({ name: 'flats_per_floor', type: 'integer', nullable: true })
  flatsPerFloor: number;

  @Column({ name: 'icon_type', nullable: true })
  iconType: string;

  @Column({ nullable: true })
  description: string;

  @OneToMany(() => Device, (device) => device.tower)
  devices: Device[];
}
