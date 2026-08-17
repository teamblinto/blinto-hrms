import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'auth:isPublic';

/**
 * Opts a route out of authentication.
 *
 * Authentication is global, so this is the only way to expose an endpoint anonymously.
 * That inversion is deliberate: forgetting a decorator locks a route down rather than
 * leaving it open.
 */
export const Public = (): MethodDecorator & ClassDecorator => SetMetadata(IS_PUBLIC_KEY, true);
