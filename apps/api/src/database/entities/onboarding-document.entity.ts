import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';

import { OnboardingEntity } from './onboarding.entity';
import { UserEntity } from './user.entity';

/**
 * One document a new employee owes HR.
 *
 * The same row is both halves of the form HR fills in: "documents to submit" is the list of
 * these, and "documents submitted" is the same list with `submittedAt` set. One row per
 * document rather than two lists is what keeps the halves from disagreeing.
 */
@Entity({ name: 'onboarding_documents' })
@Index('idx_onboarding_document_onboarding', ['onboardingId'])
export class OnboardingDocumentEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  onboardingId!: string;

  @ManyToOne(() => OnboardingEntity, (onboarding) => onboarding.documents, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'onboarding_id' })
  onboarding?: OnboardingEntity;

  @Column({ type: 'varchar', length: 120 })
  name!: string;

  /** Where it sits in the list, which is the order HR typed them in. */
  @Column({ type: 'smallint', default: 0 })
  position!: number;

  /** When HR ticked it as received. Null while it is outstanding. */
  @Column({ type: 'timestamptz', nullable: true })
  submittedAt!: Date | null;

  @Column({ type: 'uuid', nullable: true })
  submittedById!: string | null;

  @ManyToOne(() => UserEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'submitted_by_id' })
  submittedBy?: UserEntity | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}
