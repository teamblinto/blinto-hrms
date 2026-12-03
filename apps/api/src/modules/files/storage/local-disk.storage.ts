import { NotFoundException } from '@nestjs/common';
import { createReadStream } from 'node:fs';
import { mkdir, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import type { Readable } from 'node:stream';

import type { ObjectStorage } from './object-storage';

/** Files under a local directory, for development. */
export class LocalDiskStorage implements ObjectStorage {
  private readonly root: string;

  constructor(directory: string) {
    this.root = resolve(directory);
  }

  async put(key: string, body: Buffer): Promise<void> {
    const path = this.pathOf(key);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, body);
  }

  async get(key: string): Promise<Readable> {
    const path = this.pathOf(key);

    try {
      await stat(path);
    } catch {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Not found.' });
    }

    return createReadStream(path);
  }

  async delete(key: string): Promise<void> {
    await rm(this.pathOf(key), { force: true });
  }

  /** Keys are generated, but the path is still confined to the root. */
  private pathOf(key: string): string {
    const path = resolve(this.root, key);

    if (!path.startsWith(this.root + sep)) {
      throw new Error(`Storage key escapes the files directory: ${key}`);
    }

    return path;
  }
}
