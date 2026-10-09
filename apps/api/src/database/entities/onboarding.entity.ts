import { GIFT_STATUS_VALUES, type GiftStatus } from '@repo/types';
import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

import { OnboardingDocumentEntity } from './onboarding-document.entity';
import { UserEntity } from './user.entity';

const GIFT_STATUSES = GIFT_STATUS_VALUES.map((status) => `'${status}'`).join(', ');

/**
 * One employee's onboarding: what HR asked of them when they joined, and whether it is done.
 *
 * At most one per person. Created when HR sets onboarding up for a new joiner, and never for
 * anybody who was already here when this table arrived -- the absence of a row is what an
 * established employee looks like, which is why nothing is backfilled.
 *
 * Completion is mostly derived. The documents and the gift are stored here, the two Telegram
 * steps are read live from the account and the team group, and `completedAt` is stamped the
 * first time all of them hold. It is stamped rather than recomputed on every read so that
 * onboarding, once over, stays over: somebody leaving the Telegram group a year later is not
 * a new joiner again.
 */
@Entity({ name: 'onboardings' })
@Index('uq_onboarding_user', ['userId'], { unique: true })
@Check('chk_onboarding_gift_status', `"gift_status" IN (${GIFT_STATUSES})`)
export class OnboardingEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  userId!: string;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user?: UserEntity;

  /**
   * HR chose "None" for documents.
   *
   * Stored rather than inferred from an empty list, because the two read differently: "none
   * required" is a decision, an empty list is a form nobody finished. The service keeps the
   * list empty while this is set.
   */
  @Column({ type: 'boolean', default: false })
  documentsNotRequired!: boolean;

  @Column({ type: 'varchar', length: 20, default: 'NOT_HANDED_OVER' })
  giftStatus!: GiftStatus;

  /** When the gift answer last changed, and who changed it. */
  @Column({ type: 'timestamptz', nullable: true })
  giftUpdatedAt!: Date | null;

  @Column({ type: 'uuid', nullable: true })
  giftUpdatedById!: string | null;

  @ManyToOne(() => UserEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'gift_updated_by_id' })
  giftUpdatedBy?: UserEntity | null;

  /** When onboarding finished. Null while it is in progress. */
  @Column({ type: 'timestamptz', nullable: true })
  completedAt!: Date | null;

  /** Who closed it by hand. Null when it completed by itself. */
  @Column({ type: 'uuid', nullable: true })
  completedById!: string | null;

  @ManyToOne(() => UserEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'completed_by_id' })
  completedBy?: UserEntity | null;

  @Column({ type: 'uuid', nullable: true })
  createdById!: string | null;

  @ManyToOne(() => UserEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'created_by_id' })
  createdBy?: UserEntity | null;

  @OneToMany(() => OnboardingDocumentEntity, (document) => document.onboarding)
  documents?: OnboardingDocumentEntity[];

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}
