import type { MigrationInterface, QueryRunner } from 'typeorm';

/** SPEC §2.2 T2: `files` metadata table and the avatar link on users. */
export class V2Files1796194062087 implements MigrationInterface {
  name = 'V2Files1796194062087';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS files (
        id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        storage_key varchar(200) NOT NULL CONSTRAINT uq_files_storage_key UNIQUE,
        original_name varchar(255) NOT NULL,
        content_type varchar(100) NOT NULL,
        size_bytes int NOT NULL CONSTRAINT chk_files_size CHECK (size_bytes > 0 AND size_bytes <= 5242880),
        sha256 char(64) NOT NULL,
        purpose varchar(40) NOT NULL CONSTRAINT chk_files_purpose CHECK (purpose IN (
          'AVATAR','LEAVE_ATTACHMENT','MEDICAL_CERTIFICATE','CORRECTION_EVIDENCE',
          'ATTENDANCE_EXCEPTION_EVIDENCE','LEAVE_EXCEPTION_EVIDENCE')),
        uploaded_by_id uuid NOT NULL CONSTRAINT fk_files_uploaded_by REFERENCES users(id),
        subject_user_id uuid NOT NULL CONSTRAINT fk_files_subject_user REFERENCES users(id),
        attached_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        deleted_at timestamptz
      )`);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS ix_files_purpose_attached ON files (purpose, attached_at)`,
    );
    await queryRunner.query(`
      ALTER TABLE users ADD CONSTRAINT fk_users_avatar_file
        FOREIGN KEY (avatar_file_id) REFERENCES files(id) ON DELETE SET NULL`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE users DROP CONSTRAINT IF EXISTS fk_users_avatar_file`);
    await queryRunner.query(`DROP TABLE IF EXISTS files`);
  }
}
