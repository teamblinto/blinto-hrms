import { Body, Controller, Patch, Put, Req, UseInterceptors } from '@nestjs/common';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import type { SessionUser } from '@repo/types';
import type { Request } from 'express';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { SingleFileInterceptor } from '../files/single-file.interceptor';
import { UpdateProfileDto } from './dto/people.dto';
import { ProfileService } from './profile.service';

@ApiTags('me')
@Controller({ path: 'me', version: '1' })
export class MeController {
  constructor(private readonly profile: ProfileService) {}

  @Patch()
  update(@CurrentUser('id') userId: string, @Body() dto: UpdateProfileDto): Promise<SessionUser> {
    return this.profile.update(userId, dto);
  }

  @Put('avatar')
  @UseInterceptors(SingleFileInterceptor)
  @ApiConsumes('multipart/form-data')
  avatar(@CurrentUser('id') userId: string, @Req() request: Request): Promise<SessionUser> {
    // SingleFileInterceptor guarantees the file.
    return this.profile.changeAvatar(userId, request.file!);
  }
}
