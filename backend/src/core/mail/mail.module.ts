import { Module, Global } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { MailController } from './mail.controller';
import { MailService } from './mail.service';

@Global()
@Module({
  imports: [DatabaseModule],
  controllers: [MailController],
  providers: [MailService],
  exports: [MailService],
})
export class MailModule {}
