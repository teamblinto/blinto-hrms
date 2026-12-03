import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository, type EntityManager } from 'typeorm';

import { NotificationReadEntity } from '../../database/entities';

/** Per-user read state of derived notification keys (SPEC §1.18). */
@Injectable()
export class ReadsService {
  constructor(
    @InjectRepository(NotificationReadEntity)
    private readonly reads: Repository<NotificationReadEntity>,
  ) {}

  async readKeys(userId: string, keys: string[]): Promise<Set<string>> {
    if (keys.length === 0) return new Set();
    const rows = await this.reads.find({
      select: { notificationKey: true },
      where: { userId, notificationKey: In(keys) },
    });
    return new Set(rows.map((row) => row.notificationKey));
  }

  async markRead(userId: string, keys: string[]): Promise<void> {
    if (keys.length === 0) return;
    await this.reads
      .createQueryBuilder()
      .insert()
      .values(keys.map((notificationKey) => ({ userId, notificationKey })))
      .orIgnore()
      .execute();
  }

  /** Daily prune (SPEC §5.5). */
  async prune(manager: EntityManager): Promise<number> {
    const result = await manager.query<[unknown, number]>(
      "DELETE FROM notification_reads WHERE read_at < now() - interval '90 days'",
    );
    return result[1];
  }
}
