import { Body, Controller, Get, Post } from '@nestjs/common';
import {
  AiService,
  LocalAnalyzeDto,
  LocalChatDto,
  SelfHostedInboundDto,
} from './ai.service';

@Controller('api/v1/ai')
export class AiController {
  constructor(private readonly aiService: AiService) {}

  @Get('status')
  async getStatus() {
    return this.aiService.getStatus();
  }

  @Post('local-analyze')
  async analyzeLocal(@Body() body: LocalAnalyzeDto) {
    return this.aiService.analyzeEmailLocal(body);
  }

  @Post('local-chat')
  async chatLocal(@Body() body: LocalChatDto) {
    return this.aiService.chatLocal(body);
  }

  @Post('process-inbound')
  async processInbound(@Body() body: SelfHostedInboundDto) {
    return this.aiService.processInboundWithSelfHostedAi(body);
  }

  // --- CÁC ENDPOINT TẬP TRUNG AI & PROMPT VỀ BACKEND (N8N CHỈ TRIGGER) ---
  @Post('n8n/spam-check')
  async n8nSpamCheck(@Body() body: any) {
    return this.aiService.n8nSpamCheck(body);
  }

  @Post('n8n/triage')
  async n8nTriage(@Body() body: any) {
    return this.aiService.n8nTriage(body);
  }

  @Post('n8n/extract-ticket')
  async n8nExtractTicket(@Body() body: any) {
    return this.aiService.n8nExtractTicket(body);
  }

  @Post('n8n/optimize-query')
  async n8nOptimizeQuery(@Body() body: any) {
    return this.aiService.n8nOptimizeQuery(body);
  }

  @Post('n8n/draft-reply')
  async n8nDraftReply(@Body() body: any) {
    return this.aiService.n8nDraftReply(body);
  }

  @Post('n8n/executive-digest')
  async n8nExecutiveDigest(@Body() body: any) {
    return this.aiService.n8nExecutiveDigest(body);
  }

  @Post('n8n/crm-extract')
  async n8nCrmExtract(@Body() body: any) {
    return this.aiService.n8nCrmExtract(body);
  }

  @Post('n8n/crm-categorize')
  async n8nCrmCategorize(@Body() body: any) {
    return this.aiService.n8nCrmCategorize(body);
  }

  @Post('n8n/invoice-ocr')
  async n8nInvoiceOcr(@Body() body: any) {
    return this.aiService.n8nInvoiceOcr(body);
  }
}
