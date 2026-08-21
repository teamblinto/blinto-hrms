import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import argon2 from 'argon2';
import { randomBytes } from 'node:crypto';

import type { Environment } from '../../config/environment';

/**
 * argon2id password hashing.
 *
 * Cost parameters live in configuration so they can be raised as hardware improves
 * without a code change; existing hashes keep working because argon2 encodes its own
 * parameters, and {@link needsRehash} upgrades them on the user's next successful login.
 */
@Injectable()
export class PasswordService {
  private readonly logger = new Logger(PasswordService.name);
  private readonly options: argon2.HashOptions;

  /**
   * Verified against when a login names an account that does not exist, so the response
   * time of "unknown email" matches "wrong password" and cannot be used to enumerate
   * accounts.
   */
  private readonly decoyHash: Promise<string>;

  constructor(config: ConfigService<Environment, true>) {
    this.options = {
      type: argon2.argon2id,
      memoryCost: config.get('ARGON2_MEMORY_COST', { infer: true }),
      timeCost: config.get('ARGON2_TIME_COST', { infer: true }),
      parallelism: config.get('ARGON2_PARALLELISM', { infer: true }),
    };

    this.decoyHash = argon2.hash(randomBytes(32).toString('hex'), this.options);
  }

  hash(plainPassword: string): Promise<string> {
    return argon2.hash(plainPassword, this.options);
  }

  /**
   * A temporary password for an account an administrator has just created.
   *
   * Shown once and never stored in the clear. Built from grouped random characters so it
   * can be read aloud or typed from a note without ambiguity, and it deliberately
   * satisfies the same complexity rules a user-chosen password must meet.
   */
  generateTemporaryPassword(): string {
    const groups = Array.from({ length: 3 }, () =>
      randomBytes(3).toString('base64url').slice(0, 4),
    );

    return `${groups.join('-')}aA1!`;
  }

  async verify(hash: string, plainPassword: string): Promise<boolean> {
    try {
      return await argon2.verify(hash, plainPassword);
    } catch (error) {
      // A malformed or truncated hash must never read as a successful login.
      this.logger.error('Password verification failed', error instanceof Error ? error.stack : '');
      return false;
    }
  }

  /** Burns comparable CPU time for a non-existent account. Always resolves false. */
  async verifyDecoy(plainPassword: string): Promise<false> {
    await this.verify(await this.decoyHash, plainPassword);
    return false;
  }

  /** True when the stored hash predates the current cost parameters. */
  needsRehash(hash: string): boolean {
    try {
      // `needsRehash` compares cost parameters only; it rejects an options object
      // carrying the algorithm variant.
      return argon2.needsRehash(hash, {
        memoryCost: this.options.memoryCost,
        timeCost: this.options.timeCost,
        parallelism: this.options.parallelism,
      });
    } catch {
      return false;
    }
  }
}
