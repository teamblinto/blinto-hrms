import { type ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

import { PERMISSIONS_KEY } from '../../common/decorators/permissions.decorator';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { Role } from '../../database/enums';
import { ConfigurationController } from '../configuration/configuration.controller';
import { Permission } from '../rbac/permission';
import { effectivePermissionsFor } from '../rbac/role-permissions';
import { TelegramController } from '../telegram/telegram.controller';
import { SaveOnboardingDto } from './dto/save-onboarding.dto';
import { OnboardingController } from './onboarding.controller';

type AnyController = abstract new (...args: never[]) => unknown;

/** Every new route, the capability it must carry, and who may and may not pass. */
const ROUTES: [AnyController, string, string, Role[], Role[]][] = [
  [OnboardingController, 'mine', Permission.USER_READ_SELF, [Role.EMPLOYEE], []],
  [
    OnboardingController,
    'inProgress',
    Permission.USER_READ_ANY,
    [Role.HR, Role.ADMIN],
    [Role.EMPLOYEE],
  ],
  [
    OnboardingController,
    'forUser',
    Permission.USER_READ_ANY,
    [Role.HR, Role.ADMIN],
    [Role.EMPLOYEE],
  ],
  [
    OnboardingController,
    'save',
    Permission.USER_UPDATE_ANY,
    [Role.HR, Role.ADMIN],
    [Role.EMPLOYEE],
  ],
  [
    OnboardingController,
    'complete',
    Permission.USER_UPDATE_ANY,
    [Role.HR, Role.ADMIN],
    [Role.EMPLOYEE],
  ],
  [
    OnboardingController,
    'reopen',
    Permission.USER_UPDATE_ANY,
    [Role.HR, Role.ADMIN],
    [Role.EMPLOYEE],
  ],
  [TelegramController, 'myTeamGroup', Permission.USER_READ_SELF, [Role.EMPLOYEE], []],
  [TelegramController, 'sendMyTeamGroupLink', Permission.USER_UPDATE_SELF, [Role.EMPLOYEE], []],
  [
    TelegramController,
    'teamGroupFor',
    Permission.USER_READ_ANY,
    [Role.HR, Role.ADMIN],
    [Role.EMPLOYEE],
  ],
  [
    TelegramController,
    'inviteToTeamGroup',
    Permission.USER_UPDATE_ANY,
    [Role.HR, Role.ADMIN],
    [Role.EMPLOYEE],
  ],
  [
    ConfigurationController,
    'teamGroupLink',
    Permission.CONFIG_TELEGRAM,
    [Role.ADMIN],
    [Role.EMPLOYEE],
  ],
  [
    ConfigurationController,
    'connectTeamGroup',
    Permission.CONFIG_TELEGRAM,
    [Role.ADMIN],
    [Role.EMPLOYEE],
  ],
  [
    ConfigurationController,
    'disconnectTeamGroup',
    Permission.CONFIG_TELEGRAM,
    [Role.ADMIN],
    [Role.EMPLOYEE],
  ],
  [
    ConfigurationController,
    'teamGroupHealth',
    Permission.CONFIG_TELEGRAM,
    [Role.ADMIN],
    [Role.EMPLOYEE],
  ],
  [
    ConfigurationController,
    'inviteEveryoneToTeamGroup',
    Permission.CONFIG_TELEGRAM,
    [Role.ADMIN],
    [Role.EMPLOYEE],
  ],
];

function handler(controller: AnyController, name: string): object {
  return Object.getOwnPropertyDescriptor(controller.prototype, name)?.value as object;
}

function contextFor(controller: AnyController, name: string, role: Role): ExecutionContext {
  const user = { permissions: effectivePermissionsFor({ role, permissionOverrides: [] }) };

  return {
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
    getHandler: () => handler(controller, name),
    getClass: () => controller,
  } as unknown as ExecutionContext;
}

describe('who may use the onboarding and team group routes', () => {
  const guard = new PermissionsGuard(new Reflector());

  it.each(ROUTES)('%o.%s requires %s', (controller, name, permission) => {
    expect(Reflect.getMetadata(PERMISSIONS_KEY, handler(controller, name))).toEqual([permission]);
  });

  it.each(ROUTES)(
    '%o.%s lets the right roles through',
    (controller, name, _p, allowed, refused) => {
      for (const role of allowed) {
        expect(guard.canActivate(contextFor(controller, name, role))).toBe(true);
      }

      for (const role of refused) {
        expect(() => guard.canActivate(contextFor(controller, name, role))).toThrow(
          ForbiddenException,
        );
      }
    },
  );
});

async function errorsFor(body: unknown): Promise<string[]> {
  const dto = plainToInstance(SaveOnboardingDto, body);
  const errors = await validate(dto, { whitelist: true, forbidNonWhitelisted: true });

  return errors.flatMap((error) => [
    error.property,
    ...(error.children ?? []).flatMap((child) => child.children?.map((c) => c.property) ?? []),
  ]);
}

describe('what a save may contain', () => {
  const valid = {
    documentsNotRequired: false,
    documents: [{ name: 'National ID', submitted: false }],
    giftStatus: 'HANDED_OVER',
  };

  it('accepts a checklist', async () => {
    await expect(errorsFor(valid)).resolves.toEqual([]);
  });

  it('tidies the spaces in a document name', () => {
    const dto = plainToInstance(SaveOnboardingDto, {
      ...valid,
      documents: [{ name: '  National   ID  ', submitted: false }],
    });

    expect(dto.documents[0]?.name).toBe('National ID');
  });

  it.each([
    ['an unknown gift answer', { ...valid, giftStatus: 'MAYBE' }, 'giftStatus'],
    ['a blank document', { ...valid, documents: [{ name: '   ', submitted: false }] }, 'documents'],
    [
      'an over-long name',
      { ...valid, documents: [{ name: 'x'.repeat(121), submitted: false }] },
      'documents',
    ],
    [
      'too many documents',
      {
        ...valid,
        documents: Array.from({ length: 31 }, (_, i) => ({
          name: `D${String(i)}`,
          submitted: false,
        })),
      },
      'documents',
    ],
    [
      'a malformed id',
      { ...valid, documents: [{ id: 'x', name: 'A', submitted: false }] },
      'documents',
    ],
    ['a text field', { ...valid, giftNote: 'a mug' }, 'giftNote'],
  ])('refuses %s', async (_case, body, property) => {
    await expect(errorsFor(body)).resolves.toContain(property);
  });
});
