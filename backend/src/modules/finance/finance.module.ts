import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../core/database/database.module';
import { MailModule } from '../../core/mail/mail.module';
import { FinanceController } from './finance.controller';
import { FinanceService } from './finance.service';

@Module({
  imports: [DatabaseModule, MailModule],
  controllers: [FinanceController],
  providers: [FinanceService],
  exports: [FinanceService],
})
export class FinanceModule {}
