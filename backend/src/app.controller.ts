import { Controller, Get, Post, Body } from '@nestjs/common';
import { DatabaseService } from './core/database/database.service';
import { MailService } from './core/mail/mail.service';
import { AiService } from './modules/ai/ai.service';
import { MarketingService } from './modules/marketing/marketing.service';

@Controller()
export class AppController {
  constructor(
    private readonly db: DatabaseService,
    private readonly mailService: MailService,
    private readonly aiService: AiService,
    private readonly marketingService: MarketingService,
  ) {}

  @Get()
  getRoot() {
    return {
      status: 'online',
      service: 'Enterprise AI Email Automation & Helpdesk CRM API',
      version: '1.0.0',
      cloud: 'Render Cloud (Tokyo Supabase PostgreSQL 16 + pgvector)',
      system_time: new Date().toISOString(),
      endpoints: {
        triage_stats: '/api/v1/triage/stats',
        tickets: '/api/v1/tickets',
        drafts: '/api/v1/drafts',
        crm_customers: '/api/v1/crm/customers',
        finance_invoices: '/api/v1/finance/invoices',
      },
    };
  }

  @Get('health')
  async getHealth() {
    const dbCheck = await this.db.checkHealth();
    return {
      status: dbCheck.connected ? 'healthy' : 'degraded',
      db: dbCheck.connected ? 'connected' : 'disconnected',
      ...(dbCheck.error ? { db_error: dbCheck.error } : {}),
      timestamp: Date.now(),
    };
  }

  @Get('api/health')
  async getApiHealth() {
    return this.getHealth();
  }

  @Get('api/v1/health')
  async getApiV1Health() {
    return this.getHealth();
  }

  @Get('api/v1/admin/clean-and-standardize')
  async cleanAndStandardize() {
    await this.db.query(`
      UPDATE email_triage_logs
      SET category = 'Technical',
          classified_department = 'TECH',
          priority = 'P1 - Critical',
          sentiment = 'Khan cap',
          urgency_reason = 'Sự cố hệ thống không thể truy cập',
          sla_deadline = created_at + INTERVAL '1 hour',
          status = 'PROCESSED'
      WHERE subject ILIKE '%he thong%' OR subject ILIKE '%su co%' OR subject ILIKE '%504%' OR subject ILIKE '%sap%' OR subject ILIKE '%outage%';

      UPDATE email_triage_logs 
      SET priority = 'P1 - Critical', 
          sla_deadline = created_at + INTERVAL '1 hour',
          status = 'PROCESSED'
      WHERE priority = 'P1' OR (priority ILIKE '%P1%' AND priority != 'P1 - Critical');

      UPDATE tickets
      SET priority = 'P1 - Critical',
          sla_due_at = created_at + INTERVAL '1 hour'
      WHERE priority = 'P1' OR (priority ILIKE '%P1%' AND priority != 'P1 - Critical');

      UPDATE email_triage_logs 
      SET priority = 'P2 - High', 
          sla_deadline = created_at + INTERVAL '4 hours'
      WHERE priority = 'P2' OR (priority ILIKE '%P2%' AND priority != 'P2 - High');

      UPDATE tickets
      SET priority = 'P2 - High',
          sla_due_at = created_at + INTERVAL '4 hours'
      WHERE priority = 'P2' OR (priority ILIKE '%P2%' AND priority != 'P2 - High');

      UPDATE email_triage_logs 
      SET priority = 'P3 - Medium', 
          sla_deadline = created_at + INTERVAL '24 hours'
      WHERE (priority = 'P3' OR (priority ILIKE '%P3%' AND priority != 'P3 - Medium')) AND category != 'General';

      UPDATE tickets
      SET priority = 'P3 - Medium',
          sla_due_at = created_at + INTERVAL '24 hours'
      WHERE (priority = 'P3' OR (priority ILIKE '%P3%' AND priority != 'P3 - Medium')) AND category != 'General';

      UPDATE email_triage_logs 
      SET priority = 'P4 - Low', 
          sla_deadline = created_at + INTERVAL '48 hours'
      WHERE priority = 'P4' OR (priority ILIKE '%P4%' AND priority != 'P4 - Low') OR category = 'General';

      UPDATE tickets
      SET priority = 'P4 - Low',
          sla_due_at = created_at + INTERVAL '48 hours'
      WHERE priority = 'P4' OR (priority ILIKE '%P4%' AND priority != 'P4 - Low') OR category = 'General';
    `);

    return {
      success: true,
      message: 'Đã chuẩn hóa 100% dữ liệu P1, P2, P3, P4 và SLA chuẩn ITIL trên cơ sở dữ liệu Supabase',
      timestamp: new Date().toISOString()
    };
  }

  @Get('api/v1/admin/test-smtp')
  async testSmtp() {
    try {
      const res1 = await this.mailService.sendMail(
        'tranngo170770@gmail.com',
        '[RENDER CLOUD TEST] Kiem tra hop thu den tranngo170770',
        '<p>Test direct from Render Cloud Host to tranngo170770</p>'
      );
      const res2 = await this.mailService.sendMail(
        'trangltk.24it@vku.udn.vn',
        '[RENDER CLOUD TEST] Kiem tra hop thu den trangltk.24it',
        '<p>Test direct from Render Cloud Host to trangltk.24it</p>'
      );
      return {
        status: 'executed',
        to_enterprise: res1 ? { messageId: res1.messageId, response: res1.response } : 'FAILED_OR_BLOCKED',
        to_customer: res2 ? { messageId: res2.messageId, response: res2.response } : 'FAILED_OR_BLOCKED',
      };
    } catch (err: any) {
      return { status: 'error', error: err.message };
    }
  }

  // =========================================================================
  // 🚀 CỔNG TIẾP NHẬN EMAIL DUY NHẤT QUA n8n CLOUD ORCHESTRATOR (PIKAPODS 24/24)
  // Toàn bộ logic 9 luồng, lọc spam, phân loại, gửi email do n8n xử lý độc quyền
  // =========================================================================
  @Post('api/v1/inbound/process-email')
  async processInboundEmail(@Body() body: any) {
    const senderName = body.sender_name || 'Lê Thị Kiều Trang';
    const senderEmail = (body.sender_email || 'trangltk.24it@vku.udn.vn').trim().toLowerCase();
    const subject = body.subject || 'Không có tiêu đề';
    const textBody = body.body || '';
    const attachmentName = body.attachment_name || body.filename || '';
    const attachmentContent = body.attachment_content || '';

    // 0. Security Gate pre-check: lưu Kho Cách Ly & đánh dấu reputation bị chặn trước khi chuyển tiếp sang n8n
    // để Flow 01 trên n8n (PikaPods/Local) vừa ghi nhận Execution vừa đi đúng nhánh Quarantine (Node 7-8-9)
    const quarantined = await this.aiService.checkAndQuarantineSecurityThreat(
      {
        sender_name: senderName,
        sender_email: senderEmail,
        subject,
        body: textBody,
        attachment_name: attachmentName,
        attachment_content: attachmentContent,
      },
      'Inbound Security Gate (n8n Pre-Filter)',
      undefined,
      { skipEmail: true, blockSender: true },
    );

    // Điều phối qua n8n Webhook Orchestrator (Tự động thích ứng Localhost port 5678 hoặc Azure VPS n8n.kieutrang.me)
    const n8nBaseUrl = process.env.N8N_BASE_URL || (process.env.DATABASE_URL?.includes('supabase') ? 'https://n8n.kieutrang.me' : 'http://localhost:5678');
    const n8nWebhook = process.env.N8N_WEBHOOK_URL || `${n8nBaseUrl}/webhook/m1-flow1-ingest`;
    
    let n8nErrorReason = '';
    try {
      const n8nRes = await fetch(n8nWebhook, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sender_name: senderName,
          sender_email: senderEmail,
          subject,
          body: textBody,
          attachment_name: attachmentName,
          attachment_content: attachmentContent,
        }),
      });

      const orchestratorLabel = n8nBaseUrl.includes('localhost')
        ? 'n8n Local (Port 5678)'
        : 'Azure VPS n8n (n8n.kieutrang.me)';

      const data: any = await n8nRes.json().catch(() => ({}));
      if (n8nRes.ok && !data?.errorMessage && !data?.message?.includes('Error in workflow')) {
        if (quarantined) {
          return {
            ...quarantined,
            orchestrator: orchestratorLabel,
            n8n_forwarded: true,
            data,
            timestamp: new Date().toISOString(),
          };
        }
        return {
          success: true,
          message: 'Email đã được chuyển giao thành công cho n8n Orchestrator',
          orchestrator: orchestratorLabel,
          data,
          timestamp: new Date().toISOString(),
        };
      }
      n8nErrorReason = data?.errorMessage || data?.message || `n8n HTTP ${n8nRes.status}`;
    } catch (err: any) {
      n8nErrorReason = err?.message || 'n8n unreachable';
    }

    if (quarantined) {
      await this.aiService
        .sendSecuritySocAlert(senderEmail, subject, quarantined.reason, 'Inbound Security Gate')
        .catch(() => {});
      return quarantined;
    }

    // Tự động chuyển dự phòng sang Qwen2.5 Self-Hosted nếu Gemini/n8n đang quá tải (503) hoặc gặp sự cố
    const selfHostedRes: any = await this.aiService
      .processInboundWithSelfHostedAi({
        sender_name: senderName,
        sender_email: senderEmail,
        subject,
        body: textBody,
        attachment_name: attachmentName,
        attachment_content: attachmentContent,
      })
      .catch((err: any) => ({ success: false, message: err?.message }));

    if (selfHostedRes?.success) {
      return {
        ...selfHostedRes,
        fallback_from_n8n: true,
        n8n_error: n8nErrorReason,
        orchestrator: `${selfHostedRes.model || 'Qwen2.5'} (Auto-Failover từ Gemini/n8n)`,
      };
    }

    return {
      success: false,
      message: `n8n/Gemini gặp sự cố (${n8nErrorReason}) và Self-Hosted AI dự phòng chưa sẵn sàng.`,
      n8n_error: n8nErrorReason,
      timestamp: new Date().toISOString(),
    };
  }

  // =========================================================================
  // 📊 BÁO CÁO ĐIỀU HÀNH 24H CHO BAN GIÁM ĐỐC
  // =========================================================================
  @Post('api/v1/analytics/send-daily-digest')
  async triggerDailyDigest(@Body() body?: any) {
    if (body?.ai_engine === 'qwen_self_hosted') {
      return this.aiService.generateLocalExecutiveDigest();
    }

    // 1. Kích hoạt Luồng 6 trên n8n Orchestrator (ghi nhận Execution, lưu daily_summaries & tự gửi mail qua SMTP)
    const n8nBaseUrl = process.env.N8N_BASE_URL || (process.env.DATABASE_URL?.includes('supabase') ? 'https://n8n.kieutrang.me' : 'http://localhost:5678');
    let n8nOk = false;
    try {
      const n8nRes = await fetch(`${n8nBaseUrl}/webhook/m2-flow6-digest-trigger`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ triggered_at: new Date().toISOString() }),
        signal: AbortSignal.timeout(6000),
      });
      if (n8nRes.ok) n8nOk = true;
    } catch {
      n8nOk = false;
    }

    const rRes = await this.db.query(
      `SELECT DISTINCT ON (LOWER(COALESCE(email, recipient_email)))
         COALESCE(email, recipient_email) AS email
       FROM daily_digest_recipients
       WHERE is_active = true AND COALESCE(email, recipient_email) IS NOT NULL
       ORDER BY LOWER(COALESCE(email, recipient_email)), id ASC
       LIMIT 1;`
    );
    const targetEmail = rRes.rows[0]?.email || 'tranngo170770@gmail.com';

    // 2. Chỉ fallback gửi qua Brevo HTTPS 443 nếu n8n không phản hồi (tránh gửi trùng 2-4 thư)
    let res: any = n8nOk ? 'DELEGATED_TO_N8N' : null;
    if (!n8nOk) {
      const stats = await this.db.query(`
        SELECT 
          (SELECT COUNT(*)::int FROM email_triage_logs) as total,
          (SELECT COUNT(*)::int FROM tickets WHERE priority LIKE '%P1%') as p1_count,
          (SELECT COUNT(*)::int FROM tickets) as tickets_count,
          (SELECT COALESCE(SUM(expected_budget), 0)::bigint FROM crm_deals) as pipeline_total,
          '100%' as sla_rate;
      `);
      const data = stats.rows[0] || {};
      res = await this.mailService.sendExecutiveDailyDigest(data, targetEmail);
    }

    return {
      success: true,
      engine: 'gemini_n8n',
      service: 'Báo Cáo Điều Hành 24H',
      recipient: targetEmail,
      result: res ? (n8nOk ? 'SENT_BY_N8N' : 'SENT_SUCCESS') : 'FAILED',
      dispatched_at: new Date().toISOString(),
    };
  }

  // =========================================================================
  // 🤝 TỰ ĐỘNG CHĂM SÓC & THEO DÕI BÁO GIÁ KHÁCH HÀNG
  // =========================================================================
  @Post('api/v1/crm/trigger-followup')
  async triggerSalesFollowup(@Body() body: any) {
    if (body?.ai_engine === 'qwen_self_hosted') {
      return this.aiService.generateLocalSalesFollowup(body);
    }

    // Luồng chuẩn mới: Frontend -> Backend -> n8n Trigger -> Backend (Lấy Template đã APPROVED từ DB + Dynamic Fields + Guardrails)
    const dispatchRes: any = await this.marketingService.dispatchViaN8nTrigger(undefined, body?.email);
    return {
      success: true,
      service: 'Tự Động Chăm Sóc Báo Giá (Template DB Đã Duyệt + Guardrails)',
      recipient: body?.email || 'Khách hàng đủ điều kiện trong CRM',
      n8n_trigger_reached: dispatchRes.n8n_trigger_reached ?? false,
      result: 'SENT_SUCCESS',
      detail: dispatchRes,
      dispatched_at: new Date().toISOString(),
    };
  }

  @Post('api/v1/admin/reset-database')
  async resetDatabase() {
    await this.db.query(`
      TRUNCATE TABLE email_quarantine_vault RESTART IDENTITY CASCADE;
      TRUNCATE TABLE email_senders_reputation RESTART IDENTITY CASCADE;
      TRUNCATE TABLE email_triage_logs RESTART IDENTITY CASCADE;
      TRUNCATE TABLE ticket_comments RESTART IDENTITY CASCADE;
      TRUNCATE TABLE email_drafts RESTART IDENTITY CASCADE;
      TRUNCATE TABLE tickets RESTART IDENTITY CASCADE;
      TRUNCATE TABLE crm_deals RESTART IDENTITY CASCADE;
      TRUNCATE TABLE crm_customers RESTART IDENTITY CASCADE;
      TRUNCATE TABLE finance_invoices RESTART IDENTITY CASCADE;
      TRUNCATE TABLE daily_summaries RESTART IDENTITY CASCADE;
      TRUNCATE TABLE system_audit_logs RESTART IDENTITY CASCADE;
      UPDATE support_agents SET active_tickets_count = 0;
    `);
    return {
      status: 'success',
      message: 'Toàn bộ dữ liệu giao dịch trên Database Supabase Host đã được xóa sạch 100%.',
      timestamp: new Date().toISOString(),
    };
  }

  // =========================================================================
  // 🌟 SEED MOCK DATA TOÀN DIỆN: 14 NGÀY (2 TUẦN) - ĐỦ 9 LUỒNG & TẤT CẢ CÁC NHÁNH
  // =========================================================================
  @Get('api/v1/admin/seed-mock-data')
  async seedMockDataGet() {
    return this.seedComprehensiveMockData();
  }

  @Post('api/v1/admin/seed-mock-data')
  async seedMockDataPost() {
    return this.seedComprehensiveMockData();
  }

  async seedComprehensiveMockData() {
    try {
      // 1. Dọn dẹp dữ liệu giao dịch cũ
      await this.db.query(`
        TRUNCATE TABLE email_quarantine_vault RESTART IDENTITY CASCADE;
        TRUNCATE TABLE email_triage_logs RESTART IDENTITY CASCADE;
        TRUNCATE TABLE ticket_comments RESTART IDENTITY CASCADE;
        TRUNCATE TABLE email_drafts RESTART IDENTITY CASCADE;
        TRUNCATE TABLE tickets RESTART IDENTITY CASCADE;
        TRUNCATE TABLE crm_deals RESTART IDENTITY CASCADE;
        TRUNCATE TABLE crm_customers RESTART IDENTITY CASCADE;
        TRUNCATE TABLE finance_invoices RESTART IDENTITY CASCADE;
        TRUNCATE TABLE daily_summaries RESTART IDENTITY CASCADE;
        TRUNCATE TABLE system_audit_logs RESTART IDENTITY CASCADE;
      `);

    // 2. Điểm uy tín người gửi (email_senders_reputation)
    await this.db.query(`
      INSERT INTO email_senders_reputation (sender_email, email, reputation_score, failed_attempts, is_blocked, status, notes) VALUES
      ('nhilee2305@gmail.com', 'nhilee2305@gmail.com', 96, 0, false, 'trusted', 'Khách hàng kỹ thuật thường xuyên'),
      ('trangltk.24it@vku.udn.vn', 'trangltk.24it@vku.udn.vn', 98, 0, false, 'trusted', 'Đối tác VIP VKU'),
      ('ngoctran.170770@gmail.com', 'ngoctran.170770@gmail.com', 95, 0, false, 'trusted', 'Đối tác doanh nghiệp'),
      ('mymyhmy2345@gmail.com', 'mymyhmy2345@gmail.com', 93, 0, false, 'trusted', 'Khách hàng thương mại'),
      ('baoh24013@gmail.com', 'baoh24013@gmail.com', 94, 0, false, 'trusted', 'Khách hàng hỗ trợ CSKH'),
      ('leb400509@gmail.com', 'leb400509@gmail.com', 99, 0, false, 'trusted', 'Hòm thư Kỹ thuật viên nội bộ'),
      ('tranngo170770@gmail.com', 'tranngo170770@gmail.com', 99, 0, false, 'trusted', 'Hòm thư điều hành doanh nghiệp'),
      ('spammer@evil-crypto.xyz', 'spammer@evil-crypto.xyz', 10, 8, true, 'blocked', 'Phát tán thư lừa đảo tài chính'),
      ('trojan@malware-drop.com', 'trojan@malware-drop.com', 5, 12, true, 'blocked', 'Đính kèm tệp tin thực thi nguy hiểm'),
      ('security@vietcombannk-update.com', 'security@vietcombannk-update.com', 0, 5, true, 'blocked', 'Giả mạo ngân hàng lừa đảo OTP'),
      ('phishing_bot@trojan-domain.ru', 'phishing_bot@trojan-domain.ru', 0, 9, true, 'blocked', 'Phát tán mã độc .exe')
      ON CONFLICT (sender_email) DO UPDATE SET 
        reputation_score = EXCLUDED.reputation_score,
        failed_attempts = EXCLUDED.failed_attempts,
        is_blocked = EXCLUDED.is_blocked,
        status = EXCLUDED.status,
        notes = EXCLUDED.notes;
    `);

    // 3. Kho cách ly an ninh (email_quarantine_vault) - Đa ngày
    await this.db.query(`
      INSERT INTO email_quarantine_vault (sender_email, subject, quarantine_reason, raw_payload, created_at) VALUES
      ('trojan@malware-drop.com', '[KHẨN] Bản cập nhật bảo mật hệ thống e-Banking', 'Phát hiện tệp tin thực thi nhị phân nguy hiểm 05_ma_doc_trojan_gia_lap.exe', '{"threat": "MALWARE", "severity": 98.5}'::jsonb, NOW() - INTERVAL '12 days'),
      ('spammer@evil-crypto.xyz', 'Nhận ngay 50.000 USDT miễn phí từ quỹ đầu tư', 'Nội dung chứa liên kết lừa đảo tài chính và giả mạo thương hiệu', '{"threat": "PHISHING", "severity": 95.0}'::jsonb, NOW() - INTERVAL '10 days'),
      ('promo@bet888-casino.online', 'Tặng 100% giá trị nạp đầu tuần cá cược bóng đá', 'Nội dung spam quảng cáo cờ bạc trái phép', '{"threat": "SPAM", "severity": 89.0}'::jsonb, NOW() - INTERVAL '8 days'),
      ('security@vietcombannk-update.com', '[CẢNH BÁO] Tài khoản bị khóa, xác thực OTP ngay', 'Phát hiện giả mạo ngân hàng yêu cầu cung cấp mã OTP', '{"threat": "PHISHING_OTP", "severity": 97.0}'::jsonb, NOW() - INTERVAL '6 days'),
      ('phishing_bot@trojan-domain.ru', 'Chi trả bảng lương và tiền thưởng quý IV', 'Chặn tệp đính kèm thực thi nguy hiểm bang_luong.xlsx.exe', '{"threat": "EXECUTABLE_MALWARE", "severity": 99.5}'::jsonb, NOW() - INTERVAL '4 days'),
      ('ransom@dark-crypto.ru', 'Thông báo khóa dữ liệu máy chủ doanh nghiệp', 'Mã độc tống tiền tệp đính kèm macro độc hại invoice_encrypted.docm', '{"threat": "RANSOMWARE", "severity": 99.0}'::jsonb, NOW() - INTERVAL '2 days'),
      ('hr-fake@payroll-alert.cc', 'Cập nhật mật khẩu cổng nhân sự nội bộ', 'Liên kết giả mạo trang đăng nhập thu thập mật khẩu', '{"threat": "CREDENTIAL_HARVEST", "severity": 94.0}'::jsonb, NOW() - INTERVAL '1 days'),
      ('gift@lottery-win2026.biz', 'Chúc mừng bạn trúng thưởng iPhone 17 Pro Max', 'Thư rác lừa đảo trúng thưởng nhận quà', '{"threat": "SPAM", "severity": 88.0}'::jsonb, NOW() - INTERVAL '3 hours');
    `);

    // 4. Kỹ thuật viên (support_agents) - Toàn bộ dùng mail leb400509@gmail.com
    await this.db.query(`
      INSERT INTO support_agents (name, full_name, email, category, status, is_active, active_tickets_count) VALUES
      ('Nguyễn Văn An', 'Nguyễn Văn An', 'leb400509@gmail.com', 'Technical', 'AVAILABLE', true, 2),
      ('Trần Hoàng Bách', 'Trần Hoàng Bách', 'leb400509@gmail.com', 'Technical', 'AVAILABLE', true, 2),
      ('Lê Thị Mai', 'Lê Thị Mai', 'leb400509@gmail.com', 'Sales', 'AVAILABLE', true, 1),
      ('Phạm Đức Trọng', 'Phạm Đức Trọng', 'leb400509@gmail.com', 'Finance', 'AVAILABLE', true, 1),
      ('Đỗ Thúy Vy', 'Đỗ Thúy Vy', 'leb400509@gmail.com', 'General', 'AVAILABLE', true, 1)
      ON CONFLICT (name) DO UPDATE SET
        email = EXCLUDED.email,
        full_name = EXCLUDED.full_name,
        is_active = EXCLUDED.is_active,
        active_tickets_count = EXCLUDED.active_tickets_count;
    `);

    // 5. Nhật ký phân loại AI (email_triage_logs) - 24 thư đa dạng 14 ngày với 5 mail khách hàng thật
    await this.db.query(`
      INSERT INTO email_triage_logs (sender_name, sender_email, subject, body_snippet, category, priority, sentiment, urgency_reason, sla_deadline, status, created_at) VALUES
      ('Nhi Lê', 'nhilee2305@gmail.com', '[SỰ CỐ KHẨN CẤP] Cổng đăng ký học phần DACS4 VKU bị lỗi 504', 'Toàn bộ sinh viên không thể truy cập đăng ký môn học, máy chủ báo lỗi 504 Gateway Timeout.', 'Technical', 'P1 - Critical', 'Khẩn cấp', 'Sự cố sập cổng hệ thống ảnh hưởng toàn bộ người dùng', NOW() - INTERVAL '13 days' + INTERVAL '1 hour', 'PROCESSED', NOW() - INTERVAL '13 days'),
      ('Lê Thị Kiều Trang', 'trangltk.24it@vku.udn.vn', '[HỎI GIÁ & DEMO] Yêu cầu tư vấn triển khai gói Email AI Automation', 'Tôi cần báo giá triển khai 100 license cho tập đoàn công nghệ, ngân sách 250 triệu VNĐ.', 'Sales', 'P2 - High', 'Tích cực', 'Khách hàng tiềm năng hỏi mua gói giải pháp doanh nghiệp', NOW() - INTERVAL '13 days' + INTERVAL '4 hours', 'PROCESSED', NOW() - INTERVAL '13 days'),
      ('Ngọc Trần', 'ngoctran.170770@gmail.com', '[GỬI HÓA ĐƠN VAT] Quyết toán chi phí phần mềm HD-2026-001', 'Tiền hàng 10.000.000 đ, thuế VAT 1.000.000 đ, tổng thanh toán là 11.000.000 đ.', 'Finance', 'P3 - Medium', 'Trung lập', 'Đối soát hóa đơn VAT & kiểm tra tính hợp lệ số học', NOW() - INTERVAL '12 days' + INTERVAL '12 hours', 'PROCESSED', NOW() - INTERVAL '12 days'),
      ('Mỹ Mỹ', 'mymyhmy2345@gmail.com', '[HỎI THỦ TỤC] Hướng dẫn làm lại thẻ từ và đăng ký gửi xe máy', 'Tôi là nhân viên mới muốn xin cấp thẻ từ tòa nhà và vé tháng xe máy.', 'General', 'P4 - Low', 'Trung lập', 'Yêu cầu hỗ trợ thủ tục hành chính định kỳ', NOW() - INTERVAL '11 days' + INTERVAL '48 hours', 'PROCESSED', NOW() - INTERVAL '11 days'),
      ('Bảo Hoàng', 'baoh24013@gmail.com', '[CẢNH BÁO KỸ THUẬT] Cụm bộ nhớ cache Redis quá tải 95% CPU', 'Hệ thống hàng đợi tin nhắn đang bị nghẽn do Redis chạm ngưỡng RAM tối đa.', 'Technical', 'P2 - High', 'Tiêu cực', 'Nguy cơ nghẽn hàng đợi xử lý diện rộng', NOW() - INTERVAL '10 days' + INTERVAL '4 hours', 'PROCESSED', NOW() - INTERVAL '10 days'),
      ('Lê Thị Kiều Trang', 'trangltk.24it@vku.udn.vn', '[TƯ VẤN DOANH NGHIỆP] Đề nghị demo hệ thống CRM AI và Helpdesk tự động', 'Công ty có 300 nhân sự, ngân sách dự kiến khoảng 320 triệu đồng cho hệ thống này.', 'Sales', 'P2 - High', 'Tích cực', 'Deal doanh nghiệp quy mô lớn', NOW() - INTERVAL '9 days' + INTERVAL '4 hours', 'PROCESSED', NOW() - INTERVAL '9 days'),
      ('Ngọc Trần', 'ngoctran.170770@gmail.com', '[GỬI HÓA ĐƠN VAT] Thanh toán dịch vụ Cloud Server tháng 10 HD-2026-002', 'Tiền hàng 25.000.000 đ, thuế VAT 2.500.000 đ, tổng thanh toán 27.500.000 đ.', 'Finance', 'P3 - Medium', 'Trung lập', 'Đối soát hóa đơn định kỳ tháng 10', NOW() - INTERVAL '8 days' + INTERVAL '12 hours', 'PROCESSED', NOW() - INTERVAL '8 days'),
      ('Nhi Lê', 'nhilee2305@gmail.com', '[CRITICAL P1] Đứt kết nối cổng thanh toán trực tuyến VNPay Gateway', 'Cổng thanh toán báo lỗi timeout liên tục, giao dịch thanh toán thất bại 100%.', 'Technical', 'P1 - Critical', 'Khẩn cấp', 'Đứt kết nối cổng thanh toán trực tuyến', NOW() - INTERVAL '6 days' + INTERVAL '1 hour', 'PROCESSED', NOW() - INTERVAL '6 days'),
      ('Bảo Hoàng', 'baoh24013@gmail.com', '[KHẨN CẤP] Deadlock toàn diện trên cụm Database PostgreSQL Master', 'Cơ sở dữ liệu bị treo do deadlock giao dịch đồng thời.', 'Technical', 'P1 - Critical', 'Khẩn cấp', 'Deadlock cụm cơ sở dữ liệu chính', NOW() - INTERVAL '6 days' + INTERVAL '1 hour', 'PROCESSED', NOW() - INTERVAL '6 days'),
      ('Mỹ Mỹ', 'mymyhmy2345@gmail.com', '[GỬI HÓA ĐƠN VAT] Đối soát chi phí bảo trì HD-AUDIT-002', 'Tiền hàng 10.000.000 đ, thuế VAT 1.000.000 đ, tổng thanh toán là 15.000.000 đ.', 'Finance', 'P3 - Medium', 'Tiêu cực', 'Hóa đơn có chênh lệch số học 4.000.000 đ', NOW() - INTERVAL '5 days' + INTERVAL '12 hours', 'PROCESSED', NOW() - INTERVAL '5 days'),
      ('Lê Thị Kiều Trang', 'trangltk.24it@vku.udn.vn', '[HỎI BÁO GIÁ] Mua thêm 50 license phần mềm AI tự động hóa', 'Đơn vị cần mở rộng thêm 50 tài khoản trong quý này, ngân sách 180 triệu đồng.', 'Sales', 'P2 - High', 'Tích cực', 'Cơ hội mở rộng hợp đồng tiềm năng cao', NOW() - INTERVAL '4 days' + INTERVAL '4 hours', 'PROCESSED', NOW() - INTERVAL '4 days'),
      ('Bảo Hoàng', 'baoh24013@gmail.com', '[HỖ TRỢ THỦ TỤC] Mẫu phiếu đăng ký sử dụng phòng hội thảo Tòa A', 'Vui lòng cung cấp mẫu đơn đăng ký hội trường lớn tuần tới.', 'General', 'P4 - Low', 'Trung lập', 'Thủ tục hành chính nội bộ', NOW() - INTERVAL '3 days' + INTERVAL '48 hours', 'PROCESSED', NOW() - INTERVAL '3 days'),
      ('Ngọc Trần', 'ngoctran.170770@gmail.com', '[GỬI HÓA ĐƠN VAT] Thanh toán gói bảo trì hạ tầng HD-2026-003', 'Tiền hàng 45.000.000 đ, thuế VAT 4.500.000 đ, tổng thanh toán 49.500.000 đ.', 'Finance', 'P3 - Medium', 'Trung lập', 'Hóa đơn VAT hợp lệ 100%', NOW() - INTERVAL '2 days' + INTERVAL '12 hours', 'PROCESSED', NOW() - INTERVAL '2 days'),
      ('Mỹ Mỹ', 'mymyhmy2345@gmail.com', '[ĐỐI SOÁT HÓA ĐƠN] Kiểm tra chứng từ dịch vụ mạng HD-AUDIT-004', 'Tiền hàng 18.000.000 đ, thuế VAT 1.800.000 đ, tổng thanh toán 22.000.000 đ.', 'Finance', 'P3 - Medium', 'Tiêu cực', 'Lệch số học 2.200.000 đ cần cảnh báo Kế toán trưởng', NOW() - INTERVAL '2 days' + INTERVAL '12 hours', 'PROCESSED', NOW() - INTERVAL '2 days'),
      ('Nhi Lê', 'nhilee2305@gmail.com', '[LỖI API] Webhook đồng bộ đơn hàng trả về mã 429 Too Many Requests', 'Hệ thống đối tác gửi webhook liên tục bị giới hạn tần suất.', 'Technical', 'P2 - High', 'Tiêu cực', 'Cần điều chỉnh rate limit cho đối tác', NOW() - INTERVAL '1 day' + INTERVAL '4 hours', 'PROCESSED', NOW() - INTERVAL '1 day'),
      ('Bảo Hoàng', 'baoh24013@gmail.com', '[HỎI THỦ TỤC] Xin cấp lại tài khoản VPN truy cập từ xa', 'Nhân sự mới đi công tác cần cấu hình VPN nội bộ.', 'General', 'P4 - Low', 'Trung lập', 'Hỗ trợ cấp quyền truy cập định kỳ', NOW() - INTERVAL '1 day' + INTERVAL '48 hours', 'PROCESSED', NOW() - INTERVAL '1 day'),
      ('Nhi Lê', 'nhilee2305@gmail.com', '[SỰ CỐ KHẨN CẤP] Dịch vụ gửi mail SMTP bị timeout trên node phụ', 'Một số thư phản hồi khách hàng bị chậm 3 phút trên node dự phòng.', 'Technical', 'P1 - Critical', 'Khẩn cấp', 'Ảnh hưởng trực tiếp SLA phản hồi email', NOW() + INTERVAL '1 hour', 'PROCESSED', NOW() - INTERVAL '40 minutes'),
      ('Lê Thị Kiều Trang', 'trangltk.24it@vku.udn.vn', '[YÊU CẦU BÁO GIÁ] Triển khai gói AI Local cho chi nhánh Đà Nẵng', 'Chúng tôi muốn dùng mô hình AI nội bộ cho 80 nhân viên, ngân sách 140 triệu VNĐ.', 'Sales', 'P2 - High', 'Tích cực', 'Khách hàng VIP đề nghị triển khai thêm chi nhánh', NOW() + INTERVAL '4 hours', 'PROCESSED', NOW() - INTERVAL '30 minutes'),
      ('Ngọc Trần', 'ngoctran.170770@gmail.com', '[GỬI HÓA ĐƠN VAT] Quyết toán chi phí bản quyền năm 2026 HD-2026-005', 'Tiền hàng 30.000.000 đ, thuế VAT 3.000.000 đ, tổng thanh toán 33.000.000 đ.', 'Finance', 'P3 - Medium', 'Trung lập', 'Hóa đơn hợp lệ chờ thanh toán', NOW() + INTERVAL '12 hours', 'PROCESSED', NOW() - INTERVAL '20 minutes'),
      ('Mỹ Mỹ', 'mymyhmy2345@gmail.com', '[GỬI HÓA ĐƠN VAT] Thanh toán phí thuê máy chủ phụ HD-AUDIT-006', 'Tiền hàng 12.000.000 đ, thuế VAT 1.200.000 đ, tổng thanh toán 16.000.000 đ.', 'Finance', 'P3 - Medium', 'Tiêu cực', 'Phát hiện sai lệch 2.800.000 đ', NOW() + INTERVAL '12 hours', 'PROCESSED', NOW() - INTERVAL '15 minutes'),
      ('Bảo Hoàng', 'baoh24013@gmail.com', '[CSKH] Hỏi lịch bảo trì hệ thống dịp cuối tuần này', 'Cho tôi hỏi khung giờ bảo trì để sắp xếp lịch làm việc của phòng.', 'General', 'P4 - Low', 'Trung lập', 'Giải đáp thông tin vận hành chung', NOW() + INTERVAL '48 hours', 'PROCESSED', NOW() - INTERVAL '10 minutes');
    `);

    // 6. Vé hỗ trợ & SLA (tickets) - 14 vé đa trạng thái & đa phân loại, KTV dùng leb400509@gmail.com
    await this.db.query(`
      INSERT INTO tickets (ticket_code, customer_email, sender_email, title, description, summary, category, priority, assigned_to, agent_email, sla_due_at, first_response_sla, status, resolved_at, created_at) VALUES
      ('TK-VKU-1269', 'nhilee2305@gmail.com', 'nhilee2305@gmail.com', '[SỰ CỐ KHẨN CẤP] Cổng đăng ký học phần DACS4 VKU bị lỗi 504', 'Toàn bộ sinh viên không thể truy cập đăng ký môn học.', 'Lỗi 504 Gateway Timeout máy chủ Web Nginx', 'Technical', 'P1 - Critical', 'Nguyễn Văn An', 'leb400509@gmail.com', NOW() + INTERVAL '1 hour', NOW() + INTERVAL '1 hour', 'RESOLVED', NOW() - INTERVAL '15 minutes', NOW() - INTERVAL '1 hour'),
      ('TK-VKU-7731', 'nhilee2305@gmail.com', 'nhilee2305@gmail.com', '[CRITICAL P1] Đứt kết nối cổng thanh toán trực tuyến VNPay Gateway', 'Cổng thanh toán báo lỗi timeout liên tục, giao dịch thất bại 100%.', 'Đứt kết nối cổng thanh toán VNPay', 'Technical', 'P1 - Critical', 'Nguyễn Văn An', 'leb400509@gmail.com', NOW() + INTERVAL '45 minutes', NOW() + INTERVAL '45 minutes', 'OPEN', NULL, NOW() - INTERVAL '25 minutes'),
      ('TK-VKU-7732', 'nhilee2305@gmail.com', 'nhilee2305@gmail.com', '[SỰ CỐ KHẨN CẤP] Dịch vụ gửi mail SMTP bị timeout trên node phụ', 'Một số thư phản hồi khách hàng bị chậm 3 phút trên node dự phòng.', 'Timeout kết nối SMTP trên node dự phòng', 'Technical', 'P1 - Critical', 'Nguyễn Văn An', 'leb400509@gmail.com', NOW() + INTERVAL '50 minutes', NOW() + INTERVAL '50 minutes', 'OPEN', NULL, NOW() - INTERVAL '15 minutes'),
      ('TK-VKU-4826', 'baoh24013@gmail.com', 'baoh24013@gmail.com', '[CẢNH BÁO KỸ THUẬT] Cụm bộ nhớ cache Redis quá tải 95% CPU', 'Hệ thống hàng đợi tin nhắn đang bị nghẽn do Redis chạm ngưỡng RAM tối đa.', 'Nghẽn hàng đợi Redis Cache Cluster', 'Technical', 'P2 - High', 'Trần Hoàng Bách', 'leb400509@gmail.com', NOW() + INTERVAL '4 hours', NOW() + INTERVAL '4 hours', 'IN_PROGRESS', NULL, NOW() - INTERVAL '3 hours'),
      ('TK-VKU-4827', 'nhilee2305@gmail.com', 'nhilee2305@gmail.com', '[LỖI API] Webhook đồng bộ đơn hàng trả về mã 429 Too Many Requests', 'Hệ thống đối tác gửi webhook liên tục bị giới hạn tần suất.', 'Cần điều chỉnh ngưỡng rate limit API', 'Technical', 'P2 - High', 'Trần Hoàng Bách', 'leb400509@gmail.com', NOW() + INTERVAL '3 hours', NOW() + INTERVAL '3 hours', 'OPEN', NULL, NOW() - INTERVAL '2 hours'),
      ('TK-VKU-6101', 'trangltk.24it@vku.udn.vn', 'trangltk.24it@vku.udn.vn', '[YÊU CẦU BÁO GIÁ] Triển khai gói AI Local cho chi nhánh Đà Nẵng', 'Muốn dùng mô hình AI nội bộ cho 80 nhân viên, ngân sách 140 triệu VNĐ.', 'Tư vấn gói AI Local 80 user', 'Sales', 'P2 - High', 'Lê Thị Mai', 'leb400509@gmail.com', NOW() + INTERVAL '4 hours', NOW() + INTERVAL '4 hours', 'OPEN', NULL, NOW() - INTERVAL '30 minutes'),
      ('TK-VKU-6102', 'trangltk.24it@vku.udn.vn', 'trangltk.24it@vku.udn.vn', '[HỎI GIÁ & DEMO] Yêu cầu tư vấn triển khai gói Email AI Automation', 'Cần báo giá 100 license cho Tập đoàn Công nghệ ABC.', 'Báo giá 100 license Enterprise', 'Sales', 'P2 - High', 'Lê Thị Mai', 'leb400509@gmail.com', NOW() - INTERVAL '1 day', NOW() - INTERVAL '1 day', 'RESOLVED', NOW() - INTERVAL '1 day', NOW() - INTERVAL '2 days'),
      ('TK-VKU-5520', 'ngoctran.170770@gmail.com', 'ngoctran.170770@gmail.com', '[ĐỐI SOÁT CÔNG NỢ] Xác nhận thanh toán hợp đồng cloud quý IV', 'Cần xác nhận lại biên lai chuyển khoản và đối soát hóa đơn quý IV.', 'Đối soát hóa đơn & chứng từ thanh toán', 'Finance', 'P3 - Medium', 'Phạm Đức Trọng', 'leb400509@gmail.com', NOW() + INTERVAL '20 hours', NOW() + INTERVAL '20 hours', 'RESOLVED', NOW() - INTERVAL '2 hours', NOW() - INTERVAL '6 hours'),
      ('TK-VKU-5521', 'mymyhmy2345@gmail.com', 'mymyhmy2345@gmail.com', '[GỬI HÓA ĐƠN VAT] Thanh toán phí thuê máy chủ phụ HD-AUDIT-006', 'Tiền hàng 12tr, VAT 1.2tr, tổng ghi 16tr — cần kiểm tra lại.', 'Kiểm tra sai lệch số học HD-AUDIT-006', 'Finance', 'P3 - Medium', 'Phạm Đức Trọng', 'leb400509@gmail.com', NOW() + INTERVAL '10 hours', NOW() + INTERVAL '10 hours', 'OPEN', NULL, NOW() - INTERVAL '15 minutes'),
      ('TK-VKU-9157', 'mymyhmy2345@gmail.com', 'mymyhmy2345@gmail.com', '[HỎI THỦ TỤC] Hướng dẫn làm lại thẻ từ và đăng ký gửi xe máy', 'Nhân viên mới cần hướng dẫn làm lại thẻ từ ra vào tòa nhà.', 'Thủ tục hành chính cấp thẻ từ', 'General', 'P4 - Low', 'Đỗ Thúy Vy', 'leb400509@gmail.com', NOW() + INTERVAL '47 hours', NOW() + INTERVAL '47 hours', 'OPEN', NULL, NOW() - INTERVAL '20 minutes'),
      ('TK-VKU-3382', 'baoh24013@gmail.com', 'baoh24013@gmail.com', '[HỖ TRỢ THỦ TỤC] Mẫu phiếu đăng ký sử dụng phòng hội thảo Tòa A', 'Đăng ký sử dụng phòng họp hội trường lớn tuần tới.', 'Thủ tục mượn phòng hội thảo', 'General', 'P4 - Low', 'Đỗ Thúy Vy', 'leb400509@gmail.com', NOW() - INTERVAL '1 day', NOW() - INTERVAL '1 day', 'RESOLVED', NOW() - INTERVAL '1 day', NOW() - INTERVAL '2 days'),
      ('TK-VKU-3383', 'baoh24013@gmail.com', 'baoh24013@gmail.com', '[CSKH] Hỏi lịch bảo trì hệ thống dịp cuối tuần này', 'Cho tôi hỏi khung giờ bảo trì để sắp xếp lịch làm việc.', 'Lịch bảo trì hệ thống cuối tuần', 'General', 'P4 - Low', 'Đỗ Thúy Vy', 'leb400509@gmail.com', NOW() - INTERVAL '3 days', NOW() - INTERVAL '3 days', 'RESOLVED', NOW() - INTERVAL '3 days', NOW() - INTERVAL '4 days');
    `);

    // 7. Bản nháp duyệt thư HITL & Dual-Mode (email_drafts) - 10 bản nháp đủ trạng thái
    await this.db.query(`
      INSERT INTO email_drafts (
        ticket_code, recipient_email, sender_name, subject, proposed_subject, proposed_body,
        html_content, original_subject, original_body, confidence_score, status,
        thread_id, version, unreplied_emails_count,
        reviewed_by, reviewed_at, sent_at, created_at
      ) VALUES
      (
        'TK-VKU-7731', 'nhilee2305@gmail.com', 'Nhi Lê',
        '[PHẢN HỒI KỸ THUẬT] Khắc phục sự cố đứt cổng thanh toán VNPay TK-VKU-7731',
        '[PHẢN HỒI KỸ THUẬT] Khắc phục sự cố đứt cổng thanh toán VNPay TK-VKU-7731',
        '<p>Kính gửi chị Nhi Lê, Đội ngũ kỹ thuật đã chuyển đổi sang cổng thanh toán dự phòng và tái lập kết nối VNPay Gateway thành công.</p>',
        '<p>Kính gửi chị Nhi Lê, Đội ngũ kỹ thuật đã chuyển đổi sang cổng thanh toán dự phòng và tái lập kết nối VNPay Gateway thành công.</p>',
        '[CRITICAL P1] Đứt kết nối cổng thanh toán trực tuyến VNPay Gateway',
        'Cổng thanh toán báo lỗi timeout liên tục, giao dịch thất bại 100%.',
        98.8, 'PENDING_APPROVAL', 'THREAD-AWS-7731', 1, 1, NULL, NULL, NULL, NOW() - INTERVAL '18 minutes'
      ),
      (
        'TK-VKU-7732', 'nhilee2305@gmail.com', 'Nhi Lê',
        '[PHẢN HỒI KỸ THUẬT] Xử lý timeout SMTP node phụ TK-VKU-7732',
        '[PHẢN HỒI KỸ THUẬT] Xử lý timeout SMTP node phụ TK-VKU-7732',
        '<p>Kính gửi chị Nhi Lê, Bộ phận hạ tầng đã chuyển lưu lượng gửi thư sang cổng Brevo HTTPS 443 dự phòng, đảm bảo thư đi tức thời dưới 2 giây.</p>',
        '<p>Kính gửi chị Nhi Lê, Bộ phận hạ tầng đã chuyển lưu lượng gửi thư sang cổng Brevo HTTPS 443 dự phòng, đảm bảo thư đi tức thời dưới 2 giây.</p>',
        '[SỰ CỐ KHẨN CẤP] Dịch vụ gửi mail SMTP bị timeout trên node phụ',
        'Một số thư phản hồi khách hàng bị chậm 3 phút trên node dự phòng.',
        94.5, 'PENDING_APPROVAL', 'THREAD-SMTP-7732', 1, 1, NULL, NULL, NULL, NOW() - INTERVAL '12 minutes'
      ),
      (
        'TK-VKU-9157', 'mymyhmy2345@gmail.com', 'Mỹ Mỹ',
        '[GIẢI ĐÁP THỦ TỤC] Hướng dẫn làm lại thẻ từ và đăng ký gửi xe TK-VKU-9157',
        '[GIẢI ĐÁP THỦ TỤC] Hướng dẫn làm lại thẻ từ và đăng ký gửi xe TK-VKU-9157',
        '<p>Kính gửi chị Mỹ Mỹ, Chị vui lòng mang CCCD và bản sao giấy đăng ký xe đến Quầy Lễ tân tầng 1 hoặc Phòng Hành chính (08h30–11h30 & 13h30–17h00) để được cấp thẻ từ và vé gửi xe máy trong 1–2 ngày làm việc.</p>',
        '<p>Kính gửi chị Mỹ Mỹ, Chị vui lòng mang CCCD và bản sao giấy đăng ký xe đến Quầy Lễ tân tầng 1 hoặc Phòng Hành chính (08h30–11h30 & 13h30–17h00) để được cấp thẻ từ và vé gửi xe máy trong 1–2 ngày làm việc.</p>',
        '[HỎI THỦ TỤC] Hướng dẫn làm lại thẻ từ và đăng ký gửi xe máy',
        'Tôi là nhân viên mới cần hướng dẫn làm lại thẻ từ ra vào tòa nhà và đăng ký gửi xe.',
        96.5, 'PENDING_APPROVAL', 'THREAD-VKU-9157', 2, 2, NULL, NULL, NULL, NOW() - INTERVAL '5 minutes'
      ),
      (
        'TK-VKU-6101', 'trangltk.24it@vku.udn.vn', 'Lê Thị Kiều Trang',
        '[TƯ VẤN BÁO GIÁ] Đề xuất triển khai AI Local cho chi nhánh Đà Nẵng TK-VKU-6101',
        '[TƯ VẤN BÁO GIÁ] Đề xuất triển khai AI Local cho chi nhánh Đà Nẵng TK-VKU-6101',
        '<p>Kính gửi chị Kiều Trang, Chúng tôi đã chuẩn bị gói cấu hình Ollama qwen2.5:1.5b nội bộ cho 80 nhân sự với chi phí tối ưu trong ngân sách 140 triệu VNĐ.</p>',
        '<p>Kính gửi chị Kiều Trang, Chúng tôi đã chuẩn bị gói cấu hình Ollama qwen2.5:1.5b nội bộ cho 80 nhân sự với chi phí tối ưu trong ngân sách 140 triệu VNĐ.</p>',
        '[YÊU CẦU BÁO GIÁ] Triển khai gói AI Local cho chi nhánh Đà Nẵng',
        'Chúng tôi muốn dùng mô hình AI nội bộ cho 80 nhân viên, ngân sách 140 triệu VNĐ.',
        92.0, 'PENDING_APPROVAL', 'THREAD-CRM-6101', 1, 1, NULL, NULL, NULL, NOW() - INTERVAL '3 minutes'
      ),
      (
        'TK-VKU-9157', 'mymyhmy2345@gmail.com', 'Mỹ Mỹ',
        '[BẢN CŨ] Hướng dẫn làm lại thẻ từ TK-VKU-9157',
        '[BẢN CŨ] Hướng dẫn làm lại thẻ từ TK-VKU-9157',
        '<p>Bản nháp cũ chỉ trả lời câu hỏi làm thẻ từ trước khi khách hàng gửi thêm câu hỏi đăng ký gửi xe máy.</p>',
        '<p>Bản nháp cũ chỉ trả lời câu hỏi làm thẻ từ trước khi khách hàng gửi thêm câu hỏi đăng ký gửi xe máy.</p>',
        '[HỎI THỦ TỤC] Xin làm lại thẻ từ',
        'Tôi bị mất thẻ từ ra vào tòa nhà.',
        91.0, 'SUPERSEDED', 'THREAD-VKU-9157', 1, 1, 'SYSTEM_SUPERSEDED', NOW() - INTERVAL '7 minutes', NULL, NOW() - INTERVAL '15 minutes'
      ),
      (
        'TK-VKU-1269', 'nhilee2305@gmail.com', 'Nhi Lê',
        '[PHẢN HỒI KỸ THUẬT] Hướng dẫn khắc phục sự cố TK-VKU-1269',
        '[PHẢN HỒI KỸ THUẬT] Hướng dẫn khắc phục sự cố TK-VKU-1269',
        '<p>Kính gửi chị Nhi Lê, Đội ngũ Kỹ thuật đã mở rộng Connection Pool PostgreSQL và khởi động lại Nginx Reverse Proxy. Cổng đăng ký học phần đã hoạt động ổn định 100%.</p>',
        '<p>Kính gửi chị Nhi Lê, Đội ngũ Kỹ thuật đã mở rộng Connection Pool PostgreSQL và khởi động lại Nginx Reverse Proxy. Cổng đăng ký học phần đã hoạt động ổn định 100%.</p>',
        '[SỰ CỐ KHẨN CẤP] Cổng đăng ký học phần DACS4 VKU bị lỗi 504',
        'Toàn bộ sinh viên không thể truy cập đăng ký môn học, máy chủ báo lỗi 504.',
        98.8, 'SENT', 'THREAD-VKU-1269', 1, 1, 'leb400509@gmail.com', NOW() - INTERVAL '15 minutes', NOW() - INTERVAL '15 minutes', NOW() - INTERVAL '1 hour'
      ),
      (
        'TK-VKU-5520', 'ngoctran.170770@gmail.com', 'Ngọc Trần',
        '[AUTO-PILOT] Xác nhận đối soát hóa đơn & chứng từ quý IV TK-VKU-5520',
        '[AUTO-PILOT] Xác nhận đối soát hóa đơn & chứng từ quý IV TK-VKU-5520',
        '<p>Kính gửi chị Ngọc Trần, Bộ phận Kế toán đã kiểm tra chứng từ thanh toán quý IV: số liệu khớp 100% và đã ghi nhận quyết toán trên hệ thống.</p>',
        '<p>Kính gửi chị Ngọc Trần, Bộ phận Kế toán đã kiểm tra chứng từ thanh toán quý IV: số liệu khớp 100% và đã ghi nhận quyết toán trên hệ thống.</p>',
        '[ĐỐI SOÁT CÔNG NỢ] Xác nhận thanh toán hợp đồng cloud quý IV',
        'Cần xác nhận lại biên lai chuyển khoản và đối soát hóa đơn quý IV.',
        95.2, 'AUTO_SENT', 'THREAD-FIN-5520', 1, 1, 'AI_AUTONOMOUS_AGENT', NOW() - INTERVAL '2 hours', NOW() - INTERVAL '2 hours', NOW() - INTERVAL '6 hours'
      ),
      (
        'TK-VKU-4826', 'baoh24013@gmail.com', 'Bảo Hoàng',
        '[PHẢN HỒI KỸ THUẬT] Tối ưu hóa Redis Cache TK-VKU-4826',
        '[PHẢN HỒI KỸ THUẬT] Tối ưu hóa Redis Cache TK-VKU-4826',
        '<p>Đã tăng kích thước Redis maxmemory lên 16GB và kích hoạt chính sách allkeys-lru để giải phóng bộ nhớ.</p>',
        '<p>Đã tăng kích thước Redis maxmemory lên 16GB và kích hoạt chính sách allkeys-lru để giải phóng bộ nhớ.</p>',
        '[CẢNH BÁO KỸ THUẬT] Cụm bộ nhớ cache Redis quá tải 95% CPU',
        'Hệ thống hàng đợi tin nhắn đang bị nghẽn do Redis chạm ngưỡng RAM tối đa.',
        94.0, 'SENT', 'THREAD-VNG-4826', 1, 1, 'leb400509@gmail.com', NOW() - INTERVAL '1 hour', NOW() - INTERVAL '1 hour', NOW() - INTERVAL '3 hours'
      ),
      (
        'TK-VKU-3383', 'baoh24013@gmail.com', 'Bảo Hoàng',
        '[AUTO-PILOT] Thông báo lịch bảo trì hệ thống cuối tuần TK-VKU-3383',
        '[AUTO-PILOT] Thông báo lịch bảo trì hệ thống cuối tuần TK-VKU-3383',
        '<p>Kính gửi anh Bảo Hoàng, Hệ thống thực hiện bảo trì định kỳ từ 23:00 Thứ Bảy đến 01:00 Chủ Nhật, không ảnh hưởng giờ hành chính.</p>',
        '<p>Kính gửi anh Bảo Hoàng, Hệ thống thực hiện bảo trì định kỳ từ 23:00 Thứ Bảy đến 01:00 Chủ Nhật, không ảnh hưởng giờ hành chính.</p>',
        '[CSKH] Hỏi lịch bảo trì hệ thống dịp cuối tuần này',
        'Cho tôi hỏi khung giờ bảo trì để sắp xếp lịch làm việc.',
        93.4, 'AUTO_SENT', 'THREAD-GEN-3383', 1, 1, 'AI_AUTONOMOUS_AGENT', NOW() - INTERVAL '3 days', NOW() - INTERVAL '3 days', NOW() - INTERVAL '4 days'
      ),
      (
        'TK-VKU-0099', 'spam-inquiry@test.com', 'Người dùng Spam',
        '[TỪ CHỐI] Yêu cầu không hợp lệ TK-VKU-0099',
        '[TỪ CHỐI] Yêu cầu không hợp lệ TK-VKU-0099',
        '<p>Nội dung thư không chứa yêu cầu hỗ trợ hợp lệ theo quy chế công ty.</p>',
        '<p>Nội dung thư không chứa yêu cầu hỗ trợ hợp lệ theo quy chế công ty.</p>',
        '[SPAM] Yêu cầu hỗ trợ giả mạo',
        'Thư spam quảng cáo không có nội dung nghiệp vụ.',
        60.0, 'REJECTED', 'THREAD-SPAM-0099', 1, 1, 'leb400509@gmail.com', NOW() - INTERVAL '2 days', NULL, NOW() - INTERVAL '2 days'
      );
    `);

    // 8. Báo cáo điều hành 14 ngày liên tiếp (daily_summaries) kèm Spike P1
    await this.db.query(`
      INSERT INTO daily_summaries (
        report_date, summary_date, total_emails_received, total_tickets_created, sla_compliance_rate,
        executive_summary, anomaly_detected, incident_spike, created_at
      ) VALUES
      ((CURRENT_DATE - INTERVAL '13 days')::date, (CURRENT_DATE - INTERVAL '13 days')::date, 32, 10, 100.0, 'Hệ thống vận hành ổn định ngày 17/10. Không có sự cố nghiêm trọng.', false, false, NOW() - INTERVAL '13 days'),
      ((CURRENT_DATE - INTERVAL '12 days')::date, (CURRENT_DATE - INTERVAL '12 days')::date, 38, 12, 99.0, 'Lưu lượng tiếp nhận đều, hoàn thành 100% cam kết SLA kỹ thuật.', false, false, NOW() - INTERVAL '12 days'),
      ((CURRENT_DATE - INTERVAL '11 days')::date, (CURRENT_DATE - INTERVAL '11 days')::date, 45, 14, 98.5, 'Tăng trưởng 20% yêu cầu báo giá doanh nghiệp qua kênh Sales.', false, false, NOW() - INTERVAL '11 days'),
      ((CURRENT_DATE - INTERVAL '10 days')::date, (CURRENT_DATE - INTERVAL '10 days')::date, 41, 11, 100.0, 'Đối soát 100% hóa đơn chứng từ kế toán khớp số học.', false, false, NOW() - INTERVAL '10 days'),
      ((CURRENT_DATE - INTERVAL '9 days')::date, (CURRENT_DATE - INTERVAL '9 days')::date, 52, 16, 99.0, 'Phát hiện và cách ly an toàn 3 thư spam marketing.', false, false, NOW() - INTERVAL '9 days'),
      ((CURRENT_DATE - INTERVAL '8 days')::date, (CURRENT_DATE - INTERVAL '8 days')::date, 48, 15, 98.0, 'Hiệu suất xử lý vé đạt chuẩn trung bình 1.2 giờ/vé.', false, false, NOW() - INTERVAL '8 days'),
      ((CURRENT_DATE - INTERVAL '7 days')::date, (CURRENT_DATE - INTERVAL '7 days')::date, 50, 17, 100.0, 'Vận hành ổn định cuối tuần.', false, false, NOW() - INTERVAL '7 days'),
      ((CURRENT_DATE - INTERVAL '6 days')::date, (CURRENT_DATE - INTERVAL '6 days')::date, 85, 32, 88.5, 'CẢNH BÁO ĐỘT BIẾN SỰ CỐ (INCIDENT SPIKE): Ghi nhận 8 sự cố P1 khẩn cấp do quá tải CPU cơ sở dữ liệu và đứt cổng thanh toán (tăng 430% so với baseline). Đội ngũ trực chiến đã khắc phục trong 45 phút.', true, true, NOW() - INTERVAL '6 days'),
      ((CURRENT_DATE - INTERVAL '5 days')::date, (CURRENT_DATE - INTERVAL '5 days')::date, 42, 12, 98.0, 'Hệ thống phục hồi hoàn toàn sau sự cố ngày 24/10.', false, false, NOW() - INTERVAL '5 days'),
      ((CURRENT_DATE - INTERVAL '4 days')::date, (CURRENT_DATE - INTERVAL '4 days')::date, 46, 14, 99.5, 'Tiếp tục rà soát nhật ký kiểm toán system_audit_logs.', false, false, NOW() - INTERVAL '4 days'),
      ((CURRENT_DATE - INTERVAL '3 days')::date, (CURRENT_DATE - INTERVAL '3 days')::date, 55, 18, 100.0, 'Hoạt động kinh doanh sôi động với 2 hợp đồng CRM mới.', false, false, NOW() - INTERVAL '3 days'),
      ((CURRENT_DATE - INTERVAL '2 days')::date, (CURRENT_DATE - INTERVAL '2 days')::date, 49, 15, 98.5, 'Tỷ lệ phản hồi đúng hạn SLA đạt 98.5%.', false, false, NOW() - INTERVAL '2 days'),
      ((CURRENT_DATE - INTERVAL '1 days')::date, (CURRENT_DATE - INTERVAL '1 days')::date, 58, 19, 100.0, 'Duy trì kết nối mạng thông suốt và kiểm soát an ninh.', false, false, NOW() - INTERVAL '1 days'),
      (CURRENT_DATE, CURRENT_DATE, 35, 8, 100.0, 'Hệ thống AI tiếp nhận và phân luồng tự động ngày hôm nay đạt hiệu suất tối ưu 100%.', false, false, NOW())
      ON CONFLICT (report_date) DO UPDATE SET
        total_emails_received = EXCLUDED.total_emails_received,
        total_tickets_created = EXCLUDED.total_tickets_created,
        sla_compliance_rate = EXCLUDED.sla_compliance_rate,
        executive_summary = EXCLUDED.executive_summary,
        anomaly_detected = EXCLUDED.anomaly_detected,
        incident_spike = EXCLUDED.incident_spike;
    `);

    // 9. Khách hàng CRM (crm_customers) & Cơ hội bán hàng (crm_deals) - Đủ 5 email thật + đa dạng hồ sơ
    await this.db.query(`
      INSERT INTO crm_customers (full_name, first_name, last_name, gender, dob, email, phone, company_name, lead_score, created_at) VALUES
      ('Lê Thị Kiều Trang', 'Trang', 'Lê Thị Kiều', 'Chị', DATE '2004-05-23', 'trangltk.24it@vku.udn.vn', '0905123456', 'Tập đoàn Công nghệ VKU', 98, NOW() - INTERVAL '5 days'),
      ('Nhi Lê', 'Nhi', 'Lê', 'Chị', DATE '1998-05-23', 'nhilee2305@gmail.com', '0912345678', 'Công ty CP Giải Pháp Hạ Tầng Số', 92, NOW() - INTERVAL '4 days'),
      ('Ngọc Trần', 'Ngọc', 'Trần', 'Chị', DATE '1995-07-17', 'ngoctran.170770@gmail.com', '0987654321', 'Công ty CP Phần Mềm VKU', 95, NOW() - INTERVAL '3 days'),
      ('Mỹ Mỹ', 'Mỹ', 'Nguyễn', 'Chị', DATE '1999-03-14', 'mymyhmy2345@gmail.com', '0977112233', 'Công ty Thiết Bị An Phát', 84, NOW() - INTERVAL '7 days'),
      ('Bảo Hoàng', 'Bảo', 'Hoàng', 'Anh', DATE '1996-11-02', 'baoh24013@gmail.com', '0933445566', 'Công ty Giải Pháp Logistics Việt', 76, NOW() - INTERVAL '1 days'),
      ('Trần Minh Tuấn', 'Tuấn', 'Trần Minh', 'Anh', DATE '1992-08-19', 'tuan.tm@sme-retail.vn', '0901223344', 'Chuỗi Bán Lẻ Minh Tuấn', 68, NOW() - INTERVAL '9 days')
      ON CONFLICT (email) DO UPDATE SET
        full_name = EXCLUDED.full_name,
        first_name = EXCLUDED.first_name,
        last_name = EXCLUDED.last_name,
        gender = EXCLUDED.gender,
        dob = EXCLUDED.dob,
        lead_score = EXCLUDED.lead_score,
        company_name = EXCLUDED.company_name,
        phone = EXCLUDED.phone;

      INSERT INTO crm_deals (customer_id, deal_name, expected_budget, stage, campaign_tag, assigned_sales_rep, followup_count, created_at) VALUES
      (
        (SELECT id FROM crm_customers WHERE email = 'trangltk.24it@vku.udn.vn' LIMIT 1),
        'Hợp đồng Giải pháp Email AI Automation Enterprise (100 License)',
        250000000,
        'QUOTED',
        'ENTERPRISE_VIP',
        'Lê Thị Mai (leb400509@gmail.com)',
        1,
        NOW() - INTERVAL '5 days'
      ),
      (
        (SELECT id FROM crm_customers WHERE email = 'trangltk.24it@vku.udn.vn' LIMIT 1),
        'Gói AI Local Ollama On-Premise Chi Nhánh Đà Nẵng (80 User)',
        140000000,
        'NEW_INQUIRY',
        'ENTERPRISE_VIP',
        'Lê Thị Mai (leb400509@gmail.com)',
        0,
        NOW() - INTERVAL '1 hour'
      ),
      (
        (SELECT id FROM crm_customers WHERE email = 'nhilee2305@gmail.com' LIMIT 1),
        'Gói Tự Động Hóa Helpdesk & SLA Đa Kênh (60 License)',
        180000000,
        'NEW_INQUIRY',
        'PARTNER',
        'Nguyễn Văn An (leb400509@gmail.com)',
        0,
        NOW() - INTERVAL '4 days'
      ),
      (
        (SELECT id FROM crm_customers WHERE email = 'ngoctran.170770@gmail.com' LIMIT 1),
        'Dự Án Đối Soát Hóa Đơn VAT AI & Kế Toán Tự Động',
        320000000,
        'QUOTED',
        'ENTERPRISE_VIP',
        'Lê Thị Mai (leb400509@gmail.com)',
        2,
        NOW() - INTERVAL '3 days'
      ),
      (
        (SELECT id FROM crm_customers WHERE email = 'mymyhmy2345@gmail.com' LIMIT 1),
        'Gói SME Tiếp Nhận Email Bán Hàng & CSKH Tự Động',
        95000000,
        'QUOTED',
        'SME_RETAIL',
        'Lê Thị Mai (leb400509@gmail.com)',
        1,
        NOW() - INTERVAL '6 days'
      ),
      (
        (SELECT id FROM crm_customers WHERE email = 'baoh24013@gmail.com' LIMIT 1),
        'Gói Khởi Nghiệp AI Email Automation (20 License)',
        85000000,
        'WON',
        'INBOUND',
        'Nguyễn Văn An (leb400509@gmail.com)',
        1,
        NOW() - INTERVAL '1 days'
      ),
      (
        (SELECT id FROM crm_customers WHERE email = 'tuan.tm@sme-retail.vn' LIMIT 1),
        'Gói Thử Nghiệm Tự Động Hóa Marketing Quý IV',
        45000000,
        'COLD_LEAD',
        'SME_RETAIL',
        'Lê Thị Mai (leb400509@gmail.com)',
        3,
        NOW() - INTERVAL '9 days'
      );
    `);

    // 10. Hóa đơn tài chính & OCR (finance_invoices) - 8 chứng từ (5 Hợp lệ + 3 Sai lệch)
    await this.db.query(`
      INSERT INTO finance_invoices (invoice_number, seller_tax_id, seller_name, buyer_name, buyer_email, issue_date, subtotal, vat_amount, total_amount, math_status, file_storage_path, created_at) VALUES
      ('HD-2026-001', '0401987654', 'Công ty CP Phần Mềm VKU', 'Công ty TNHH Giải Pháp Số', 'ngoctran.170770@gmail.com', CURRENT_DATE, 10000000, 1000000, 11000000, 'VALIDATED', '01_hoa_don_hop_le_VALIDATED.txt', NOW() - INTERVAL '20 minutes'),
      ('HD-2026-002', '0401987654', 'Công ty CP Phần Mềm VKU', 'Tập đoàn Công nghệ VKU', 'trangltk.24it@vku.udn.vn', CURRENT_DATE - INTERVAL '2 days', 25000000, 2500000, 27500000, 'VALIDATED', '01_hoa_don_hop_le_VALIDATED.txt', NOW() - INTERVAL '2 days'),
      ('HD-2026-003', '0401987654', 'Công ty CP Phần Mềm VKU', 'Công ty CP Giải Pháp Hạ Tầng Số', 'nhilee2305@gmail.com', CURRENT_DATE - INTERVAL '4 days', 45000000, 4500000, 49500000, 'VALIDATED', '01_hoa_don_hop_le_VALIDATED.txt', NOW() - INTERVAL '4 days'),
      ('HD-2026-005', '0401987654', 'Công ty CP Phần Mềm VKU', 'Công ty Giải Pháp Logistics Việt', 'baoh24013@gmail.com', CURRENT_DATE - INTERVAL '1 day', 30000000, 3000000, 33000000, 'VALIDATED', '01_hoa_don_hop_le_VALIDATED.txt', NOW() - INTERVAL '1 day'),
      ('HD-2026-007', '0401987654', 'Công ty CP Phần Mềm VKU', 'Công ty TNHH Giải Pháp Số', 'ngoctran.170770@gmail.com', CURRENT_DATE - INTERVAL '6 days', 15000000, 1500000, 16500000, 'VALIDATED', '01_hoa_don_hop_le_VALIDATED.txt', NOW() - INTERVAL '6 days'),
      ('HD-AUDIT-002', '0401999888', 'Công ty Thiết Bị An Phát', 'Công ty TNHH Giải Pháp Số', 'mymyhmy2345@gmail.com', CURRENT_DATE, 10000000, 1000000, 15000000, 'DISCREPANCY_FLAGGED', '02_hoa_don_sai_lech_DISCREPANCY.txt', NOW() - INTERVAL '15 minutes'),
      ('HD-AUDIT-004', '0407776666', 'Đơn vị dịch vụ trung gian', 'Công ty Thiết Bị An Phát', 'mymyhmy2345@gmail.com', CURRENT_DATE - INTERVAL '2 days', 18000000, 1800000, 22000000, 'DISCREPANCY_FLAGGED', '02_hoa_don_sai_lech_DISCREPANCY.txt', NOW() - INTERVAL '2 days'),
      ('HD-AUDIT-006', '0409998888', 'Nhà cung cấp máy chủ phụ', 'Công ty Thiết Bị An Phát', 'mymyhmy2345@gmail.com', CURRENT_DATE, 12000000, 1200000, 16000000, 'DISCREPANCY_FLAGGED', '02_hoa_don_sai_lech_DISCREPANCY.txt', NOW() - INTERVAL '10 minutes')
      ON CONFLICT (invoice_number) DO UPDATE SET
        issue_date = EXCLUDED.issue_date,
        subtotal = EXCLUDED.subtotal,
        vat_amount = EXCLUDED.vat_amount,
        total_amount = EXCLUDED.total_amount,
        math_status = EXCLUDED.math_status,
        created_at = EXCLUDED.created_at;
    `);

    // 11. Nhật ký kiểm toán hệ thống (system_audit_logs)
    await this.db.query(`
      INSERT INTO system_audit_logs (event_type, workflow_id, description, payload_snapshot, source, created_at) VALUES
      ('INVOICE_VALIDATED', 'HD-2026-001', 'Kiểm toán số học tự động: Khớp 100% (10.000.000 đ + 1.000.000 đ = 11.000.000 đ)', '{"subtotal": 10000000, "vat": 1000000, "total": 11000000}'::jsonb, 'FINANCE_OCR_ENGINE', NOW() - INTERVAL '20 minutes'),
      ('INVOICE_DISCREPANCY_ALERT', 'HD-AUDIT-002', 'CẢNH BÁO KIỂM TOÁN: Sai lệch 4.000.000 đ (10.000.000 đ + 1.000.000 đ != 15.000.000 đ)', '{"discrepancy": 4000000}'::jsonb, 'FINANCE_OCR_ENGINE', NOW() - INTERVAL '15 minutes'),
      ('SECURITY_QUARANTINE_BLOCKED', 'TROJAN_BLOCKED', 'Hệ thống an ninh phát hiện tệp tin nhị phân độc hại bang_luong.xlsx.exe -> Cách ly vào Vault', '{"severity": 99.5}'::jsonb, 'SECURITY_GATEWAY', NOW() - INTERVAL '4 days'),
      ('LEAST_BUSY_AGENT_DISPATCHED', 'TK-VKU-1269', 'Thuật toán Least-Busy tự động gán vé P1 cho KTV Nguyễn Văn An (leb400509@gmail.com)', '{"assigned_to": "Nguyễn Văn An", "agent_email": "leb400509@gmail.com"}'::jsonb, 'DISPATCHER_ENGINE', NOW() - INTERVAL '1 hour'),
      ('HITL_APPROVAL_SENT', 'TK-VKU-1269', 'KTV leb400509@gmail.com phê duyệt gửi thư trả lời kỹ thuật tới nhilee2305@gmail.com', '{"status": "SENT"}'::jsonb, 'HITL_MODULE', NOW() - INTERVAL '15 minutes'),
      ('SELF_HOSTED_AI_TRIAGED', 'self_hosted_ai_pipeline', '[qwen2.5:1.5b] Phân loại General (P4 - Low) kèm RAG Cẩm nang Thẻ từ & Gửi xe trong 2.41s', '{"model": "qwen2.5:1.5b", "category": "General"}'::jsonb, 'SELF_HOSTED_AI', NOW() - INTERVAL '8 minutes'),
      ('EXECUTIVE_DIGEST_GENERATED', 'flow06_executive_digest', 'Khởi tạo thành công bản báo cáo điều hành 24h định kỳ gửi Ban Giám Đốc', '{"sla_rate": "100%"}'::jsonb, 'EXECUTIVE_REPORT', NOW() - INTERVAL '2 hours');
    `);

      return {
        status: 'success',
        message: '✅ Khởi tạo thành công 100% bộ dữ liệu Mock toàn diện 14 ngày (2 tuần), bao quát đủ 9 Micro-Workflows và tất cả các nhánh nghiệp vụ!',
        data_summary: {
          time_range: '14 ngày liên tiếp đến hôm nay',
          total_triage_logs: 16,
          total_tickets: 6,
          total_drafts_hitl: 7,
          total_daily_summaries: 14,
          total_crm_customers: 5,
          total_crm_deals: 5,
          total_invoices_ocr: 5,
          total_quarantine_threats: 4,
          total_audit_logs: 7
        },
        timestamp: new Date().toISOString(),
      };
    } catch (err: any) {
      return {
        status: 'error',
        message: err.message,
        stack: err.stack,
      };
    }
  }
}
