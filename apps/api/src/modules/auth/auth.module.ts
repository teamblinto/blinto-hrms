import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { UserEntity } from '../../database/entities';
import { FilesModule } from '../files/files.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { CookieService } from './cookie.service';
import { GoogleAuthService } from './google-auth.service';
import { PasswordService } from './password.service';
import { TokenModule } from './token.module';

@Module({
  imports: [TypeOrmModule.forFeature([UserEntity]), TokenModule, FilesModule],
  controllers: [AuthController],
  providers: [AuthService, PasswordService, CookieService, GoogleAuthService],
  exports: [PasswordService],
})
export class AuthModule {}
