import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { Request } from 'express';

/**
 * Keys by `req.ip` (trust proxy decides which hop that is). Sign-in is keyed by IP and
 * lower-cased email (SPEC §5.3), so one office NAT does not lock out everyone behind it.
 */
@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  protected override getTracker(request: Record<string, unknown>): Promise<string> {
    const req = request as unknown as Request;
    const body = req.body as { email?: unknown } | undefined;
    const ip = req.ip ?? 'unknown';

    if (req.path.endsWith('/auth/login') && typeof body?.email === 'string') {
      return Promise.resolve(`${ip}:${body.email.trim().toLowerCase()}`);
    }

    return Promise.resolve(ip);
  }
}
