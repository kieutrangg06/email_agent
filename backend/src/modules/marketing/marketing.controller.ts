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
  Req,
  UseGuards,
  ParseIntPipe,
} from '@nestjs/common';
import { MarketingService } from './marketing.service';
import { AdminGuard } from '../auth/admin.guard';

@Controller('api/v1/marketing')
export class MarketingController {
  constructor(private readonly marketingService: MarketingService) {}

  private actorFromReq(req: any, fallback = 'Quản trị viên Hệ thống'): string {
    const u = req?.user;
    if (!u) return fallback;
    const name = u.full_name ? `${u.full_name} (${u.email})` : u.email;
    return name || fallback;
  }

  // --- DYNAMIC FIELDS ---
  @Get('dynamic-fields')
  async getDynamicFields() {
    return this.marketingService.getDynamicFields();
  }

  @UseGuards(AdminGuard)
  @Post('dynamic-fields')
  async createDynamicField(@Body() body: any) {
    return this.marketingService.createDynamicField(body);
  }

  @UseGuards(AdminGuard)
  @Delete('dynamic-fields/:id')
  async deleteDynamicField(@Param('id', ParseIntPipe) id: number) {
    return this.marketingService.deleteDynamicField(id);
  }

  // --- GUARDRAIL RULES (LƯU TRONG DB, ADMIN TỰ BẬT/TẮT/THÊM LUẬT) ---
  @Get('guardrail-rules')
  async getGuardrailRules() {
    return this.marketingService.getGuardrailRules();
  }

  @UseGuards(AdminGuard)
  @Post('guardrail-rules')
  async createGuardrailRule(@Body() body: any) {
    return this.marketingService.createGuardrailRule(body);
  }

  @UseGuards(AdminGuard)
  @Patch('guardrail-rules/:id/toggle')
  async toggleGuardrailRule(@Param('id', ParseIntPipe) id: number) {
    return this.marketingService.toggleGuardrailRule(id);
  }

  @UseGuards(AdminGuard)
  @Delete('guardrail-rules/:id')
  async deleteGuardrailRule(@Param('id', ParseIntPipe) id: number) {
    return this.marketingService.deleteGuardrailRule(id);
  }

  // --- EMAIL MARKETING TEMPLATES ---
  @Get('templates')
  async getTemplates(@Query('status') status?: string, @Query('campaign_type') campaignType?: string) {
    return this.marketingService.getTemplates({ status, campaign_type: campaignType });
  }

  @Get('templates/:id')
  async getTemplate(@Param('id', ParseIntPipe) id: number) {
    return this.marketingService.getTemplateById(id);
  }

  @UseGuards(AdminGuard)
  @Post('templates')
  async createTemplate(
    @Req() req: any,
    @Body()
    body: {
      name: string;
      campaign_type: string;
      subject_template: string;
      body_template: string;
      brand_color?: string;
      logo_url?: string;
      company_name?: string;
      created_by?: string;
    },
  ) {
    return this.marketingService.createTemplate({
      ...body,
      created_by: this.actorFromReq(req, body.created_by),
    });
  }

  @UseGuards(AdminGuard)
  @Put('templates/:id')
  async updateTemplate(@Param('id', ParseIntPipe) id: number, @Body() body: any) {
    return this.marketingService.updateTemplate(id, body);
  }

  @UseGuards(AdminGuard)
  @Delete('templates/:id')
  async deleteTemplate(@Param('id', ParseIntPipe) id: number) {
    return this.marketingService.deleteTemplate(id);
  }

  // AI chỉ gợi ý bản nháp (có Input Guardrail rào trước, không tự duyệt, không tự gửi)
  @UseGuards(AdminGuard)
  @Post('templates/ai-suggest')
  async suggestTemplate(
    @Body() body: { campaign_type: string; goal?: string; company_name?: string },
  ) {
    return this.marketingService.suggestTemplateDraft(body);
  }

  // AI hỗ trợ gợi ý chỉnh sửa lại template dựa trên điểm chấm / nhận xét (không tự ghi đè)
  @UseGuards(AdminGuard)
  @Post('templates/:id/ai-improve')
  async improveTemplate(
    @Param('id', ParseIntPipe) id: number,
    @Body() body?: { feedback?: string; ai_engine?: 'gemini_n8n' | 'qwen_self_hosted' },
  ) {
    return this.marketingService.improveTemplateDraft(id, body?.feedback, body?.ai_engine);
  }

  // Pre-Guardrail kiểm tra tức thì (kèm semantic check tùy chọn) trước khi lưu
  @Post('templates/check-guardrail')
  async checkPreGuardrail(
    @Body() body: { subject_template?: string; body_template: string; semantic_check?: boolean; ai_engine?: 'gemini_n8n' | 'qwen_self_hosted' },
  ) {
    return this.marketingService.runPreGuardrail({
      subject_template: body.subject_template,
      body_template: body.body_template,
      includeSemanticCheck: body.semantic_check !== false,
      ai_engine: body.ai_engine,
    });
  }

  // AI Scoring + Kiểm tra Guardrails (Nội dung + Thời gian + Đối tượng)
  @UseGuards(AdminGuard)
  @Post('templates/:id/score')
  async scoreTemplate(
    @Param('id', ParseIntPipe) id: number,
    @Body() body?: { target_segment?: string; scheduled_at?: string },
  ) {
    return this.marketingService.scoreTemplate(id, body);
  }

  // Đặt Template mặc định theo mùa / loại chiến dịch (chỉ mẫu APPROVED)
  @UseGuards(AdminGuard)
  @Patch('templates/:id/set-default')
  async setDefaultTemplate(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.marketingService.setDefaultTemplate(id, this.actorFromReq(req));
  }

  // Admin Phê Duyệt / Từ Chối
  @UseGuards(AdminGuard)
  @Patch('templates/:id/approve')
  async approveTemplate(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: any,
    @Body() body?: { approved_by?: string },
  ) {
    return this.marketingService.approveTemplate(id, this.actorFromReq(req, body?.approved_by));
  }

  @UseGuards(AdminGuard)
  @Patch('templates/:id/reject')
  async rejectTemplate(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: any,
    @Body() body?: { reason?: string; rejected_by?: string },
  ) {
    return this.marketingService.rejectTemplate(
      id,
      body?.reason,
      this.actorFromReq(req, body?.rejected_by),
    );
  }

  // --- CAMPAIGNS, AI SCORING, PREVIEW, EXECUTION & N8N TRIGGER ---
  @Get('campaigns')
  async getCampaigns() {
    return this.marketingService.getCampaigns();
  }

  @UseGuards(AdminGuard)
  @Post('campaigns')
  async createCampaign(@Body() body: any) {
    return this.marketingService.createCampaign(body);
  }

  @UseGuards(AdminGuard)
  @Post('campaigns/:id/score')
  async scoreCampaign(
    @Param('id', ParseIntPipe) id: number,
    @Body() body?: { ai_engine?: 'gemini_n8n' | 'qwen_self_hosted' },
  ) {
    return this.marketingService.scoreCampaign(id, body?.ai_engine);
  }

  @UseGuards(AdminGuard)
  @Post('campaigns/:id/preview')
  async previewCampaign(@Param('id', ParseIntPipe) id: number) {
    return this.marketingService.previewCampaign(id);
  }

  @UseGuards(AdminGuard)
  @Post('campaigns/:id/execute')
  async executeCampaign(
    @Param('id', ParseIntPipe) id: number,
    @Body() body?: { triggered_by?: string },
  ) {
    return this.marketingService.executeCampaign(id, body?.triggered_by || 'ADMIN_WEB');
  }

  // Frontend gọi Backend -> Backend phát tín hiệu cho n8n Trigger -> n8n gọi ngược lại Backend
  @UseGuards(AdminGuard)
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

  // --- LANDING PAGE (KHÁCH HÀNG CHỌN TEMPLATE ID & NHẬP DYNAMIC FIELDS) ---
  @Get('landing/templates')
  async getLandingTemplates() {
    return this.marketingService.getLandingTemplates();
  }

  @Post('landing/submit')
  async submitLandingPage(@Body() body: any) {
    return this.marketingService.submitLandingPage(body);
  }
}
