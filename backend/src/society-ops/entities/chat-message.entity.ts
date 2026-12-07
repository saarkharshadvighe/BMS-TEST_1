import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
} from 'typeorm';

@Entity('chat_messages')
export class ChatMessage {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  societyId: string;

  // 'society' (main society group) | 'tower' (specific tower group)
  @Column({ default: 'society' })
  channelType: string;

  @Column({ nullable: true })
  towerId: string;

  @Column()
  senderUserId: string;

  @Column()
  senderName: string;

  @Column({ default: 'viewer' })
  senderRole: string;

  @Column({ type: 'text', nullable: true })
  text: string;

  // Base64 data URL or image URL for chat with images
  @Column({ type: 'text', nullable: true })
  imageDataUrl: string;

  @CreateDateColumn()
  createdAt: Date;
}
