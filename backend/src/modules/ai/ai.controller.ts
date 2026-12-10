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
}
