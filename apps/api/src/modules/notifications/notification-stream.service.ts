import { Injectable } from '@nestjs/common';
import type { Notification, PresenceUpdate } from '@repo/types';
import { filter, map, Observable, Subject } from 'rxjs';

/** What travels down an open stream. */
export interface StreamMessage {
  /** Absent means broadcast to every connected client. */
  userId?: string;
  event: 'notification' | 'presence' | 'ping';
  data: Notification | PresenceUpdate | { at: string };
}

/**
 * The live channel behind the bell and the workforce board.
 *
 * One in-process subject, filtered per subscriber. That is sufficient because the API
 * runs as a single process: a clock-in handled here is delivered from here. Running two
 * instances would break it silently -- a browser connected to one would never hear about
 * an event handled by the other -- so the publish path is kept behind this one class,
 * and swapping it for Postgres `LISTEN`/`NOTIFY` later is a change to this file alone.
 * Postgres is already a dependency, so that upgrade needs no new infrastructure.
 */
@Injectable()
export class NotificationStreamService {
  private readonly channel = new Subject<StreamMessage>();

  /** Everything addressed to one user, plus everything broadcast to all. */
  streamFor(userId: string): Observable<{ data: string; type: string }> {
    return this.channel.asObservable().pipe(
      filter((message) => message.userId === undefined || message.userId === userId),
      map((message) => ({
        type: message.event,
        // Serialised here rather than by the framework so the payload shape is stated
        // once and matches what the client parses.
        data: JSON.stringify(message.data),
      })),
    );
  }

  /** Delivers one person's notification to whichever tabs they have open. */
  publishNotification(userId: string, notification: Notification): void {
    this.channel.next({ userId, event: 'notification', data: notification });
  }

  /**
   * Broadcasts a presence change to everybody.
   *
   * Presence is never stored. It describes current state, not something that accumulated,
   * so the board redraws and the event is gone -- which is what keeps clock-ins off the
   * bell's storage entirely.
   */
  publishPresence(update: PresenceUpdate): void {
    this.channel.next({ event: 'presence', data: update });
  }
}
