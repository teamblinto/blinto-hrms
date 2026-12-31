import { type CustomDecorator, SetMetadata } from '@nestjs/common';

export const ALLOW_FIRST_DAY_KEY = 'allowFirstDay';

/** A route a new employee can use before the HRMS opens for them (information and first day items). */
export const AllowFirstDay = (): CustomDecorator => SetMetadata(ALLOW_FIRST_DAY_KEY, true);
