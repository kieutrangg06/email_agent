import {
  Controller,
  Get,
  Post,
  Put,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  ParseIntPipe,
} from '@nestjs/common';
import { MarketingService, MarketingChannel } from './marketing.service';

@Controller('api/v1/marketing')
export class MarketingController {
  constructor(private readonly marketingService: MarketingService) {}

  // --- DYNAMIC FIELDS ---
  @Get('dynamic-fields')
  async getDynamicFields() {
    return this.marketingService.getDynamicFields();
  }

  @Post('dynamic-fields')
  async createDynamicField(@Body() body: any) {
    return this.marketingService.createDynamicField(body);
  }

  @Delete('dynamic-fields/:id')
  async deleteDynamicField(@Param('id', ParseIntPipe) id: number) {
    return this.marketingService.deleteDynamicField(id);
  }

  // --- GUARDRAIL RULES (LƯU TRONG DB, ADMIN TỰ BẬT/TẮT/THÊM LUẬT) ---
  @Get('guardrail-rules')
  async getGuardrailRules() {
    return this.marketingService.getGuardrailRules();
  }

  @Post('guardrail-rules')
  async createGuardrailRule(@Body() body: any) {
    return this.marketingService.createGuardrailRule(body);
  }

  @Patch('guardrail-rules/:id/toggle')
  async toggleGuardrailRule(@Param('id', ParseIntPipe) id: number) {
    return this.marketingService.toggleGuardrailRule(id);
  }

  @Delete('guardrail-rules/:id')
  async deleteGuardrailRule(@Param('id', ParseIntPipe) id: number) {
    return this.marketingService.deleteGuardrailRule(id);
  }

  // --- MULTI-CHANNEL TEMPLATES (EMAIL / SMS / ZALO / TELEGRAM) ---
  @Get('templates')
  async getTemplates(@Query('channel') channel?: string, @Query('status') status?: string) {
    return this.marketingService.getTemplates({ channel, status });
  }

  @Get('templates/:id')
  async getTemplate(@Param('id', ParseIntPipe) id: number) {
    return this.marketingService.getTemplateById(id);
  }

  @Post('templates')
  async createTemplate(
    @Body()
    body: {
      name: string;
      channel: MarketingChannel;
      campaign_type: string;
      subject_template?: string;
      body_template: string;
      brand_color?: string;
      logo_url?: string;
      company_name?: string;
      created_by?: string;
    },
  ) {
    return this.marketingService.createTemplate(body);
  }

  @Put('templates/:id')
  async updateTemplate(@Param('id', ParseIntPipe) id: number, @Body() body: any) {
    return this.marketingService.updateTemplate(id, body);
  }

  @Delete('templates/:id')
  async deleteTemplate(@Param('id', ParseIntPipe) id: number) {
    return this.marketingService.deleteTemplate(id);
  }

  // AI chỉ gợi ý bản nháp (không tự duyệt, không tự gửi)
  @Post('templates/ai-suggest')
  async suggestTemplate(@Body() body: { channel: string; campaign_type: string; goal?: string }) {
    return this.marketingService.suggestTemplateDraft(body);
  }

  // Pre-Guardrail kiểm tra tức thì trước khi lưu
  @Post('templates/check-guardrail')
  async checkPreGuardrail(@Body() body: { channel: string; subject_template?: string; body_template: string }) {
    return this.marketingService.runPreGuardrail(body);
  }

  // AI Scoring + Kiểm tra Guardrails
  @Post('templates/:id/score')
  async scoreTemplate(
    @Param('id', ParseIntPipe) id: number,
    @Body() body?: { target_segment?: string; scheduled_at?: string },
  ) {
    return this.marketingService.scoreTemplate(id, body);
  }

  // Admin Phê Duyệt / Từ Chối
  @Patch('templates/:id/approve')
  async approveTemplate(@Param('id', ParseIntPipe) id: number, @Body() body?: { approved_by?: string }) {
    return this.marketingService.approveTemplate(id, body?.approved_by);
  }

  @Patch('templates/:id/reject')
  async rejectTemplate(
    @Param('id', ParseIntPipe) id: number,
    @Body() body?: { reason?: string; rejected_by?: string },
  ) {
    return this.marketingService.rejectTemplate(id, body?.reason, body?.rejected_by);
  }

  // --- CAMPAIGNS, PREVIEW, EXECUTION & N8N TRIGGER ---
  @Get('campaigns')
  async getCampaigns() {
    return this.marketingService.getCampaigns();
  }

  @Post('campaigns')
  async createCampaign(@Body() body: any) {
    return this.marketingService.createCampaign(body);
  }

  @Post('campaigns/:id/preview')
  async previewCampaign(@Param('id', ParseIntPipe) id: number) {
    return this.marketingService.previewCampaign(id);
  }

  @Post('campaigns/:id/execute')
  async executeCampaign(@Param('id', ParseIntPipe) id: number, @Body() body?: { triggered_by?: string }) {
    return this.marketingService.executeCampaign(id, body?.triggered_by || 'ADMIN_WEB');
  }

  // Frontend gọi Backend -> Backend phát tín hiệu cho n8n Trigger -> n8n gọi ngược lại Backend
  @Post('campaigns/:id/trigger-via-n8n')
  async triggerCampaignViaN8n(@Param('id', ParseIntPipe) id: number) {
    return this.marketingService.dispatchViaN8nTrigger(id);
  }

  // Endpoint duy nhất mà n8n Trigger gọi về Backend (n8n KHÔNG xử lý logic nghiệp vụ!)
  @Post('n8n-trigger')
  async handleN8nTrigger(@Body() body?: { campaign_id?: number; campaign_type?: string }) {
    return this.marketingService.handleN8nTrigger(body);
  }

  // --- DISPATCH & GUARDRAIL LOGS ---
  @Get('dispatch-logs')
  async getDispatchLogs(@Query('limit') limit?: string) {
    return this.marketingService.getDispatchLogs(limit ? Number(limit) : 50);
  }

  // --- LANDING PAGE (KHÁCH HÀNG / NHÂN VIÊN CHỌN TEMPLATE ID & NHẬP DYNAMIC FIELDS) ---
  @Get('landing/templates')
  async getLandingTemplates() {
    return this.marketingService.getLandingTemplates();
  }

  @Post('landing/submit')
  async submitLandingPage(@Body() body: any) {
    return this.marketingService.submitLandingPage(body);
  }
}
