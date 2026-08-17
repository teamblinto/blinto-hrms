import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { Role, UserStatus } from '../../generated/prisma/enums';
import type { User } from '../../generated/prisma/client';
import { AuthErrorCode } from '../auth/auth.constants';

export interface CreateUserInput {
  email: string;
  passwordHash: string;
  firstName: string;
  lastName: string;
  role?: Role;
}

export interface ListUsersOptions {
  page: number;
  pageSize: number;
  role?: Role | undefined;
  status?: UserStatus | undefined;
  search?: string | undefined;
}

/**
 * Owns every read and write against the `users` table.
 *
 * Auth-specific bookkeeping (failure counters, lockout timestamps) lives here because
 * the data does, while the policy that decides *when* to lock an account stays in
 * `AuthService`.
 */
@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async create(input: CreateUserInput): Promise<User> {
    try {
      return await this.prisma.user.create({
        data: {
          email: input.email,
          passwordHash: input.passwordHash,
          firstName: input.firstName,
          lastName: input.lastName,
          role: input.role ?? Role.EMPLOYEE,
        },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException({
          code: AuthErrorCode.EMAIL_ALREADY_REGISTERED,
          message: 'An account with this email already exists.',
        });
      }

      throw error;
    }
  }

  findByEmail(email: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { email } });
  }

  findById(id: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { id } });
  }

  async getById(id: string): Promise<User> {
    const user = await this.findById(id);

    if (!user) {
      throw new NotFoundException('User not found.');
    }

    return user;
  }

  async list(options: ListUsersOptions): Promise<{ items: User[]; total: number }> {
    const where: Prisma.UserWhereInput = {
      ...(options.role ? { role: options.role } : {}),
      ...(options.status ? { status: options.status } : {}),
      ...(options.search
        ? {
            OR: [
              { email: { contains: options.search, mode: 'insensitive' } },
              { firstName: { contains: options.search, mode: 'insensitive' } },
              { lastName: { contains: options.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [items, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (options.page - 1) * options.pageSize,
        take: options.pageSize,
      }),
      this.prisma.user.count({ where }),
    ]);

    return { items, total };
  }

  updateRole(id: string, role: Role): Promise<User> {
    return this.prisma.user.update({ where: { id }, data: { role } });
  }

  updateStatus(id: string, status: UserStatus): Promise<User> {
    return this.prisma.user.update({ where: { id }, data: { status } });
  }

  countByRole(role: Role): Promise<number> {
    return this.prisma.user.count({ where: { role, status: UserStatus.ACTIVE } });
  }

  /** Clears the lockout counters and stamps the login. Called after a successful sign-in. */
  recordSuccessfulLogin(id: string, passwordHash?: string): Promise<User> {
    return this.prisma.user.update({
      where: { id },
      data: {
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: new Date(),
        ...(passwordHash ? { passwordHash } : {}),
      },
    });
  }

  /**
   * Increments the failure counter and applies a lock once the threshold is reached.
   * Returns the updated row so the caller can react to a lock it just triggered.
   */
  async recordFailedLogin(id: string, maxAttempts: number, lockoutMinutes: number): Promise<User> {
    const user = await this.prisma.user.update({
      where: { id },
      data: { failedLoginAttempts: { increment: 1 } },
    });

    if (user.failedLoginAttempts < maxAttempts) {
      return user;
    }

    return this.prisma.user.update({
      where: { id },
      data: {
        lockedUntil: new Date(Date.now() + lockoutMinutes * 60_000),
        failedLoginAttempts: 0,
      },
    });
  }
}
