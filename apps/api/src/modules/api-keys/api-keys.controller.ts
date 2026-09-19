import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { ApiKey, CreatedApiKey } from '@repo/types';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import type { RequestUser } from '../../common/types/request-user';
import { Permission } from '../rbac/permission';
import { ApiKeyService } from './api-key.service';
import { ApiKeyDto, CreateApiKeyDto, CreatedApiKeyDto } from './dto/api-key.dto';

/**
 * Keys for other systems.
 *
 * Every route needs `api-key:manage`, which no key can carry, so a key can never list, mint,
 * or revoke keys -- including itself. Revocation is the only write after creation: there is
 * no rename and no re-scoping, because a key whose capabilities can change under the system
 * holding it is a key whose audit line no longer says what it could do.
 */
@ApiTags('api-keys')
@Controller({ path: 'api-keys', version: '1' })
@Permissions(Permission.API_KEY_MANAGE)
export class ApiKeysController {
  constructor(private readonly keys: ApiKeyService) {}

  @Get()
  @ApiOperation({
    summary: 'Every API key, live ones first',
    description:
      'Never includes a secret. The prefix is what identifies a key to whoever holds it.',
  })
  @ApiOkResponse({ type: [ApiKeyDto] })
  list(): Promise<ApiKey[]> {
    return this.keys.list();
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Mint an API key',
    description:
      'The response is the only time the secret is shown; the server keeps its hash. Capabilities are limited to the read-only allowlist and to what the caller holds.',
  })
  @ApiCreatedResponse({ type: CreatedApiKeyDto })
  @ApiForbiddenResponse({ description: 'A requested capability is one the caller does not hold.' })
  create(@Body() dto: CreateApiKeyDto, @CurrentUser() actor: RequestUser): Promise<CreatedApiKey> {
    return this.keys.create(
      {
        name: dto.name,
        permissions: dto.permissions,
        expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null,
      },
      actor,
    );
  }

  @Delete(':id')
  @ApiOperation({
    summary: 'Revoke an API key',
    description:
      'Takes effect on the next request made with it. The row is kept, marked revoked, so the audit trail can still point at it.',
  })
  @ApiOkResponse({ type: ApiKeyDto })
  @ApiNotFoundResponse({ description: 'No such key.' })
  revoke(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: RequestUser,
  ): Promise<ApiKey> {
    return this.keys.revoke(id, actor);
  }
}
