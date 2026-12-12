import { BadRequestException, Body, Controller, Logger, Post } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { MailService } from './mail.service';

@Controller('api/v1/mail')
export class MailController {
  private readonly logger = new Logger(MailController.name);

  constructor(
    private readonly mailService: MailService,
    private readonly db: DatabaseService,
  ) {}

  /**
   * Cổng phát thư tập trung cho toàn bộ hệ thống (thay thế hoàn toàn node SMTP emailSend trong n8n).
   * n8n chỉ đóng vai trò Trigger/Orchestrator, còn toàn bộ việc kiểm tra Guardrail & phát thư do Backend thực hiện.
   */
  @Post('dispatch')
  async dispatchFromOrchestrator(
    @Body()
    body: {
      toEmail?: string;
      to?: string;
      subject?: string;
      html?: string;
      text?: string;
      fromName?: string;
      workflow_id?: string;
      event_type?: string;
    },
  ) {
    const to = String(body?.toEmail || body?.to || '').trim();
    const subject = String(body?.subject || 'Thông báo từ Hệ thống Enterprise AI').trim();
    const html = String(body?.html || body?.text || '').trim();
    const fromName = String(body?.fromName || 'Enterprise AI Helpdesk').trim();

    if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
      throw new BadRequestException(`Địa chỉ email người nhận không hợp lệ: "${to}"`);
    }
    if (!html) {
      throw new BadRequestException('Nội dung email (html) không được để trống');
    }

    // Post-Guardrail tối thiểu tại cổng phát thư Backend: chặn script XSS / SQL injection thô & biến động sót
    if (/(<script[\s>]|javascript:|drop\s+table)/i.test(`${subject}\n${html}`)) {
      throw new BadRequestException('Backend Guardrail CHẶN GỬI: Phát hiện mã độc XSS/SQL trong nội dung email.');
    }

    const result = await this.mailService.sendMail(to, subject, html, fromName);
    const ok = Boolean(result);

    await this.db
      .query(
        `INSERT INTO system_audit_logs (source, event_type, workflow_id, description, payload_snapshot, created_at)
         VALUES ('backend-mail-gateway', $1, $2, $3, $4::jsonb, NOW());`,
        [
          body?.event_type || 'BACKEND_MAIL_DISPATCHED',
          body?.workflow_id || 'n8n_trigger_backend_mail',
          `${ok ? 'Đã gửi' : 'Lỗi gửi'} email qua Backend MailService tới ${to} (${subject})`,
          JSON.stringify({ to, subject, ok, messageId: (result as any)?.messageId || null }),
        ],
      )
      .catch((err: any) => this.logger.warn(`Audit log skip: ${err?.message}`));

    return {
      success: ok,
      error: ok ? false : 'MAIL_DISPATCH_FAILED',
      to,
      subject,
      messageId: (result as any)?.messageId || null,
      deduplicated: Boolean((result as any)?.deduplicated),
      handled_by: 'BACKEND_MAIL_SERVICE',
      dispatched_at: new Date().toISOString(),
    };
  }
}
