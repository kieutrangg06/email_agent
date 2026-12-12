import { Module } from '@nestjs/common';
import { DraftsController } from './drafts.controller';
import { DraftsService } from './drafts.service';
import { DatabaseModule } from '../../core/database/database.module';
import { KnowledgeModule } from '../knowledge/knowledge.module';
import { MarketingModule } from '../marketing/marketing.module';

@Module({
  imports: [DatabaseModule, KnowledgeModule, MarketingModule],
  controllers: [DraftsController],
  providers: [DraftsService],
  exports: [DraftsService],
})
export class DraftsModule {}
