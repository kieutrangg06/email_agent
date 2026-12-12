import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../core/database/database.module';
import { MailModule } from '../../core/mail/mail.module';
import { AuditModule } from '../audit/audit.module';
import { MarketingController } from './marketing.controller';
import { MarketingService } from './marketing.service';

@Module({
  imports: [DatabaseModule, MailModule, AuditModule],
  controllers: [MarketingController],
  providers: [MarketingService],
  exports: [MarketingService],
})
export class MarketingModule {}
