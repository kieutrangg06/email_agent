import { Module } from '@nestjs/common';
import { DraftsController } from './drafts.controller';
import { DraftsService } from './drafts.service';
import { DatabaseModule } from '../../core/database/database.module';
import { KnowledgeModule } from '../knowledge/knowledge.module';

@Module({
  imports: [DatabaseModule, KnowledgeModule],
  controllers: [DraftsController],
  providers: [DraftsService],
  exports: [DraftsService],
})
export class DraftsModule {}
