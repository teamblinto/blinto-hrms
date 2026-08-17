import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { ApiRootResponse } from '@repo/types';

import { Public } from './common/decorators/public.decorator';

@ApiTags('system')
@Controller({ version: '1' })
export class AppController {
  @Get()
  @Public()
  @ApiOperation({ summary: 'Return basic API metadata' })
  @ApiOkResponse({ description: 'The API is running.' })
  getRoot(): ApiRootResponse {
    return {
      name: 'api',
      status: 'running',
      timestamp: new Date().toISOString(),
      version: process.env.npm_package_version ?? '0.1.0',
    };
  }
}
