import { Global, Module } from '@nestjs/common';

import { MailService } from './mail.service';

/** Global: any module may need to notify someone, and none should own the transport. */
@Global()
@Module({
  providers: [MailService],
  exports: [MailService],
})
export class MailModule {}
