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

  private detectBrokenMath(text: string): string[] {
    const issues: string[] = [];
    const regex = /\b(\d{1,6})\s*([+\-*x×])\s*(\d{1,6})\s*=\s*(\d{1,9})\b/gi;
    let m: RegExpExecArray | null;
    while ((m = regex.exec(text || '')) !== null) {
      const a = Number(m[1]);
      const op = m[2];
      const b = Number(m[3]);
      const claimed = Number(m[4]);
      const expected = op === '+' ? a + b : op === '-' ? a - b : a * b;
      if (claimed !== expected) {
        issues.push(`Sai logic toán học "${m[0]}" (đúng là ${expected})`);
      }
    }
    return issues;
  }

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
      template_type?: string;
      template_vars?: Record<string, string>;
    },
  ) {
    const to = String(body?.toEmail || body?.to || '').trim();
    let subject = String(body?.subject || 'Thông báo từ Hệ thống Enterprise AI').trim();
    let html = String(body?.html || body?.text || '').trim();
    let fromName = String(body?.fromName || 'Enterprise AI Helpdesk').trim();

    if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
      throw new BadRequestException(`Địa chỉ email người nhận không hợp lệ: "${to}"`);
    }

    // Nếu n8n truyền template_type + template_vars (thuần dữ liệu, không nhúng HTML ở n8n), Backend tự render từ DB Template
    if (body?.template_type) {
      const dbTpl = await this.mailService.renderFromDbTemplate(
        String(body.template_type).trim().toUpperCase(),
        body.template_vars || {},
      );
      if (dbTpl) {
        subject = body?.subject?.trim() || dbTpl.subject || subject;
        html = dbTpl.html;
        fromName = dbTpl.companyName || fromName;
      }
    }

    if (!html) {
      throw new BadRequestException('Nội dung email (html hoặc template_type hợp lệ) không được để trống');
    }

    const plainText = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const combined = `${subject}\n${plainText}`;
    const guardIssues: string[] = [];

    // 1. Chặn XSS / SQL Injection
    if (/(<script[\s>]|javascript:|drop\s+table)/i.test(`${subject}\n${html}`)) {
      guardIssues.push('Phát hiện mã độc XSS/SQL trong nội dung email.');
    }

    // 2. Chặn sót biến động {{...}} chưa được ánh xạ
    const leftoverVars = combined.match(/\{\{[^}]+\}\}/g);
    if (leftoverVars && leftoverVars.length > 0) {
      guardIssues.push(`Còn sót biến động chưa điền dữ liệu: ${leftoverVars.join(', ')}`);
    }

    // 3. Chặn sai logic toán học hiển nhiên (VD: 1+1=3)
    guardIssues.push(...this.detectBrokenMath(combined));

    // 4. Đối chiếu toàn bộ Luật Rào Chắn đang kích hoạt trong DB (marketing_guardrail_rules)
    try {
      const rulesRes = await this.db.query(
        `SELECT rule_name, rule_type, pattern_value FROM marketing_guardrail_rules WHERE is_active = TRUE;`,
      );
      for (const rule of rulesRes.rows || []) {
        if (rule.rule_type === 'MAX_LENGTH') {
          const maxLen = Number(rule.pattern_value || 10000);
          if (!isNaN(maxLen) && plainText.length > maxLen) {
            guardIssues.push(`${rule.rule_name} (${plainText.length}/${maxLen} ký tự)`);
          }
        } else {
          try {
            const re = new RegExp(rule.pattern_value, 'i');
            if (re.test(combined)) {
              guardIssues.push(`Vi phạm luật Guardrail "${rule.rule_name}"`);
            }
          } catch {
            if (combined.toLowerCase().includes(String(rule.pattern_value || '').toLowerCase())) {
              guardIssues.push(`Vi phạm luật Guardrail "${rule.rule_name}"`);
            }
          }
        }
      }
    } catch {
      // Nếu bảng chưa khởi tạo ở lần boot đầu, vẫn giữ các lớp chặn cứng phía trên
    }

    if (guardIssues.length > 0) {
      await this.db
        .query(
          `INSERT INTO system_audit_logs (source, event_type, workflow_id, description, payload_snapshot, created_at)
           VALUES ('backend-mail-gateway', 'BACKEND_MAIL_GUARDRAIL_BLOCKED', $1, $2, $3::jsonb, NOW());`,
          [
            body?.workflow_id || 'backend_mail_gateway',
            `Backend Mail Guardrail CHẶN gửi email tới ${to}: ${guardIssues.join(' | ')}`,
            JSON.stringify({ to, subject, guardIssues }),
          ],
        )
        .catch(() => {});

      throw new BadRequestException(`Backend Mail Guardrail CHẶN GỬI: ${guardIssues.join(' | ')}`);
    }

    let finalSubject = subject;
    let finalHtml = html;
    let finalFromName = fromName;
    if (
      !body?.template_type &&
      body?.workflow_id === 'flow05_hitl_approval_send' &&
      !/Official Resolution|Phản Hồi Xử Lý Yêu Cầu Hỗ Trợ|Approved Template/i.test(html)
    ) {
      const ticketCode = subject.match(/\bTK-[A-Z0-9-]+\b/i)?.[0] || '';
      const dbTpl = await this.mailService.renderFromDbTemplate('TICKET_REPLY', {
        full_name: to.split('@')[0] || 'Quý khách',
        param1: subject,
        param2: html.replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n\n').replace(/<[^>]+>/g, '').trim(),
        ticket_code: ticketCode,
        assigned_to: 'Enterprise Support Team',
      });
      if (dbTpl) {
        finalSubject = dbTpl.subject || subject;
        finalHtml = dbTpl.html;
        finalFromName = dbTpl.companyName || fromName;
      }
    }

    const result = await this.mailService.sendMail(to, finalSubject, finalHtml, finalFromName);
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
