import type { LifecycleStatus } from '@repo/types';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

import { LifecycleFilter } from './lifecycle-filter';

class Query {
  @LifecycleFilter()
  lifecycle?: LifecycleStatus[];
}

async function parse(value: unknown): Promise<{ lifecycle?: unknown; errors: number }> {
  const query = plainToInstance(Query, { lifecycle: value });
  const errors = await validate(query);

  return { lifecycle: query.lifecycle, errors: errors.length };
}

describe('the lifecycle query filter', () => {
  it('accepts one status or several, comma-separated and in any case', async () => {
    await expect(parse('PAST')).resolves.toEqual({ lifecycle: ['PAST'], errors: 0 });
    await expect(parse('current, upcoming')).resolves.toEqual({
      lifecycle: ['CURRENT', 'UPCOMING'],
      errors: 0,
    });
  });

  it('is optional', async () => {
    await expect(parse(undefined)).resolves.toEqual({ lifecycle: undefined, errors: 0 });
  });

  it('refuses a status that does not exist rather than matching nothing', async () => {
    await expect(parse('ACTIVE')).resolves.toMatchObject({ errors: 1 });
    await expect(parse('CURRENT,EXPIRED')).resolves.toMatchObject({ errors: 1 });
  });

  it('refuses the same status twice', async () => {
    await expect(parse('PAST,PAST')).resolves.toMatchObject({ errors: 1 });
  });
});
