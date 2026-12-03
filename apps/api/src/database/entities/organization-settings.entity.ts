import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

/** Single-row settings table. V2 reads only the timezone and the employee code prefix (§1.19). */
@Entity({ name: 'organization_settings' })
export class OrganizationSettingsEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 200 })
  organizationName!: string;

  @Column({ type: 'varchar', length: 64, default: 'Asia/Dhaka' })
  timezone!: string;

  @Column({ type: 'varchar', length: 10, default: 'BLT' })
  employeeCodePrefix!: string;
}
