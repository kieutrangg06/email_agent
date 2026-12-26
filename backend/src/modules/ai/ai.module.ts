import { Module } from '@nestjs/common';
import { MailModule } from '../../core/mail/mail.module';
import { AnalyticsModule } from '../analytics/analytics.module';
import { AuditModule } from '../audit/audit.module';
import { CrmModule } from '../crm/crm.module';
import { DraftsModule } from '../drafts/drafts.module';
import { FinanceModule } from '../finance/finance.module';
import { KnowledgeModule } from '../knowledge/knowledge.module';
import { MarketingModule } from '../marketing/marketing.module';
import { TicketsModule } from '../tickets/tickets.module';
import { AiController } from './ai.controller';
import { AiService } from './ai.service';

@Module({
  imports: [
    MailModule,
    AnalyticsModule,
    KnowledgeModule,
    AuditModule,
    TicketsModule,
    DraftsModule,
    CrmModule,
    FinanceModule,
    MarketingModule,
  ],
  controllers: [AiController],
  providers: [AiService],
  exports: [AiService],
})
export class AiModule {}
