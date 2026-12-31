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

  /** What the person chose per key: true read, false back to unread. */
  async states(userId: string, keys: string[]): Promise<Map<string, boolean>> {
    if (keys.length === 0) return new Map();
    const rows = await this.reads.find({ where: { userId, notificationKey: In(keys) } });
    return new Map(rows.map((row) => [row.notificationKey, row.isRead]));
  }

  async mark(userId: string, keys: string[], isRead: boolean): Promise<void> {
    if (keys.length === 0) return;
    await this.reads
      .createQueryBuilder()
      .insert()
      .values(keys.map((notificationKey) => ({ userId, notificationKey, isRead })))
      .orUpdate(['is_read', 'read_at'], ['user_id', 'notification_key'])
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
