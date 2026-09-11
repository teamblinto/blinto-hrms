import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import {
  EmployeeTypeEntity,
  UserEntity,
  UserPermissionOverrideEntity,
} from '../../database/entities';
import { PasswordService } from '../auth/password.service';
import { TokenModule } from '../auth/token.module';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([UserEntity, EmployeeTypeEntity, UserPermissionOverrideEntity]),
    TokenModule,
  ],
  controllers: [UsersController],
  providers: [UsersService, PasswordService],
  exports: [UsersService],
})
export class UsersModule {}
