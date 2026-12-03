import { SetMetadata } from '@nestjs/common';
import type { ApiKeyScope as Scope } from '@repo/types';

export const API_KEY_SCOPE_KEY = 'auth:apiKeyScope';

/**
 * Opens a route to API keys that hold `scope`. Routes without it are closed to API keys;
 * human principals are unaffected (the service applies the §3.2 policy).
 */
export const ApiKeyScope = (scope: Scope): MethodDecorator & ClassDecorator =>
  SetMetadata(API_KEY_SCOPE_KEY, scope);
