import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
} from '@nestjs/common';
import {
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { AuthenticatedUser, PaginatedResponse } from '@repo/types';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import type { RequestUser } from '../../common/types/request-user';
import { Role, UserStatus } from '../../generated/prisma/enums';
import { TokenService } from '../auth/token.service';
import { Permission } from '../rbac/permission';
import { roleHasPermission } from '../rbac/role-permissions';
import { AuthenticatedUserDto } from '../auth/dto/auth-response.dto';
import { ListUsersDto } from './dto/list-users.dto';
import { UpdateUserRoleDto, UpdateUserStatusDto } from './dto/update-user-role.dto';
import { toAuthenticatedUser } from './user.mapper';
import { UsersService } from './users.service';

/**
 * User administration, and the reference example of how RBAC is applied in this
 * codebase: capability decorators for blanket rules, an explicit in-handler check for
 * the "or it is your own record" case that a decorator cannot express.
 */
@ApiTags('users')
@Controller({ path: 'users', version: '1' })
export class UsersController {
  constructor(
    private readonly users: UsersService,
    private readonly tokens: TokenService,
  ) {}

  @Get()
  @Permissions(Permission.USER_LIST)
  @ApiOperation({ summary: 'List users (Admin and HR)' })
  @ApiOkResponse({ type: AuthenticatedUserDto, isArray: true })
  @ApiForbiddenResponse({ description: 'Insufficient permissions.' })
  async list(@Query() query: ListUsersDto): Promise<PaginatedResponse<AuthenticatedUser>> {
    const { items, total } = await this.users.list({
      page: query.page,
      pageSize: query.pageSize,
      role: query.role,
      status: query.status,
      search: query.search,
    });

    return {
      items: items.map(toAuthenticatedUser),
      total,
      page: query.page,
      pageSize: query.pageSize,
      totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
    };
  }

  @Get(':id')
  @ApiOperation({ summary: 'Fetch a user; anyone may fetch their own record' })
  @ApiOkResponse({ type: AuthenticatedUserDto })
  @ApiNotFoundResponse({ description: 'User not found.' })
  async findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: RequestUser,
  ): Promise<AuthenticatedUser> {
    // Expressed here rather than as a decorator because the rule depends on the
    // requested id, which guards cannot see without duplicating routing knowledge.
    if (id !== actor.id && !roleHasPermission(actor.role, Permission.USER_READ_ANY)) {
      throw new ForbiddenException('You may only view your own profile.');
    }

    return toAuthenticatedUser(await this.users.getById(id));
  }

  @Patch(':id/role')
  @Permissions(Permission.USER_MANAGE_ROLES)
  @ApiOperation({ summary: 'Change a user role (Admin only)' })
  @ApiOkResponse({ type: AuthenticatedUserDto })
  async updateRole(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateUserRoleDto,
    @CurrentUser() actor: RequestUser,
  ): Promise<AuthenticatedUser> {
    if (id === actor.id) {
      // Prevents an administrator from accidentally removing their own access, and
      // removes the simplest path to an organisation with no administrator at all.
      throw new BadRequestException('You cannot change your own role.');
    }

    const target = await this.users.getById(id);

    if (target.role === dto.role) {
      return toAuthenticatedUser(target);
    }

    await this.assertNotLastAdministrator(target.role, dto.role !== Role.ADMIN);

    return toAuthenticatedUser(await this.users.updateRole(id, dto.role));
  }

  @Patch(':id/status')
  @Permissions(Permission.USER_MANAGE_STATUS)
  @ApiOperation({ summary: 'Suspend or reactivate a user (Admin only)' })
  @ApiOkResponse({ type: AuthenticatedUserDto })
  async updateStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateUserStatusDto,
    @CurrentUser() actor: RequestUser,
  ): Promise<AuthenticatedUser> {
    if (id === actor.id) {
      throw new BadRequestException('You cannot change your own status.');
    }

    const target = await this.users.getById(id);

    if (target.status === dto.status) {
      return toAuthenticatedUser(target);
    }

    if (dto.status === UserStatus.SUSPENDED) {
      await this.assertNotLastAdministrator(target.role, true);
    }

    const updated = await this.users.updateStatus(id, dto.status);

    if (dto.status === UserStatus.SUSPENDED) {
      // Suspension must take effect immediately, not when the current tokens expire.
      await this.tokens.revokeAllForUser(id);
    }

    return toAuthenticatedUser(updated);
  }

  /** Refuses any change that would leave the system with no active administrator. */
  private async assertNotLastAdministrator(
    currentRole: Role,
    losesAdminAccess: boolean,
  ): Promise<void> {
    if (currentRole !== Role.ADMIN || !losesAdminAccess) {
      return;
    }

    if ((await this.users.countByRole(Role.ADMIN)) <= 1) {
      throw new ConflictException('The last active administrator cannot be removed.');
    }
  }
}
