import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/**
 * One line of the dashboard's daily quotation.
 *
 * A table rather than a constant in the client, because the list is editorial: it belongs to
 * whoever runs the organisation, it is expected to grow, and changing it should not mean a
 * deploy. Seeded with twenty, and the dashboard shows a different one each day.
 *
 * The text is stored bare -- no surrounding quotation marks. Those are typography, and the
 * banner draws them; storing them would mean every row had to be typed with the right
 * characters and a row that missed them would render unquoted next to twenty that did not.
 *
 * `isActive` rather than deletion, so retiring a quotation cannot shorten the rotation for
 * every past day at once -- see `dailyQuote`, which picks by position in the active list.
 */
@Entity({ name: 'quotes' })
// The rotation reads the whole active list in a fixed order, which is exactly this index.
@Index('idx_quotes_rotation', ['isActive', 'displayOrder'])
export class QuoteEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  /** The quotation itself, without quotation marks. */
  @Column({ type: 'varchar', length: 500 })
  text!: string;

  /** Who said it, without a dash. The banner draws that too. */
  @Column({ type: 'varchar', length: 120 })
  author!: string;

  @Column({ type: 'int', default: 0 })
  displayOrder!: number;

  @Column({ type: 'boolean', default: true })
  isActive!: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}
