import { NotFoundException } from '@nestjs/common';
import { Readable } from 'node:stream';

import type { ObjectStorage } from './object-storage';

/** In-process storage for tests. */
export class MemoryStorage implements ObjectStorage {
  readonly objects = new Map<string, Buffer>();

  put(key: string, body: Buffer): Promise<void> {
    this.objects.set(key, Buffer.from(body));
    return Promise.resolve();
  }

  get(key: string): Promise<Readable> {
    const body = this.objects.get(key);

    if (!body) {
      return Promise.reject(new NotFoundException({ code: 'NOT_FOUND', message: 'Not found.' }));
    }

    return Promise.resolve(Readable.from([body]));
  }

  delete(key: string): Promise<void> {
    this.objects.delete(key);
    return Promise.resolve();
  }
}
