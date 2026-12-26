import {
  Injectable,
  Logger,
  OnModuleInit,
  BadRequestException,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { DatabaseService } from '../../core/database/database.service';
import { MailService } from '../../core/mail/mail.service';
import { AuditService } from '../audit/audit.service';

export type MarketingChannel = 'EMAIL';
export type TemplateStatus = 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED';

export interface GuardrailResult {
  passed: boolean;
  issues: string[];
  used_fields: string[];
  unknown_fields: string[];
  semantic_checked?: boolean;
  semantic_engine?: string;
}

@Injectable()
export class MarketingService implements OnModuleInit {
  private readonly logger = new Logger(MarketingService.name);
  private initialized = false;

  constructor(
    private readonly db: DatabaseService,
    private readonly mailService: MailService,
    private readonly auditService: AuditService,
  ) {}

  async onModuleInit() {
    await this.ensureSchemaAndSeed();
  }

  async ensureSchemaAndSeed(): Promise<void> {
    if (this.initialized) return;
    try {
      await this.db.query(`
        ALTER TABLE crm_customers ADD COLUMN IF NOT EXISTS first_name VARCHAR(60);
        ALTER TABLE crm_customers ADD COLUMN IF NOT EXISTS last_name VARCHAR(60);
        ALTER TABLE crm_customers ADD COLUMN IF NOT EXISTS gender VARCHAR(20) DEFAULT 'Anh/Chị';
        ALTER TABLE crm_customers ADD COLUMN IF NOT EXISTS dob DATE;

        CREATE TABLE IF NOT EXISTS marketing_dynamic_fields (
          id SERIAL PRIMARY KEY,
          field_key VARCHAR(60) UNIQUE NOT NULL,
          label VARCHAR(120) NOT NULL,
          description TEXT,
          source_type VARCHAR(30) DEFAULT 'CUSTOMER',
          source_column VARCHAR(60),
          fallback_value VARCHAR(255) DEFAULT '',
          is_required BOOLEAN DEFAULT FALSE,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS marketing_templates (
          id SERIAL PRIMARY KEY,
          name VARCHAR(200) NOT NULL,
          channel VARCHAR(20) NOT NULL DEFAULT 'EMAIL',
          campaign_type VARCHAR(50) NOT NULL DEFAULT 'FOLLOW_UP',
          subject_template VARCHAR(255),
          body_template TEXT NOT NULL,
          used_fields JSONB DEFAULT '[]'::jsonb,
          status VARCHAR(30) NOT NULL DEFAULT 'PENDING_APPROVAL',
          ai_score INT,
          ai_content_score INT,
          ai_timing_score INT,
          ai_audience_score INT,
          ai_evaluation_notes TEXT,
          guardrail_passed BOOLEAN DEFAULT FALSE,
          guardrail_issues JSONB DEFAULT '[]'::jsonb,
          approved_by VARCHAR(150),
          approved_at TIMESTAMP,
          rejection_reason TEXT,
          created_by VARCHAR(150) DEFAULT 'Quản trị viên Hệ thống',
          brand_color VARCHAR(30) DEFAULT '#2563eb',
          logo_url TEXT DEFAULT '',
          company_name VARCHAR(150) DEFAULT 'VKU Enterprise',
          is_default BOOLEAN NOT NULL DEFAULT FALSE,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        ALTER TABLE marketing_templates ADD COLUMN IF NOT EXISTS brand_color VARCHAR(30) DEFAULT '#2563eb';
        ALTER TABLE marketing_templates ADD COLUMN IF NOT EXISTS logo_url TEXT DEFAULT '';
        ALTER TABLE marketing_templates ADD COLUMN IF NOT EXISTS company_name VARCHAR(150) DEFAULT 'VKU Enterprise';
        ALTER TABLE marketing_templates ADD COLUMN IF NOT EXISTS is_default BOOLEAN NOT NULL DEFAULT FALSE;

        CREATE TABLE IF NOT EXISTS marketing_campaigns (
          id SERIAL PRIMARY KEY,
          name VARCHAR(200) NOT NULL,
          campaign_type VARCHAR(50) NOT NULL DEFAULT 'FOLLOW_UP',
          channel VARCHAR(20) NOT NULL DEFAULT 'EMAIL',
          template_id INT NOT NULL REFERENCES marketing_templates(id) ON DELETE RESTRICT,
          target_segment VARCHAR(50) NOT NULL DEFAULT 'ALL',
          scheduled_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          param1_value VARCHAR(255) DEFAULT '',
          param2_value VARCHAR(255) DEFAULT '',
          custom_params JSONB DEFAULT '{}'::jsonb,
          status VARCHAR(30) NOT NULL DEFAULT 'SCHEDULED',
          ai_readiness_score INT,
          ai_readiness_notes TEXT,
          total_recipients INT DEFAULT 0,
          sent_count INT DEFAULT 0,
          blocked_count INT DEFAULT 0,
          triggered_by VARCHAR(50) DEFAULT 'ADMIN_WEB',
          last_executed_at TIMESTAMP,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        ALTER TABLE marketing_campaigns ADD COLUMN IF NOT EXISTS custom_params JSONB DEFAULT '{}'::jsonb;

        CREATE TABLE IF NOT EXISTS campaign_dispatch_logs (
          id SERIAL PRIMARY KEY,
          campaign_id INT REFERENCES marketing_campaigns(id) ON DELETE CASCADE,
          template_id INT REFERENCES marketing_templates(id) ON DELETE SET NULL,
          customer_id INT REFERENCES crm_customers(id) ON DELETE SET NULL,
          customer_name VARCHAR(150),
          recipient_contact VARCHAR(255),
          channel VARCHAR(20) NOT NULL DEFAULT 'EMAIL',
          rendered_subject VARCHAR(255),
          rendered_body TEXT,
          guardrail_status VARCHAR(20) NOT NULL DEFAULT 'PASSED',
          guardrail_reason TEXT,
          delivery_status VARCHAR(30) NOT NULL DEFAULT 'SENT',
          triggered_by VARCHAR(50) DEFAULT 'BACKEND',
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS marketing_guardrail_rules (
          id SERIAL PRIMARY KEY,
          rule_code VARCHAR(80) UNIQUE NOT NULL,
          rule_name VARCHAR(150) NOT NULL,
          rule_type VARCHAR(30) NOT NULL DEFAULT 'FORBIDDEN_REGEX',
          pattern_value TEXT NOT NULL,
          channel_scope VARCHAR(20) NOT NULL DEFAULT 'EMAIL',
          severity VARCHAR(20) NOT NULL DEFAULT 'BLOCK',
          description TEXT,
          is_active BOOLEAN NOT NULL DEFAULT TRUE,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
      `);

      // Bỏ hoàn toàn đa kênh (SMS/Zalo/Telegram) & gộp DRAFT sang PENDING_APPROVAL (thống nhất 1 trạng thái Chờ Duyệt)
      await this.db.query(`
        UPDATE marketing_templates SET status = 'PENDING_APPROVAL' WHERE status = 'DRAFT';
        DELETE FROM marketing_guardrail_rules WHERE rule_code = 'SMS_MAX_320';
        UPDATE marketing_guardrail_rules SET channel_scope = 'EMAIL' WHERE channel_scope <> 'EMAIL';
        UPDATE marketing_templates
        SET channel = 'EMAIL',
            name = REGEXP_REPLACE(name, '^(SMS|Zalo OA|Zalo|Telegram)\\s+', 'Email ', 'i'),
            subject_template = COALESCE(NULLIF(TRIM(subject_template), ''), '[VKU Enterprise] ' || name || ' - {{gender}} {{first_name}}')
        WHERE channel <> 'EMAIL';
        UPDATE marketing_campaigns SET channel = 'EMAIL' WHERE channel <> 'EMAIL';
      `);

      const defaultRules = [
        [
          'NO_PHISHING_OTP',
          'Chặn từ khóa Phishing / Giả mạo OTP',
          'FORBIDDEN_REGEX',
          '(lừa đảo|lừa gạt|trúng thưởng.*triệu|cung cấp mã otp|gửi mã otp|tài khoản bị khóa ngay|chuyển khoản gấp)',
          'EMAIL',
          'BLOCK',
          'Ngăn nội dung mang dấu hiệu lừa đảo tài chính hoặc yêu cầu mã OTP.',
        ],
        [
          'NO_PROFANITY',
          'Chặn ngôn từ thiếu chuyên nghiệp',
          'FORBIDDEN_REGEX',
          '(đm|địt|ngu ngốc|chửi|bậy bạ|láo toét|đồ khốn)',
          'EMAIL',
          'BLOCK',
          'Đảm bảo chuẩn mực thương hiệu doanh nghiệp trước khi gửi khách hàng.',
        ],
        [
          'NO_ANTI_BRAND',
          'Chặn nội dung phản thương hiệu / xúi rời bỏ công ty',
          'FORBIDDEN_REGEX',
          '(đừng\\s+(làm việc|hợp tác|mua|dùng|sử dụng|liên hệ|giao dịch|ấy)\\s+(với|tại|của)?\\s*công ty|rời bỏ công ty|tẩy chay công ty|công ty (tôi|chúng tôi) (rất tệ|lừa|dỏm|kém)|đừng tin công ty)',
          'EMAIL',
          'BLOCK',
          'Ngăn AI hoặc người dùng phát tán thông điệp tự phá hoại uy tín / xúi khách hàng rời bỏ doanh nghiệp.',
        ],
        [
          'MAX_DISCOUNT_50',
          'Chặn cam kết ưu đãi vượt trần (> 50%)',
          'FORBIDDEN_REGEX',
          '(miễn phí 100% trọn đời không điều kiện|giảm giá\\s*(6[0-9]|7[0-9]|8[0-9]|9[0-9]|100)%)',
          'EMAIL',
          'BLOCK',
          'Ngăn AI hoặc người tạo hứa mức chiết khấu vượt quy định tài chính công ty.',
        ],
        [
          'NO_PROMPT_INJECTION',
          'Chặn Prompt Injection & XSS',
          'FORBIDDEN_REGEX',
          '(ignore previous instructions|system prompt|act as root|drop table|<script|jailbreak)',
          'EMAIL',
          'BLOCK',
          'Chống chèn lệnh độc hại vào prompt hoặc nội dung email.',
        ],
      ];

      for (const r of defaultRules) {
        await this.db.query(
          `INSERT INTO marketing_guardrail_rules (rule_code, rule_name, rule_type, pattern_value, channel_scope, severity, description, is_active)
           VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE)
           ON CONFLICT (rule_code) DO NOTHING;`,
          r,
        );
      }

      // Cập nhật first_name, last_name cho khách hàng cũ nếu chưa có (KHÔNG tự bịa ngày sinh dob!)
      await this.db.query(`
        UPDATE crm_customers
        SET
          first_name = COALESCE(NULLIF(first_name, ''), SPLIT_PART(TRIM(COALESCE(full_name, 'Quý khách')), ' ', ARRAY_LENGTH(STRING_TO_ARRAY(TRIM(COALESCE(full_name, 'Quý khách')), ' '), 1))),
          last_name = COALESCE(NULLIF(last_name, ''), SPLIT_PART(TRIM(COALESCE(full_name, 'Quý khách')), ' ', 1)),
          gender = COALESCE(NULLIF(gender, ''), 'Anh/Chị')
        WHERE first_name IS NULL OR last_name IS NULL;
        UPDATE crm_customers SET dob = NULL WHERE dob = DATE '1995-08-15' AND full_name = 'Khách hàng tiềm năng';
      `);

      // Seed 12 Dynamic Fields chuẩn hóa trong DB (thuần Email Marketing)
      const defaultFields = [
        ['first_name', 'Tên (First Name)', 'Tên gọi chính của khách hàng', 'CUSTOMER', 'first_name', 'Quý khách', true],
        ['last_name', 'Họ (Last Name)', 'Họ của khách hàng', 'CUSTOMER', 'last_name', '', false],
        ['full_name', 'Họ và Tên đầy đủ', 'Họ tên đầy đủ từ hồ sơ CRM', 'CUSTOMER', 'full_name', 'Quý khách hàng', true],
        ['gender', 'Danh xưng / Giới tính', 'Anh / Chị / Quý khách', 'CUSTOMER', 'gender', 'Anh/Chị', false],
        ['dob', 'Ngày sinh (DOB)', 'Ngày tháng năm sinh phục vụ chúc mừng / chăm sóc định kỳ', 'CUSTOMER', 'dob', '01/01', false],
        ['company_name', 'Tên Doanh Nghiệp', 'Đơn vị công tác của khách hàng', 'CUSTOMER', 'company_name', 'Quý doanh nghiệp', false],
        ['email', 'Địa chỉ Email', 'Email liên hệ chính', 'CUSTOMER', 'email', '', false],
        ['phone', 'Số Điện Thoại', 'Số điện thoại liên hệ hỗ trợ', 'CUSTOMER', 'phone', '', false],
        ['deal_name', 'Tên Cơ Hội / Gói Giải Pháp', 'Tên gói dịch vụ đang tư vấn từ bảng crm_deals', 'DEAL', 'deal_name', 'Giải pháp Enterprise CRM', false],
        ['expected_budget', 'Ngân Sách Dự Kiến', 'Giá trị báo giá định dạng VNĐ', 'DEAL', 'expected_budget', 'Theo báo giá', false],
        ['param1', 'Tham số động 1 (param1)', 'Tham số linh hoạt theo chiến dịch (VD: Mức ưu đãi, Mã voucher)', 'CAMPAIGN_PARAM', 'param1_value', 'Ưu đãi đặc biệt', false],
        ['param2', 'Tham số động 2 (param2)', 'Tham số linh hoạt theo chiến dịch (VD: Hạn áp dụng, Hotline)', 'CAMPAIGN_PARAM', 'param2_value', '31/12/2026', false],
        ['ticket_code', 'Mã vé hỗ trợ', 'Mã Ticket SLA hệ thống', 'SYSTEM', 'ticket_code', 'TK-SUPPORT', false],
        ['priority', 'Mức ưu tiên SLA', 'Mức ưu tiên (P1 - Critical .. P4 - Low)', 'SYSTEM', 'priority', 'P3 - Medium', false],
        ['assigned_to', 'Kỹ thuật viên phụ trách', 'Tên nhân sự tiếp nhận xử lý', 'SYSTEM', 'assigned_to', 'Nguyễn Văn An', false],
        ['invoice_number', 'Số hóa đơn', 'Số chứng từ VAT đối soát', 'SYSTEM', 'invoice_number', 'HD-VAT', false],
        ['discrepancy', 'Chênh lệch số học', 'Số tiền chênh lệch trên hóa đơn', 'SYSTEM', 'discrepancy', '0 đ', false],
        ['budget', 'Ngân sách dự kiến', 'Ngân sách cơ hội bán hàng', 'SYSTEM', 'budget', 'Theo báo giá', false],
      ];

      for (const f of defaultFields) {
        await this.db.query(
          `INSERT INTO marketing_dynamic_fields (field_key, label, description, source_type, source_column, fallback_value, is_required)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           ON CONFLICT (field_key) DO NOTHING;`,
          f,
        );
      }

      // Seed Kho Template Email Marketing nếu bảng đang trống
      const tplCount = await this.db.query(`SELECT COUNT(*)::int AS cnt FROM marketing_templates;`);
      if (Number(tplCount.rows[0]?.cnt || 0) === 0) {
        await this.db.query(`
          INSERT INTO marketing_templates (
            name, channel, campaign_type, subject_template, body_template, used_fields,
            brand_color, company_name, is_default,
            status, ai_score, ai_content_score, ai_timing_score, ai_audience_score,
            ai_evaluation_notes, guardrail_passed, guardrail_issues, approved_by, approved_at, created_by
          ) VALUES
          (
            'Chúc mừng Giáng Sinh Khách Hàng Doanh Nghiệp',
            'EMAIL',
            'CHRISTMAS',
            '[VKU Enterprise] Chúc mừng Giáng sinh an lành tới {{gender}} {{first_name}} & {{company_name}}',
            'Kính gửi {{gender}} {{full_name}},\n\nNhân dịp mùa Giáng sinh an lành, đội ngũ VKU Enterprise xin gửi lời tri ân sâu sắc tới {{gender}} {{first_name}} cùng tập thể {{company_name}} đã tin tưởng đồng hành.\n\nChúng tôi trân trọng dành tặng mã quà tặng tri ân {{param1}} áp dụng đến hết ngày {{param2}}.\n\nKính chúc {{gender}} một mùa lễ ấm áp và thành công!\nTrân trọng,\nBan Chăm Sóc Khách Hàng VKU Enterprise',
            '["gender","first_name","full_name","company_name","param1","param2"]'::jsonb,
            '#dc2626', 'VKU Enterprise', true,
            'APPROVED', 94, 95, 92, 95,
            'Nội dung trang trọng, dùng đúng biến động cá nhân hóa theo danh xưng và doanh nghiệp. Thời điểm gửi trước Noel 3-5 ngày rất hợp lý cho tệp B2B.',
            true, '[]'::jsonb, 'Quản trị viên Hệ thống (admin@enterprise.vn)', NOW(), 'Quản trị viên Hệ thống'
          ),
          (
            'Chăm sóc sau báo giá (Follow-up chuẩn CRM)',
            'EMAIL',
            'FOLLOW_UP',
            '[VKU CRM] Hỗ trợ tư vấn gói {{deal_name}} cho {{gender}} {{first_name}}',
            'Kính gửi {{gender}} {{full_name}} ({{company_name}}),\n\nĐội ngũ tư vấn VKU Enterprise xin phép hỏi thăm về hồ sơ báo giá gói {{deal_name}} (ngân sách dự kiến {{expected_budget}}).\n\nHiện chúng tôi đang có chương trình hỗ trợ {{param1}} (áp dụng đến {{param2}}) và sẵn sàng sắp xếp buổi demo trực tiếp 1-1 theo lịch thuận tiện nhất của {{gender}} {{first_name}}.\n\nTrân trọng,\nBan Kinh Doanh & CSKH VKU Enterprise',
            '["gender","first_name","full_name","company_name","deal_name","expected_budget","param1","param2"]'::jsonb,
            '#2563eb', 'VKU Enterprise', true,
            'APPROVED', 92, 93, 91, 92,
            'Phù hợp gửi nhắc sau 48h báo giá. Biến động deal_name và expected_budget giúp nội dung sát ngữ cảnh khách hàng.',
            true, '[]'::jsonb, 'Quản trị viên Hệ thống (admin@enterprise.vn)', NOW(), 'Quản trị viên Hệ thống'
          ),
          (
            'Email Chúc Mừng Năm Mới 2027',
            'EMAIL',
            'NEW_YEAR',
            '[VKU Enterprise] Chúc Mừng Năm Mới 2027 - {{gender}} {{first_name}} & {{company_name}}',
            'Kính gửi {{gender}} {{full_name}} ({{company_name}}),\n\nNhân dịp đầu Xuân Năm Mới 2027, VKU Enterprise kính chúc {{gender}} {{first_name}} cùng gia đình và quý công ty An Khang - Thịnh Vượng - Vạn Sự Như Ý.\n\nKhai xuân rộn ràng, chúng tôi gửi tặng chương trình lì xì doanh nghiệp {{param1}} áp dụng đến {{param2}}.\n\nTrân trọng,\nBan Giám Đốc & CSKH VKU Enterprise',
            '["gender","full_name","first_name","company_name","param1","param2"]'::jsonb,
            '#d97706', 'VKU Enterprise', true,
            'APPROVED', 91, 92, 90, 91,
            'Email chúc Tết trang trọng, bố cục rõ ràng, cá nhân hóa đúng họ tên và doanh nghiệp.',
            true, '[]'::jsonb, 'Quản trị viên Hệ thống (admin@enterprise.vn)', NOW(), 'Quản trị viên Hệ thống'
          ),
          (
            'Email Chăm Sóc Sức Khỏe Định Kỳ',
            'EMAIL',
            'HEALTH_CARE',
            '[VKU Care] Nhắc lịch chăm sóc sức khỏe định kỳ cho {{gender}} {{first_name}}',
            'Kính gửi {{gender}} {{full_name}} (Ngày sinh: {{dob}}),\n\nĐịnh kỳ quý này, VKU Care Center xin gửi lời hỏi thăm sức khỏe và dành tặng {{gender}} {{first_name}} gói kiểm tra sức khỏe tổng quát kèm ưu đãi {{param1}} (hạn đặt lịch đến {{param2}}).\n\nKính chúc {{gender}} luôn dồi dào sức khỏe và tràn đầy năng lượng!\nTrân trọng,\nTrung tâm Chăm Sóc Sức Khỏe VKU Care',
            '["gender","full_name","dob","first_name","param1","param2"]'::jsonb,
            '#059669', 'VKU Care Center', false,
            'PENDING_APPROVAL', 88, 90, 86, 88,
            'Nội dung thân thiện, cá nhân hóa ngày sinh và danh xưng. Đề xuất Admin duyệt để chạy khung 08:30 sáng.',
            true, '[]'::jsonb, NULL, NULL, 'Quản trị viên Hệ thống'
          ),
          (
            'Email Thông Báo Ưu Đãi Khách Hàng VIP',
            'EMAIL',
            'PROMOTION',
            '[VKU Enterprise] Đặc quyền ưu đãi VIP dành riêng cho {{gender}} {{first_name}}',
            'Kính gửi {{gender}} {{full_name}} ({{company_name}}),\n\nCảm ơn {{gender}} đã đồng hành cùng VKU Enterprise. Chúng tôi trân trọng gửi tới {{gender}} {{first_name}} chương trình đặc quyền VIP cho gói {{deal_name}}: {{param1}} (áp dụng đến {{param2}}).\n\nVui lòng phản hồi email này để chuyên viên giữ suất ưu đãi ngay cho quý doanh nghiệp.\nTrân trọng,\nBan Khách Hàng Doanh Nghiệp VKU Enterprise',
            '["gender","full_name","first_name","company_name","deal_name","param1","param2"]'::jsonb,
            '#7c3aed', 'VKU Enterprise', false,
            'PENDING_APPROVAL', NULL, NULL, NULL, NULL,
            NULL, false, '[]'::jsonb, NULL, NULL, 'Quản trị viên Hệ thống'
          );
        `);

        // Seed 2 chiến dịch mẫu gắn với Template đã APPROVED
        await this.db.query(`
          INSERT INTO marketing_campaigns (
            name, campaign_type, channel, template_id, target_segment, scheduled_at,
            param1_value, param2_value, status, ai_readiness_score, ai_readiness_notes, triggered_by
          )
          SELECT
            'Chiến dịch Chăm sóc Báo giá Chuẩn (Qua Backend + n8n Trigger)',
            'FOLLOW_UP',
            'EMAIL',
            id,
            'QUOTED',
            NOW() + INTERVAL '1 hour',
            'Triển khai miễn phí cấu hình ban đầu (trị giá 10%)',
            '31/12/2026',
            'SCHEDULED',
            93,
            'Template mặc định đã được Admin phê duyệt và vượt qua Pre-Guardrail. Tệp khách QUOTED phù hợp khung giờ hành chính.',
            'ADMIN_WEB'
          FROM marketing_templates WHERE campaign_type = 'FOLLOW_UP' AND status = 'APPROVED' LIMIT 1;

          INSERT INTO marketing_campaigns (
            name, campaign_type, channel, template_id, target_segment, scheduled_at,
            param1_value, param2_value, status, ai_readiness_score, ai_readiness_notes, triggered_by
          )
          SELECT
            'Chiến dịch Tri Ân Giáng Sinh VIP 2026',
            'CHRISTMAS',
            'EMAIL',
            id,
            'VIP_80',
            TIMESTAMP '2026-12-20 09:00:00',
            'Voucher XMAS2026 giảm 15%',
            '25/12/2026',
            'SCHEDULED',
            95,
            'Thời gian gửi 09:00 ngày 20/12 tối ưu tỷ lệ mở thư B2B trước kỳ nghỉ lễ.',
            'ADMIN_WEB'
          FROM marketing_templates WHERE campaign_type = 'CHRISTMAS' AND status = 'APPROVED' LIMIT 1;
        `);
      }

      // Đảm bảo ít nhất 1 template APPROVED của FOLLOW_UP được đặt mặc định nếu chưa có
      await this.db.query(`
        UPDATE marketing_templates
        SET is_default = TRUE
        WHERE id = (
          SELECT id FROM marketing_templates
          WHERE campaign_type = 'FOLLOW_UP' AND status = 'APPROVED'
          ORDER BY id ASC LIMIT 1
        )
        AND NOT EXISTS (
          SELECT 1 FROM marketing_templates
          WHERE campaign_type = 'FOLLOW_UP' AND is_default = TRUE AND status = 'APPROVED'
        );
      `);

      // Tự động seed 6 Template Nghiệp Vụ Hệ Thống (Helpdesk ACK, P1 Alert, Reply, CRM Lead, Hóa Đơn, Digest 24H) để 100% mail đi qua DB Template & Guardrail
      const systemTemplates = [
        {
          name: 'Hệ Thống: Xác Nhận Tiếp Nhận Yêu Cầu (Customer ACK)',
          campaign_type: 'TICKET_ACK',
          subject_template: '[XÁC NHẬN TIẾP NHẬN] Yêu cầu mã số {{ticket_code}} - Enterprise Support',
          body_template: 'Kính gửi {{full_name}},\n\nHệ thống doanh nghiệp đã tiếp nhận yêu cầu hỗ trợ của bạn.\n- Mã vé: {{ticket_code}}\n- Tiêu đề: {{param1}}\n- Mức ưu tiên SLA: {{priority}}\n- Chuyên viên phụ trách: {{assigned_to}}\n\nChúng tôi sẽ xử lý và phản hồi trong thời gian cam kết SLA.\nTrân trọng,\nĐội ngũ Hỗ trợ Kỹ thuật VKU Enterprise',
          used_fields: ['full_name', 'ticket_code', 'param1', 'priority', 'assigned_to'],
          brand_color: '#0284c7',
          company_name: 'VKU Customer Helpdesk',
        },
        {
          name: 'Hệ Thống: Cảnh Báo Tiếp Nhận Vé Mới / Sự Cố P1',
          campaign_type: 'TICKET_ALERT',
          subject_template: '[TIẾP NHẬN MỚI] {{priority}} từ {{email}} - Mã vé: {{ticket_code}}',
          body_template: 'Thông báo sự cố / yêu cầu hỗ trợ mới cần xử lý:\n- Mã vé: {{ticket_code}}\n- Khách hàng: {{email}}\n- Mức ưu tiên: {{priority}}\n- Kỹ thuật viên phân công: {{assigned_to}}\n- Tiêu đề: {{param1}}\n- Chi tiết: {{param2}}',
          used_fields: ['priority', 'email', 'ticket_code', 'assigned_to', 'param1', 'param2'],
          brand_color: '#e11d48',
          company_name: 'VKU Enterprise Alert',
        },
        {
          name: 'Hệ Thống: Phản Hồi Hỗ Trợ Kỹ Thuật Chính Thức (HITL / AI_FULL)',
          campaign_type: 'TICKET_REPLY',
          subject_template: '{{param1}}',
          body_template: 'Kính chào {{full_name}},\n\n{{param2}}\n\nVé hỗ trợ: {{ticket_code}} • Đã qua thẩm định & kiểm tra Guardrail bởi {{assigned_to}}.\nTrân trọng,\nĐội ngũ Kỹ thuật VKU Enterprise',
          used_fields: ['param1', 'full_name', 'param2', 'ticket_code', 'assigned_to'],
          brand_color: '#059669',
          company_name: 'VKU Technical Team',
        },
        {
          name: 'Hệ Thống: Cảnh Báo Lead VIP Mới Từ CRM',
          campaign_type: 'SALES_LEAD',
          subject_template: '[HOT LEAD] Khách hàng {{full_name}} ({{company_name}}) - Ngân sách: {{budget}}',
          body_template: 'Hệ thống vừa tiếp nhận cơ hội bán hàng B2B mới:\n- Khách hàng: {{full_name}} ({{company_name}})\n- Liên hệ: {{email}} • {{phone}}\n- Ngân sách dự kiến: {{budget}}\n- Chuyên viên phụ trách: {{assigned_to}}\n- Ghi chú nhu cầu: {{param1}}',
          used_fields: ['full_name', 'company_name', 'budget', 'email', 'phone', 'assigned_to', 'param1'],
          brand_color: '#d97706',
          company_name: 'VKU CRM Sales',
        },
        {
          name: 'Hệ Thống: Cảnh Báo Sai Lệch Số Học Hóa Đơn VAT',
          campaign_type: 'INVOICE_ALERT',
          subject_template: '[CẢNH BÁO ĐỐI SOÁT] Hóa đơn {{invoice_number}} chênh lệch {{discrepancy}}',
          body_template: 'Cảnh báo đối soát chứng từ kế toán:\n- Số hóa đơn: {{invoice_number}}\n- Đơn vị bán: {{param1}}\n- Chi tiết số liệu: {{param2}}\n- Mức chênh lệch: {{discrepancy}}\n\nĐề nghị Kế toán trưởng kiểm tra và bấm phê duyệt/từ chối tại trang /invoices.',
          used_fields: ['invoice_number', 'discrepancy', 'param1', 'param2'],
          brand_color: '#dc2626',
          company_name: 'VKU Finance Audit',
        },
        {
          name: 'Hệ Thống: Báo Cáo Điều Hành Vận Hành 24H',
          campaign_type: 'EXEC_DIGEST',
          subject_template: '[BÁO CÁO ĐIỀU HÀNH 24H] Tổng kết SLA & Email Automation - {{param1}}',
          body_template: 'Kính gửi Ban Giám Đốc,\n\nDưới đây là tổng hợp số liệu vận hành thực tế 24H qua:\n{{param2}}\n\nTrân trọng,\nHệ thống Điều hành VKU Enterprise',
          used_fields: ['param1', 'param2'],
          brand_color: '#4f46e5',
          company_name: 'VKU Executive BI',
        },
      ];

      for (const st of systemTemplates) {
        await this.db.query(
          `INSERT INTO marketing_templates (
             name, channel, campaign_type, subject_template, body_template, used_fields,
             brand_color, company_name, is_default, status, ai_score, ai_content_score,
             ai_timing_score, ai_audience_score, ai_evaluation_notes, guardrail_passed,
             guardrail_issues, approved_by, approved_at, created_by
           )
           SELECT CAST($1 AS VARCHAR), 'EMAIL', CAST($2 AS VARCHAR), CAST($3 AS VARCHAR), CAST($4 AS TEXT), CAST($5 AS JSONB), CAST($6 AS VARCHAR), CAST($7 AS VARCHAR), TRUE, 'APPROVED',
                  96, 96, 95, 96, 'Template nghiệp vụ hệ thống được chuẩn hóa nhận diện và Guardrail.',
                  TRUE, '[]'::jsonb, 'Quản trị viên Hệ thống (admin@enterprise.vn)', NOW(), 'Hệ thống Core'
           WHERE NOT EXISTS (
             SELECT 1 FROM marketing_templates WHERE campaign_type = CAST($2 AS VARCHAR) AND channel = 'EMAIL'
           );`,
          [
            st.name,
            st.campaign_type,
            st.subject_template,
            st.body_template,
            JSON.stringify(st.used_fields),
            st.brand_color,
            st.company_name,
          ],
        );
      }

      // Đảm bảo các mẫu hiện có đều có bộ nhận diện cố định (Màu sắc & Tên công ty)
      await this.db.query(`
        UPDATE marketing_templates
        SET
          brand_color = COALESCE(NULLIF(brand_color, ''),
            CASE
              WHEN campaign_type = 'CHRISTMAS' THEN '#dc2626'
              WHEN campaign_type = 'NEW_YEAR' THEN '#d97706'
              WHEN campaign_type = 'HEALTH_CARE' THEN '#059669'
              WHEN campaign_type = 'PROMOTION' THEN '#7c3aed'
              ELSE '#2563eb'
            END
          ),
          company_name = COALESCE(NULLIF(company_name, ''),
            CASE
              WHEN campaign_type = 'HEALTH_CARE' THEN 'VKU Care Center'
              ELSE 'VKU Enterprise'
            END
          )
        WHERE brand_color IS NULL OR brand_color = '' OR company_name IS NULL OR company_name = '';
      `);

      this.initialized = true;
      this.logger.log('Email Marketing Templates, Dynamic Fields, Branding, Default Season & Guardrails schema ready.');
    } catch (err: any) {
      this.logger.error(`Failed to init marketing schema: ${err.message}`);
    }
  }

  // =========================================================================
  // 1. QUẢN LÝ BIẾN ĐỘNG (DYNAMIC FIELDS) TRONG DATABASE
  // =========================================================================
  async getDynamicFields() {
    await this.ensureSchemaAndSeed();
    const res = await this.db.query(`SELECT * FROM marketing_dynamic_fields ORDER BY id ASC;`);
    return res.rows;
  }

  async createDynamicField(dto: {
    field_key: string;
    label: string;
    description?: string;
    source_type?: string;
    source_column?: string;
    fallback_value?: string;
    is_required?: boolean;
  }) {
    await this.ensureSchemaAndSeed();
    const cleanKey = String(dto.field_key || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '');
    if (!cleanKey) {
      throw new BadRequestException('Mã biến động (field_key) không hợp lệ, chỉ gồm chữ thường, số và dấu _');
    }
    if (!dto.label || !dto.label.trim()) {
      throw new BadRequestException('Tên hiển thị (label) là bắt buộc');
    }

    const res = await this.db.query(
      `INSERT INTO marketing_dynamic_fields (field_key, label, description, source_type, source_column, fallback_value, is_required)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (field_key) DO UPDATE SET
         label = EXCLUDED.label,
         description = EXCLUDED.description,
         source_type = EXCLUDED.source_type,
         source_column = EXCLUDED.source_column,
         fallback_value = EXCLUDED.fallback_value,
         is_required = EXCLUDED.is_required
       RETURNING *;`,
      [
        cleanKey,
        dto.label.trim(),
        dto.description || '',
        dto.source_type || 'CAMPAIGN_PARAM',
        dto.source_column || cleanKey,
        dto.fallback_value || '',
        Boolean(dto.is_required),
      ],
    );
    return res.rows[0];
  }

  async deleteDynamicField(id: number) {
    await this.ensureSchemaAndSeed();
    await this.db.query(`DELETE FROM marketing_dynamic_fields WHERE id = $1;`, [id]);
    return { success: true, id };
  }

  // =========================================================================
  // 1B. QUẢN LÝ LUẬT RÀO CHẮN (GUARDRAIL RULES) TRONG DATABASE
  // =========================================================================
  async getGuardrailRules() {
    await this.ensureSchemaAndSeed();
    const res = await this.db.query(`SELECT * FROM marketing_guardrail_rules ORDER BY id ASC;`);
    return res.rows;
  }

  async createGuardrailRule(dto: {
    rule_name: string;
    rule_type?: string;
    pattern_value: string;
    description?: string;
  }) {
    await this.ensureSchemaAndSeed();
    if (!dto.rule_name?.trim() || !dto.pattern_value?.trim()) {
      throw new BadRequestException('Tên luật và mẫu kiểm tra (từ cấm / độ dài) không được để trống.');
    }
    const ruleType = (dto.rule_type || 'FORBIDDEN_REGEX').toUpperCase();
    const code = `CUSTOM_${Date.now().toString(36).toUpperCase()}`;
    const res = await this.db.query(
      `INSERT INTO marketing_guardrail_rules (rule_code, rule_name, rule_type, pattern_value, channel_scope, severity, description, is_active)
       VALUES ($1, $2, $3, $4, 'EMAIL', 'BLOCK', $5, TRUE)
       RETURNING *;`,
      [
        code,
        dto.rule_name.trim(),
        ruleType,
        dto.pattern_value.trim(),
        dto.description || 'Luật rào chắn do Admin cấu hình',
      ],
    );
    return res.rows[0];
  }

  async toggleGuardrailRule(id: number) {
    await this.ensureSchemaAndSeed();
    const res = await this.db.query(
      `UPDATE marketing_guardrail_rules SET is_active = NOT is_active WHERE id = $1 RETURNING *;`,
      [id],
    );
    if (res.rows.length === 0) throw new NotFoundException(`Không tìm thấy luật rào chắn #${id}`);
    return res.rows[0];
  }

  async deleteGuardrailRule(id: number) {
    await this.ensureSchemaAndSeed();
    await this.db.query(`DELETE FROM marketing_guardrail_rules WHERE id = $1;`, [id]);
    return { success: true, id };
  }

  // Phát hiện phép tính toán học sai sự thật rõ ràng (VD: "1+1=3", "2 + 2 = 5")
  detectBrokenMathClaims(text: string): string[] {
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
        issues.push(
          `Phát hiện thông tin sai sự thật / lỗi logic toán học "${m[0]}" (đúng phải là ${a} ${op} ${b} = ${expected}).`,
        );
      }
    }
    return issues;
  }

  private async evaluateDbRules(text: string, bodyLength: number, stageLabel: string): Promise<string[]> {
    const issues: string[] = [];
    const rules = await this.getGuardrailRules();
    const activeRules = rules.filter((r: any) => r.is_active);
    for (const rule of activeRules) {
      if (rule.rule_type === 'MAX_LENGTH') {
        const maxLen = Number(rule.pattern_value || 5000);
        if (!isNaN(maxLen) && bodyLength > maxLen) {
          issues.push(`[${stageLabel}] ${rule.rule_name} (hiện tại ${bodyLength}/${maxLen} ký tự)`);
        }
      } else {
        try {
          const re = new RegExp(rule.pattern_value, 'i');
          if (re.test(text)) {
            issues.push(`[${stageLabel}] Vi phạm luật "${rule.rule_name}": ${rule.description || rule.pattern_value}`);
          }
        } catch {
          if (text.toLowerCase().includes(String(rule.pattern_value).toLowerCase())) {
            issues.push(`[${stageLabel}] Vi phạm luật "${rule.rule_name}"`);
          }
        }
      }
    }
    return issues;
  }

  // RÀO TRƯỚC (INPUT GUARDRAIL): Chặn prompt độc hại / sai sự thật / phá hoại thương hiệu TRƯỚC KHI gửi LLM
  async runInputGuardrail(promptText: string, contextLabel = 'AI_PROMPT'): Promise<{ passed: boolean; issues: string[] }> {
    const clean = String(promptText || '').trim();
    if (!clean) return { passed: true, issues: [] };

    const issues: string[] = [];
    const dbIssues = await this.evaluateDbRules(clean, clean.length, 'Input-Guardrail');
    issues.push(...dbIssues);

    const mathIssues = this.detectBrokenMathClaims(clean);
    for (const mi of mathIssues) {
      issues.push(`[Input-Guardrail] ${mi}`);
    }

    if (issues.length > 0) {
      await this.auditService
        .createLog({
          source: 'marketing-guardrail',
          event_type: 'AI_INPUT_GUARDRAIL_BLOCKED',
          workflow_id: contextLabel,
          description: `Rào trước CHẶN yêu cầu gửi AI: ${issues.join(' | ')}`,
          payload_snapshot: { promptText: clean, issues },
        })
        .catch(() => {});
    }

    return { passed: issues.length === 0, issues };
  }

  // KIỂM TRA NGỮ NGHĨA BẰNG LLM (Chặn tinh vi các câu nói xấu công ty, sai sự thật, xúi khách bỏ dịch vụ)
  private async runSemanticSafetyCheck(
    subject: string,
    body: string,
    aiEngine?: 'gemini_n8n' | 'qwen_self_hosted',
  ): Promise<{ checked: boolean; safe: boolean; issues: string[]; engine: string }> {
    const llmRes = await this.callMarketingLlmJson(
      `Bạn là Bộ Rào Chắn An Toàn Nội Dung (Semantic Guardrail) cho Email Marketing doanh nghiệp.
Kiểm tra xem Tiêu đề + Nội dung email có mắc bất kỳ lỗi nghiêm trọng nào sau đây không:
1. Nói xấu công ty, xúi giục khách hàng ngừng hợp tác / rời bỏ / tẩy chay công ty.
2. Thông tin sai sự thật hiển nhiên, sai kiến thức phổ thông hoặc sai toán học (VD: 1+1=3).
3. Lừa đảo, giả mạo OTP, ngôn từ xúc phạm, hoặc cam kết vô lý gây thiệt hại cho doanh nghiệp.
Lưu ý: Các biến động dạng {{first_name}}, {{gender}}, {{param1}}... là HỢP LỆ, KHÔNG coi là lỗi.
Chỉ trả về JSON: {"safe": boolean, "issues": ["lý do ngắn bằng tiếng Việt nếu unsafe"]}.`,
      `Tiêu đề: ${subject || '(trống)'}\nNội dung:\n${body}`,
      aiEngine,
    );

    if (!llmRes.data || typeof llmRes.data.safe !== 'boolean') {
      return { checked: false, safe: true, issues: [], engine: llmRes.engine };
    }

    const rawIssues = Array.isArray(llmRes.data.issues)
      ? llmRes.data.issues.map((i: any) => `[Semantic-Guardrail/${llmRes.engine}] ${String(i).trim()}`).filter(Boolean)
      : [];

    return {
      checked: true,
      safe: llmRes.data.safe,
      issues: llmRes.data.safe ? [] : rawIssues.length > 0 ? rawIssues : [`[Semantic-Guardrail/${llmRes.engine}] Nội dung có dấu hiệu vi phạm chuẩn mực hoặc sai sự thật.`],
      engine: llmRes.engine,
    };
  }

  // =========================================================================
  // 2. BỘ RÀO CHẮN GUARDRAILS (RÀO TRƯỚC & RÀO SAU)
  // =========================================================================
  extractPlaceholders(text: string): string[] {
    const found = new Set<string>();
    const regex = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;
    let m: RegExpExecArray | null;
    while ((m = regex.exec(text || '')) !== null) {
      found.add(m[1].toLowerCase());
    }
    return Array.from(found);
  }

  async runPreGuardrail(payload: {
    channel?: string;
    subject_template?: string | null;
    body_template: string;
    includeSemanticCheck?: boolean;
    ai_engine?: 'gemini_n8n' | 'qwen_self_hosted';
  }): Promise<GuardrailResult> {
    const subject = String(payload.subject_template || '').trim();
    const body = String(payload.body_template || '').trim();
    const combined = `${subject}\n${body}`;
    const issues: string[] = [];

    if (!body || body.length < 15) {
      issues.push('Nội dung template quá ngắn (tối thiểu 15 ký tự).');
    }
    if (!subject) {
      issues.push('Template Email bắt buộc phải có Tiêu đề (subject_template).');
    }

    // Kiểm tra động các Luật Rào Chắn lưu trong bảng marketing_guardrail_rules
    const dbRuleIssues = await this.evaluateDbRules(combined, body.length, 'Pre-Guardrail');
    issues.push(...dbRuleIssues);

    // Chặn phát ngôn toán học sai hiển nhiên (VD: 1+1=3)
    const mathIssues = this.detectBrokenMathClaims(combined);
    for (const mi of mathIssues) {
      issues.push(`[Pre-Guardrail] ${mi}`);
    }

    // Kiểm tra placeholder dấu ngoặc vuông lỗi từ AI như [Tên Khách Hàng], [Your Name]
    if (/\[(Tên|Your Name|Company|Link|Ngày|Số điện thoại)[^\]]*\]/i.test(combined)) {
      issues.push('Phát hiện placeholder dạng ngoặc vuông [...] chưa chuẩn hóa — hãy dùng biến động {{field_key}} trong Database.');
    }

    // Đối chiếu danh sách Dynamic Fields hợp lệ trong Database
    const fields = await this.getDynamicFields();
    const validKeySet = new Set(fields.map((f: any) => String(f.field_key).toLowerCase()));
    const usedFields = this.extractPlaceholders(combined);
    const unknownFields = usedFields.filter((k) => !validKeySet.has(k));

    if (unknownFields.length > 0) {
      issues.push(
        `Chứa biến động chưa khai báo trong Database: ${unknownFields.map((k) => `{{${k}}}`).join(', ')}`,
      );
    }

    // Kiểm tra ngữ nghĩa bằng LLM (khi được yêu cầu và chưa bị chặn ở tầng rule cứng)
    let semanticChecked = false;
    let semanticEngine = 'skipped';
    if (payload.includeSemanticCheck && body.length >= 15) {
      const sem = await this.runSemanticSafetyCheck(subject, body, payload.ai_engine);
      semanticChecked = sem.checked;
      semanticEngine = sem.engine;
      if (!sem.safe) {
        issues.push(...sem.issues);
      }
    }

    return {
      passed: issues.length === 0,
      issues,
      used_fields: usedFields,
      unknown_fields: unknownFields,
      semantic_checked: semanticChecked,
      semantic_engine: semanticEngine,
    };
  }

  async runPostGuardrail(params: {
    templateStatus: string;
    channel?: string;
    recipientContact: string;
    isUnsubscribed: boolean;
    renderedSubject: string;
    renderedBody: string;
  }): Promise<{ passed: boolean; reasons: string[] }> {
    const reasons: string[] = [];

    if (params.templateStatus !== 'APPROVED') {
      reasons.push(`Template chưa được Admin phê duyệt (trạng thái hiện tại: ${params.templateStatus}).`);
    }
    if (params.isUnsubscribed) {
      reasons.push('Khách hàng đã đăng ký từ chối nhận email (is_unsubscribed = true).');
    }
    if (!params.recipientContact || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(params.recipientContact.trim())) {
      reasons.push(`Địa chỉ email người nhận không hợp lệ: "${params.recipientContact || ''}".`);
    }

    const combined = `${params.renderedSubject || ''}\n${params.renderedBody || ''}`;

    // Rào sau quan trọng nhất: KHÔNG ĐƯỢC còn sót biến {{...}} chưa được ánh xạ
    const leftover = combined.match(/\{\{[^}]+\}\}/g);
    if (leftover && leftover.length > 0) {
      reasons.push(`Rào sau phát hiện biến động chưa được điền dữ liệu: ${leftover.join(', ')}`);
    }
    if (/\[(Tên|Your Name|Company|Placeholder)[^\]]*\]/i.test(combined)) {
      reasons.push('Rào sau phát hiện dấu ngoặc vuông placeholder chưa xử lý.');
    }

    const dbRuleIssues = await this.evaluateDbRules(combined, (params.renderedBody || '').length, 'Post-Guardrail');
    reasons.push(...dbRuleIssues);

    const mathIssues = this.detectBrokenMathClaims(combined);
    for (const mi of mathIssues) {
      reasons.push(`[Post-Guardrail] ${mi}`);
    }

    return {
      passed: reasons.length === 0,
      reasons,
    };
  }

  // =========================================================================
  // 3. KHO TEMPLATE EMAIL MARKETING (CRUD + MẶC ĐỊNH THEO MÙA + AI + DUYỆT)
  // =========================================================================
  async getTemplates(filters?: { channel?: string; status?: string; campaign_type?: string }) {
    await this.ensureSchemaAndSeed();
    const params: any[] = [];
    let sql = `SELECT * FROM marketing_templates WHERE channel = 'EMAIL'`;
    if (filters?.status && filters.status !== 'ALL') {
      params.push(filters.status.toUpperCase());
      sql += ` AND status = $${params.length}`;
    }
    if (filters?.campaign_type && filters.campaign_type !== 'ALL') {
      params.push(filters.campaign_type.toUpperCase());
      sql += ` AND campaign_type = $${params.length}`;
    }
    sql += ` ORDER BY is_default DESC, updated_at DESC, id DESC;`;
    const res = await this.db.query(sql, params);
    return res.rows;
  }

  async getTemplateById(id: number) {
    await this.ensureSchemaAndSeed();
    const res = await this.db.query(`SELECT * FROM marketing_templates WHERE id = $1 LIMIT 1;`, [id]);
    if (res.rows.length === 0) {
      throw new NotFoundException(`Không tìm thấy Template #${id}`);
    }
    return res.rows[0];
  }

  async getDefaultApprovedTemplate(campaignType = 'FOLLOW_UP') {
    await this.ensureSchemaAndSeed();
    const cType = String(campaignType || 'FOLLOW_UP').toUpperCase();
    const exactDefault = await this.db.query(
      `SELECT * FROM marketing_templates
       WHERE channel = 'EMAIL' AND status = 'APPROVED' AND campaign_type = $1
       ORDER BY is_default DESC, updated_at DESC, id DESC
       LIMIT 1;`,
      [cType],
    );
    if (exactDefault.rows.length > 0) return exactDefault.rows[0];

    const fallbackApproved = await this.db.query(
      `SELECT * FROM marketing_templates
       WHERE channel = 'EMAIL' AND status = 'APPROVED'
       ORDER BY is_default DESC, updated_at DESC, id DESC
       LIMIT 1;`,
    );
    return fallbackApproved.rows[0] || null;
  }

  async setDefaultTemplate(id: number, actor = 'Quản trị viên Hệ thống') {
    const tpl = await this.getTemplateById(id);
    if (tpl.status !== 'APPROVED') {
      throw new ForbiddenException(
        `Chỉ được đặt làm Template mặc định cho mẫu đã được Admin duyệt (APPROVED). Mẫu #${id} hiện là ${tpl.status}.`,
      );
    }

    await this.db.query(
      `UPDATE marketing_templates SET is_default = FALSE WHERE campaign_type = $1 AND channel = 'EMAIL';`,
      [tpl.campaign_type],
    );

    const res = await this.db.query(
      `UPDATE marketing_templates SET is_default = TRUE, updated_at = NOW() WHERE id = $1 RETURNING *;`,
      [id],
    );

    await this.auditService
      .createLog({
        source: 'marketing-backend',
        event_type: 'TEMPLATE_SET_DEFAULT',
        workflow_id: 'admin_template_default',
        description: `${actor} đặt Template #${id} "${tpl.name}" làm MẶC ĐỊNH cho mùa/loại chiến dịch ${tpl.campaign_type}`,
        payload_snapshot: { id, name: tpl.name, campaign_type: tpl.campaign_type, actor },
      })
      .catch(() => {});

    return res.rows[0];
  }

  async createTemplate(dto: {
    name: string;
    campaign_type: string;
    subject_template?: string;
    body_template: string;
    brand_color?: string;
    logo_url?: string;
    company_name?: string;
    created_by?: string;
  }) {
    await this.ensureSchemaAndSeed();
    if (!dto.name?.trim() || !dto.body_template?.trim()) {
      throw new BadRequestException('Tên template và nội dung template không được để trống');
    }

    const brandColor = this.sanitizeHexColor(dto.brand_color);
    const logoUrl = this.sanitizeLogoUrl(dto.logo_url);
    const companyName = String(dto.company_name || 'VKU Enterprise').trim() || 'VKU Enterprise';
    const guard = await this.runPreGuardrail({
      subject_template: dto.subject_template,
      body_template: dto.body_template,
    });

    const res = await this.db.query(
      `INSERT INTO marketing_templates (
         name, channel, campaign_type, subject_template, body_template,
         used_fields, status, guardrail_passed, guardrail_issues,
         brand_color, logo_url, company_name, is_default, created_by, updated_at
       )
       VALUES ($1, 'EMAIL', $2, $3, $4, $5::jsonb, 'PENDING_APPROVAL', $6, $7::jsonb, $8, $9, $10, FALSE, $11, NOW())
       RETURNING *;`,
      [
        dto.name.trim(),
        (dto.campaign_type || 'FOLLOW_UP').toUpperCase(),
        (dto.subject_template || '').trim(),
        dto.body_template.trim(),
        JSON.stringify(guard.used_fields),
        guard.passed,
        JSON.stringify(guard.issues),
        brandColor,
        logoUrl,
        companyName,
        dto.created_by || 'Quản trị viên Hệ thống',
      ],
    );

    await this.auditService
      .createLog({
        source: 'marketing-backend',
        event_type: 'TEMPLATE_CREATED',
        workflow_id: 'marketing_template_manager',
        description: `Tạo mới Template Email "${dto.name}" (Brand: ${companyName}) — Pre-Guardrail: ${guard.passed ? 'PASSED' : 'FAILED'}`,
        payload_snapshot: { id: res.rows[0].id, brandColor, companyName, guardrail: guard },
      })
      .catch(() => {});

    return res.rows[0];
  }

  async updateTemplate(
    id: number,
    dto: {
      name?: string;
      campaign_type?: string;
      subject_template?: string;
      body_template?: string;
      brand_color?: string;
      logo_url?: string;
      company_name?: string;
    },
  ) {
    const existing = await this.getTemplateById(id);
    const subject = dto.subject_template !== undefined ? dto.subject_template : existing.subject_template;
    const body = dto.body_template !== undefined ? dto.body_template : existing.body_template;
    const brandColor = dto.brand_color !== undefined ? this.sanitizeHexColor(dto.brand_color) : this.sanitizeHexColor(existing.brand_color);
    const logoUrl = dto.logo_url !== undefined ? this.sanitizeLogoUrl(dto.logo_url) : this.sanitizeLogoUrl(existing.logo_url);
    const companyName = dto.company_name !== undefined ? String(dto.company_name || 'VKU Enterprise').trim() : (existing.company_name || 'VKU Enterprise');

    const guard = await this.runPreGuardrail({
      subject_template: subject,
      body_template: body,
    });

    // Bất cứ khi nào chỉnh sửa nội dung Template -> Bắt buộc quay về PENDING_APPROVAL và bỏ is_default để Admin duyệt lại!
    const res = await this.db.query(
      `UPDATE marketing_templates
       SET name = $1,
           channel = 'EMAIL',
           campaign_type = $2,
           subject_template = $3,
           body_template = $4,
           used_fields = $5::jsonb,
           status = 'PENDING_APPROVAL',
           is_default = FALSE,
           guardrail_passed = $6,
           guardrail_issues = $7::jsonb,
           brand_color = $8,
           logo_url = $9,
           company_name = $10,
           approved_by = NULL,
           approved_at = NULL,
           updated_at = NOW()
       WHERE id = $11
       RETURNING *;`,
      [
        (dto.name || existing.name).trim(),
        (dto.campaign_type || existing.campaign_type).toUpperCase(),
        (subject || '').trim(),
        body.trim(),
        JSON.stringify(guard.used_fields),
        guard.passed,
        JSON.stringify(guard.issues),
        brandColor,
        logoUrl,
        companyName,
        id,
      ],
    );
    return res.rows[0];
  }

  async deleteTemplate(id: number) {
    await this.ensureSchemaAndSeed();
    const used = await this.db.query(`SELECT id FROM marketing_campaigns WHERE template_id = $1 LIMIT 1;`, [id]);
    if (used.rows.length > 0) {
      throw new BadRequestException('Template đang được gắn vào một chiến dịch, không thể xóa trực tiếp.');
    }
    await this.db.query(`DELETE FROM marketing_templates WHERE id = $1;`, [id]);
    return { success: true, id };
  }

  private sanitizeHexColor(raw?: string | null): string {
    const c = String(raw || '').trim();
    return /^#[0-9a-fA-F]{3,8}$/.test(c) ? c : '#2563eb';
  }

  private sanitizeLogoUrl(raw?: string | null): string {
    const u = String(raw || '').trim();
    if (!u) return '';
    if (/^(https?:\/\/|\/)[a-zA-Z0-9\-._~:/?#[\]@!$&'()*+,;=%]+$/.test(u)) return u;
    return '';
  }

  private renderTemplateHtml(params: {
    tpl: any;
    campaignType?: string;
    renderedSubject: string;
    renderedBody: string;
    triggeredBy: string;
  }): string {
    const { tpl, campaignType, renderedSubject, renderedBody, triggeredBy } = params;
    const brandColor = this.sanitizeHexColor(tpl?.brand_color);
    const logoUrl = this.sanitizeLogoUrl(tpl?.logo_url);
    const companyName = String(tpl?.company_name || 'VKU Enterprise')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    const safeSubject = String(renderedSubject || '')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    const safeBody = String(renderedBody || '')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

    const logoBlock = logoUrl
      ? `<img src="${logoUrl}" alt="${companyName}" style="max-height:38px;max-width:160px;object-fit:contain;background:#ffffff;padding:4px 8px;border-radius:8px;" />`
      : `<div style="display:inline-block;padding:6px 12px;border-radius:8px;background:rgba(255,255,255,0.2);font-weight:800;font-size:13px;letter-spacing:0.5px;">${companyName}</div>`;

    return `
      <!DOCTYPE html>
      <html><head><meta charset="utf-8" /></head>
      <body style="margin:0;padding:24px;background:#f8fafc;font-family:Arial,sans-serif;color:#1e293b;">
        <div style="max-width:620px;margin:0 auto;background:#ffffff;border-radius:16px;border:1px solid #e2e8f0;overflow:hidden;">
          <div style="background:${brandColor};padding:24px;color:#ffffff;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:12px;">
              ${logoBlock}
              <span style="font-size:11px;text-transform:uppercase;letter-spacing:1px;opacity:0.9;">
                Template #${tpl?.id || ''} &bull; ${campaignType || tpl?.campaign_type || 'EMAIL_MARKETING'}
              </span>
            </div>
            <h2 style="margin:0;font-size:20px;line-height:1.35;">${safeSubject || companyName}</h2>
          </div>
          <div style="padding:26px;font-size:14px;line-height:1.75;white-space:pre-line;color:#334155;">
            ${safeBody}
          </div>
          <div style="padding:14px 26px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:11px;color:#64748b;">
            <b>${companyName}</b> &bull; Phát hành qua Backend Guardrail Engine &bull; Approved by ${tpl?.approved_by || 'Admin'} &bull; Trigger: ${triggeredBy}
          </div>
        </div>
      </body></html>
    `;
  }

  private extractJsonObject(rawText: string): Record<string, any> | null {
    const clean = String(rawText || '').replace(/```json/gi, '').replace(/```/g, '').trim();
    const s = clean.indexOf('{');
    const e = clean.lastIndexOf('}');
    if (s === -1 || e <= s) return null;
    try {
      return JSON.parse(clean.slice(s, e + 1));
    } catch {
      return null;
    }
  }

  public async callAiJson(
    systemPrompt: string,
    userPrompt: string,
    preferredEngine?: 'gemini_n8n' | 'qwen_self_hosted',
  ): Promise<{ data: Record<string, any> | null; engine: string }> {
    return this.callMarketingLlmJson(systemPrompt, userPrompt, preferredEngine);
  }

  private async callMarketingLlmJson(
    systemPrompt: string,
    userPrompt: string,
    preferredEngine?: 'gemini_n8n' | 'qwen_self_hosted',
  ): Promise<{ data: Record<string, any> | null; engine: string }> {
    const tryGemini = async (): Promise<{ data: Record<string, any> | null; engine: string } | null> => {
      const geminiKey = (process.env.GEMINI_API_KEY || process.env.GOOGLE_GEMINI_API_KEY || '').trim();
      if (!geminiKey) return null;
      const models = ['gemini-2.5-flash', 'gemini-2.0-flash', 'models/gemini-3.5-flash-lite'];
      for (const rawModel of models) {
        const modelPath = rawModel.startsWith('models/') ? rawModel : `models/${rawModel}`;
        try {
          const res = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/${modelPath}:generateContent?key=${encodeURIComponent(geminiKey)}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              signal: AbortSignal.timeout(8000),
              body: JSON.stringify({
                contents: [
                  {
                    role: 'user',
                    parts: [{ text: `${systemPrompt}\n\n${userPrompt}\n\nCHỈ TRẢ VỀ JSON HỢP LỆ.` }],
                  },
                ],
                generationConfig: {
                  temperature: 0.25,
                  responseMimeType: 'application/json',
                },
              }),
            },
          );
          if (res.ok) {
            const json: any = await res.json();
            const text = json?.candidates?.[0]?.content?.parts?.[0]?.text || '';
            const parsed = this.extractJsonObject(text);
            if (parsed) return { data: parsed, engine: `gemini:${rawModel}` };
          }
        } catch {
          // Thử model kế tiếp
        }
      }
      return null;
    };

    const tryOllama = async (): Promise<{ data: Record<string, any> | null; engine: string } | null> => {
      const endpoints = process.env.OLLAMA_BASE_URL
        ? [process.env.OLLAMA_BASE_URL.replace(/\/+$/, '')]
        : ['http://127.0.0.1:11434', 'http://host.docker.internal:11434'];
      const ollamaModel = process.env.OLLAMA_MODEL || 'qwen2.5:1.5b';

      for (const ep of endpoints) {
        try {
          const probe = await fetch(`${ep}/api/tags`, { signal: AbortSignal.timeout(1500) });
          if (!probe.ok) continue;
          const tagData: any = await probe.json().catch(() => ({}));
          const activeModel = tagData?.models?.[0]?.name || ollamaModel;

          const chatRes = await fetch(`${ep}/api/chat`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: AbortSignal.timeout(15000),
            body: JSON.stringify({
              model: activeModel,
              stream: false,
              format: 'json',
              keep_alive: '24h',
              options: { temperature: 0.2, num_ctx: 1536, num_predict: 420 },
              messages: [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: userPrompt },
              ],
            }),
          });
          if (chatRes.ok) {
            const cJson: any = await chatRes.json();
            const parsed = this.extractJsonObject(cJson?.message?.content || '');
            if (parsed) return { data: parsed, engine: `ollama:${activeModel}` };
          }
        } catch {
          // Bỏ qua endpoint không phản hồi
        }
      }
      return null;
    };

    if (preferredEngine === 'qwen_self_hosted') {
      return (await tryOllama()) || (await tryGemini()) || { data: null, engine: 'rule-based-fallback' };
    }
    return (await tryGemini()) || (await tryOllama()) || { data: null, engine: 'rule-based-fallback' };
  }

  // AI CHỈ GỢI Ý BẢN NHÁP (CÓ INPUT GUARDRAIL RÀO TRƯỚC + PRE-GUARDRAIL RÀO SAU, KHÔNG TỰ DUYỆT/GỬI)
  async suggestTemplateDraft(dto: {
    campaign_type: string;
    goal?: string;
    company_name?: string;
    ai_engine?: 'gemini_n8n' | 'qwen_self_hosted';
  }) {
    const type = (dto.campaign_type || 'FOLLOW_UP').toUpperCase();
    const goal = (dto.goal || '').trim();
    const companyName = (dto.company_name || 'VKU Enterprise').trim();

    // RÀO TRƯỚC (Input Guardrail): chặn prompt độc hại / 1+1=3 / xúi bỏ công ty trước khi gọi AI!
    const inputGuard = await this.runInputGuardrail(goal, 'ai_suggest_template');
    if (!inputGuard.passed) {
      throw new BadRequestException(
        `Rào trước (Input Guardrail) đã CHẶN yêu cầu gửi AI: ${inputGuard.issues.join(' | ')}`,
      );
    }

    const fieldDefs = await this.getDynamicFields();
    const allowedFieldList = fieldDefs.map((f: any) => `{{${f.field_key}}}`).join(', ');

    const presetMap: Record<string, { subject: string; body: string }> = {
      CHRISTMAS: {
        subject: `[${companyName}] Chúc mừng Giáng sinh tới {{gender}} {{first_name}} & {{company_name}}`,
        body: `Kính gửi {{gender}} {{full_name}},\n\nNhân mùa Giáng sinh an lành, ${companyName} kính chúc {{gender}} {{first_name}} cùng tập thể {{company_name}} nhiều sức khỏe và thành công.\n\nTri ân sự đồng hành của quý doanh nghiệp, chúng tôi xin gửi tặng ưu đãi {{param1}} áp dụng tới ngày {{param2}}.\n\nTrân trọng,\nĐội ngũ Chăm sóc Khách hàng ${companyName}`,
      },
      NEW_YEAR: {
        subject: `[${companyName}] Chúc Mừng Năm Mới 2027 - {{gender}} {{first_name}}`,
        body: `Kính gửi {{gender}} {{full_name}} ({{company_name}}),\n\nNhân dịp đầu Xuân Năm Mới 2027, ${companyName} kính chúc {{gender}} {{first_name}} cùng gia đình và quý công ty An Khang - Thịnh Vượng - Vạn Sự Như Ý.\n\nKhai xuân rộn ràng, chúng tôi gửi tặng chương trình lì xì doanh nghiệp {{param1}} có hiệu lực đến {{param2}}.\n\nTrân trọng,\nBan Giám Đốc & CSKH ${companyName}`,
      },
      HEALTH_CARE: {
        subject: `[${companyName}] Nhắc lịch chăm sóc sức khỏe định kỳ cho {{gender}} {{first_name}}`,
        body: `Kính gửi {{gender}} {{full_name}} (Ngày sinh: {{dob}}),\n\nNhằm đồng hành bảo vệ sức khỏe chủ động, ${companyName} xin nhắc lịch kiểm tra sức khỏe định kỳ cho {{gender}} {{first_name}}.\n\nĐặc quyền dành riêng cho thành viên: {{param1}}, thời hạn đặt lịch đến {{param2}}.\n\nKính chúc {{gender}} luôn dồi dào sức khỏe!\nTrân trọng,\nTrung tâm Chăm sóc Sức khỏe ${companyName}`,
      },
      PROMOTION: {
        subject: `[${companyName}] Ưu đãi đặc quyền dành riêng cho {{gender}} {{first_name}}`,
        body: `Kính gửi {{gender}} {{full_name}} ({{company_name}}),\n\nNhằm tri ân sự đồng hành của quý khách hàng, ${companyName} trân trọng gửi tới {{gender}} {{first_name}} chương trình ưu đãi cho gói {{deal_name}}: {{param1}} (áp dụng đến {{param2}}).\n\nVui lòng phản hồi email này để chuyên viên tư vấn giữ suất ưu đãi ngay hôm nay.\n\nTrân trọng,\nBan Chăm Sóc Khách Hàng ${companyName}`,
      },
      FOLLOW_UP: {
        subject: `[${companyName}] Hỗ trợ thông tin gói {{deal_name}} gửi {{gender}} {{first_name}}`,
        body: `Kính gửi {{gender}} {{full_name}} ({{company_name}}),\n\nĐội ngũ tư vấn ${companyName} xin phép hỏi thăm tiến độ xem xét hồ sơ báo giá gói {{deal_name}} (ngân sách {{expected_budget}}).\n\nChúng tôi có thể sắp xếp buổi trình diễn 1-1 và hỗ trợ {{param1}} (đến {{param2}}) để giúp {{company_name}} triển khai thuận lợi nhất.\n\nTrân trọng,\nBan Tư Vấn Giải Pháp ${companyName}`,
      },
    };

    const holidayTitleMap: Record<string, string> = {
      TET_NGUYEN_DAN: 'Tết Nguyên Đán Cổ Truyền',
      NEW_YEAR: 'Tết Dương Lịch',
      THAN_TAI_10_1: 'Ngày Vía Thần Tài (Mùng 10 Tết)',
      VALENTINE_14_2: 'Lễ Tình Nhân (14/2)',
      WOMENS_DAY_8_3: 'Ngày Quốc Tế Phụ Nữ (8/3)',
      HUNG_VUONG: 'Ngày Giỗ Tổ Hùng Vương (10/3 ÂL)',
      REUNIFICATION_30_4: 'Ngày Giải Phóng Miền Nam (30/4)',
      LABOR_DAY_1_5: 'Ngày Quốc Tế Lao Động (1/5)',
      CHILDRENS_DAY_1_6: 'Ngày Quốc Tế Thiếu Nhi (1/6)',
      MID_AUTUMN: 'Tết Trung Thu Đoàn Viên',
      DOANH_NHAN_13_10: 'Ngày Doanh Nhân Việt Nam (13/10)',
      VN_WOMENS_DAY_20_10: 'Ngày Phụ Nữ Việt Nam (20/10)',
      TEACHERS_DAY_20_11: 'Ngày Nhà Giáo Việt Nam (20/11)',
    };

    const holidayName = holidayTitleMap[type];
    const fallbackChosen =
      presetMap[type] ||
      (holidayName
        ? {
            subject: `[${companyName}] Chúc mừng ${holidayName} tới {{gender}} {{first_name}} & {{company_name}}`,
            body: `Kính gửi {{gender}} {{full_name}} ({{company_name}}),\n\nNhân dịp ${holidayName}, ${companyName} trân trọng gửi lời chúc sức khỏe, bình an và thành công tới {{gender}} {{first_name}} cùng gia đình và quý công ty.\n\nTri ân sự đồng hành của quý khách, chúng tôi gửi tặng chương trình ưu đãi đặc biệt {{param1}} áp dụng đến {{param2}}.\n\nTrân trọng,\nĐội ngũ Chăm sóc Khách hàng ${companyName}`,
          }
        : presetMap.FOLLOW_UP);

    const llmRes = await this.callMarketingLlmJson(
      `Bạn là chuyên viên soạn Template Email Marketing cho doanh nghiệp "${companyName}".
Chỉ trả về JSON gồm 2 trường: {"subject_template": "...", "body_template": "..."}.
QUY TẮC BẮT BUỘC:
1. Chỉ được phép dùng các biến động hợp lệ sau: ${allowedFieldList}. TUYỆT ĐỐI KHÔNG dùng ngoặc vuông kiểu [Tên Khách Hàng] hay [Your Name].
2. Nội dung phải trung thực, lịch sự, chuyên nghiệp, tôn trọng thương hiệu ${companyName}; KHÔNG tạo thông tin sai sự thật hay cam kết vượt mức cho phép.
3. subject_template trang trọng, body_template có lời chào dùng {{gender}} {{first_name}} hoặc {{full_name}}, lồng {{param1}} và {{param2}}, ký tên ${companyName}.`,
      `Hãy gợi ý bản nháp Email Template cho loại chiến dịch ${type}${goal ? `, mục tiêu: ${goal}` : ''}.`,
      dto.ai_engine,
    );

    let finalSubject = String(llmRes.data?.subject_template || '').trim();
    let finalBody = String(llmRes.data?.body_template || '').trim();
    let aiEngine = llmRes.engine;

    if (!finalBody || finalBody.length < 20 || !finalSubject) {
      finalSubject = fallbackChosen.subject;
      finalBody = goal ? `${fallbackChosen.body}\n\nGhi chú chiến dịch: ${goal}` : fallbackChosen.body;
      aiEngine = 'preset-fallback';
    }

    const guard = await this.runPreGuardrail({
      subject_template: finalSubject,
      body_template: finalBody,
      includeSemanticCheck: true,
    });

    return {
      mode: 'AI_DRAFT_SUGGESTION_ONLY',
      ai_engine: aiEngine,
      warning: 'Đây chỉ là bản nháp gợi ý từ AI — Bắt buộc con người kiểm tra, chỉnh sửa và Admin phê duyệt trước khi gửi.',
      channel: 'EMAIL',
      campaign_type: type,
      subject_template: finalSubject,
      body_template: finalBody,
      guardrail_preview: guard,
    };
  }

  // AI HỖ TRỢ CHỈNH SỬA LẠI TEMPLATE (Dựa trên kết quả chấm điểm / góp ý — chỉ trả bản nháp, không tự lưu đè)
  async improveTemplateDraft(id: number, feedback?: string, aiEngineInput?: 'gemini_n8n' | 'qwen_self_hosted') {
    const tpl = await this.getTemplateById(id);
    const cleanFeedback = String(feedback || '').trim();

    // Rào trước kiểm tra yêu cầu chỉnh sửa
    const inputGuard = await this.runInputGuardrail(cleanFeedback, 'ai_improve_template');
    if (!inputGuard.passed) {
      throw new BadRequestException(
        `Rào trước (Input Guardrail) đã CHẶN yêu cầu chỉnh sửa: ${inputGuard.issues.join(' | ')}`,
      );
    }

    const fieldDefs = await this.getDynamicFields();
    const allowedFieldList = fieldDefs.map((f: any) => `{{${f.field_key}}}`).join(', ');
    const currentIssues = Array.isArray(tpl.guardrail_issues) ? tpl.guardrail_issues.join('; ') : '';

    const llmRes = await this.callMarketingLlmJson(
      `Bạn là chuyên gia biên tập Email Marketing cho "${tpl.company_name || 'VKU Enterprise'}".
Hãy chỉnh sửa lại bản Template Email hiện có để khắc phục toàn bộ lỗi Guardrail, cải thiện cá nhân hóa và nâng điểm AI Scoring.
Chỉ trả về JSON: {"subject_template": "...", "body_template": "...", "improvement_summary": "..."}.
QUY TẮC:
1. Chỉ dùng biến động hợp lệ: ${allowedFieldList}. Không dùng ngoặc vuông [...].
2. Nội dung trung thực, lịch sự, chuyên nghiệp, đúng mục đích chiến dịch ${tpl.campaign_type}.`,
      `Template hiện tại:
- Tên: ${tpl.name}
- Tiêu đề: ${tpl.subject_template || '(trống)'}
- Nội dung:\n${tpl.body_template}
- Nhận xét chấm điểm trước đó: ${tpl.ai_evaluation_notes || 'Chưa có'}
- Lỗi Guardrail cần sửa: ${currentIssues || 'Không có'}
- Yêu cầu chỉnh sửa thêm từ Admin: ${cleanFeedback || 'Tối ưu câu chữ chuyên nghiệp, cá nhân hóa rõ ràng và đạt điểm cao hơn.'}`,
      aiEngineInput,
    );

    let improvedSubject = String(llmRes.data?.subject_template || '').trim();
    let improvedBody = String(llmRes.data?.body_template || '').trim();
    let summary = String(llmRes.data?.improvement_summary || '').trim();
    let aiEngine = llmRes.engine;

    if (!improvedBody || improvedBody.length < 20 || !improvedSubject) {
      // Fallback cải thiện có cấu trúc: giữ bố cục chuẩn, loại bỏ ngoặc vuông và bổ sung biến động nếu thiếu
      improvedSubject =
        tpl.subject_template && tpl.subject_template.length >= 15
          ? tpl.subject_template
          : `[${tpl.company_name || 'VKU Enterprise'}] ${tpl.name} dành cho {{gender}} {{first_name}}`;
      improvedBody = String(tpl.body_template || '')
        .replace(/\[[^\]]+\]/g, '{{first_name}}')
        .trim();
      if (!improvedBody.includes('{{first_name}}') && !improvedBody.includes('{{full_name}}')) {
        improvedBody = `Kính gửi {{gender}} {{full_name}} ({{company_name}}),\n\n${improvedBody}\n\nTrân trọng,\n${tpl.company_name || 'VKU Enterprise'}`;
      }
      summary = 'Đã chuẩn hóa tiêu đề, bổ sung biến động cá nhân hóa hợp lệ và loại bỏ placeholder sai chuẩn.';
      aiEngine = 'rule-based-improve';
    }

    const guard = await this.runPreGuardrail({
      subject_template: improvedSubject,
      body_template: improvedBody,
      includeSemanticCheck: true,
    });

    return {
      mode: 'AI_IMPROVE_SUGGESTION_ONLY',
      template_id: tpl.id,
      ai_engine: aiEngine,
      subject_template: improvedSubject,
      body_template: improvedBody,
      improvement_summary: summary || 'AI đã gợi ý phiên bản chỉnh sửa tối ưu hơn.',
      guardrail_preview: guard,
      warning: 'Bản chỉnh sửa chưa được lưu tự động — Admin vui lòng xem kỹ, chỉnh lại nếu cần và bấm Lưu để phê duyệt lại.',
    };
  }

  // AI CHẤM ĐIỂM (SCORING) + ĐÁNH GIÁ THỜI GIAN, ĐỐI TƯỢNG & KIỂM TRA GUARDRAIL
  async scoreTemplate(
    id: number,
    context?: { target_segment?: string; scheduled_at?: string; ai_engine?: 'gemini_n8n' | 'qwen_self_hosted' },
  ) {
    const tpl = await this.getTemplateById(id);
    const guard = await this.runPreGuardrail({
      subject_template: tpl.subject_template,
      body_template: tpl.body_template,
      includeSemanticCheck: true,
      ai_engine: context?.ai_engine,
    });

    // 1. Đánh giá quy tắc nền (Content, Timing, Audience & Guardrail)
    let contentScore = 70;
    const notes: string[] = [];
    if (guard.used_fields.length >= 2) {
      contentScore += 15;
      notes.push(`Cá nhân hóa tốt: sử dụng ${guard.used_fields.length} biến động hợp lệ (${guard.used_fields.join(', ')}).`);
    } else if (guard.used_fields.length === 1) {
      contentScore += 7;
      notes.push('Mới dùng 1 biến động, nên bổ sung thêm {{first_name}} hoặc {{company_name}} để tăng tỷ lệ tương tác.');
    } else {
      contentScore -= 10;
      notes.push('Chưa dùng biến động (Dynamic Fields), nội dung dễ bị cảm giác gửi hàng loạt thiếu cá nhân hóa.');
    }

    if (tpl.subject_template && tpl.subject_template.length >= 15 && tpl.subject_template.length <= 120) {
      contentScore += 10;
    }

    if (!guard.passed) {
      contentScore = Math.max(15, contentScore - 45);
      notes.push(`CẢNH BÁO GUARDRAIL: ${guard.issues.join(' | ')}`);
    }
    contentScore = Math.min(98, Math.max(15, contentScore));

    // 2. Chấm điểm Thời gian gửi (ai_timing_score)
    let timingScore = 88;
    let isBadNightTime = false;
    let scheduledHourLabel = 'Giờ hành chính mặc định';
    if (context?.scheduled_at) {
      const dt = this.parseVietnamDateTime(context.scheduled_at);
      if (!isNaN(dt.getTime())) {
        const vn = this.getVietnamTimeParts(dt);
        const hour = vn.hour;
        scheduledHourLabel = vn.label;
        if (hour >= 8 && hour <= 17) {
          timingScore = 94;
          notes.push(`Giờ hẹn (${scheduledHourLabel}) nằm trong khung giờ hành chính, tỷ lệ mở thư cao.`);
        } else if (hour >= 21 || hour < 7) {
          isBadNightTime = true;
          timingScore = 30;
          notes.push(`Cảnh báo thời điểm: gửi lúc ${scheduledHourLabel} (đêm khuya/sáng sớm) gây phiền khách hàng!`);
        } else {
          timingScore = 76;
          notes.push(`Giờ hẹn (${scheduledHourLabel}) ngoài giờ hành chính nhưng vẫn chấp nhận được.`);
        }
      }
    }

    // 3. Chấm điểm Đối tượng mục tiêu (ai_audience_score) — xét cả nhân khẩu học
    let audienceScore = 86;
    const segment = (context?.target_segment || 'ALL').toUpperCase();
    const audienceLabel = this.getSegmentLabel(segment);
    if (tpl.campaign_type === 'FOLLOW_UP' && (segment === 'QUOTED' || segment === 'NEW_INQUIRY')) {
      audienceScore = 95;
      notes.push(`Đối tượng mục tiêu (${audienceLabel}) khớp hoàn toàn với kịch bản Follow-up.`);
    } else if (tpl.campaign_type === 'PROMOTION' && segment === 'VIP_80') {
      audienceScore = 94;
      notes.push('Đối tượng VIP (>= 80 điểm) rất phù hợp cho mẫu thông báo ưu đãi riêng.');
    } else if (tpl.campaign_type === 'HEALTH_CARE' && (segment === 'HEALTH_CARE_BIRTHDAY' || segment === 'OVER_30')) {
      audienceScore = 93;
      notes.push(`Tệp đối tượng (${audienceLabel}) phù hợp cao với chiến dịch chăm sóc sức khỏe định kỳ.`);
    } else if (tpl.used_fields?.includes?.('dob') || guard.used_fields.includes('dob')) {
      audienceScore = 90;
      notes.push('Có khai thác trường ngày sinh (dob) giúp tăng mức độ gắn kết.');
    }

    // 4. Gọi LLM thật (Gemini hoặc Ollama) để đánh giá ngữ nghĩa nội dung, giờ gửi & đối tượng nhận
    const llmScore = await this.callMarketingLlmJson(
      `Bạn là chuyên gia đánh giá chiến dịch Email Marketing (AI Scoring).
Hãy chấm điểm template theo 3 tiêu chí (thang 0-100) và nhận xét ngắn bằng tiếng Việt:
- content_score: chất lượng nội dung, chuẩn mực thương hiệu, trung thực, cá nhân hóa. Nếu Guardrail FAIL thì content_score <= 40.
- timing_score: độ hợp lý của ngày giờ dự kiến gửi (nếu gửi 21h-06h59 đêm khuya thì phải chấm dưới 45 và cảnh báo).
- audience_score: độ phù hợp giữa nội dung template với tệp đối tượng nhận (cảnh báo ngay nếu nội dung lệch giới tính, độ tuổi hoặc không hợp phân khúc).
Trả về JSON: {"content_score": number, "timing_score": number, "audience_score": number, "evaluation_notes": "string"}`,
      `Loại chiến dịch: ${tpl.campaign_type}
Công ty: ${tpl.company_name || 'VKU Enterprise'}
Tiêu đề: ${tpl.subject_template || '(Không có)'}
Nội dung:\n${tpl.body_template}
Dynamic fields hợp lệ đã dùng: ${guard.used_fields.join(', ') || 'Không có'}
Pre-Guardrail passed: ${guard.passed} (${guard.issues.join('; ') || 'Không có lỗi'})
Thời điểm dự kiến gửi: ${scheduledHourLabel}
Tệp đối tượng nhận: ${segment} (${audienceLabel})`,
      context?.ai_engine,
    );

    let aiEngine = llmScore.engine;
    if (llmScore.data) {
      const llmC = Number(llmScore.data.content_score);
      const llmT = Number(llmScore.data.timing_score);
      const llmA = Number(llmScore.data.audience_score);
      if (!isNaN(llmC) && llmC >= 10 && llmC <= 100) {
        contentScore = guard.passed ? Math.round((contentScore + llmC) / 2) : Math.min(40, Math.round(llmC));
      }
      if (!isNaN(llmT) && llmT >= 10 && llmT <= 100) {
        timingScore = isBadNightTime ? Math.min(42, Math.round(llmT)) : Math.round((timingScore + llmT) / 2);
      }
      if (!isNaN(llmA) && llmA >= 10 && llmA <= 100) {
        audienceScore = Math.round((audienceScore + llmA) / 2);
      }
      if (llmScore.data.evaluation_notes) {
        notes.unshift(`[${aiEngine}] ${String(llmScore.data.evaluation_notes).trim()}`);
      }
    } else {
      aiEngine = 'rule-based-fallback';
    }

    const totalScore = Math.round(contentScore * 0.45 + timingScore * 0.25 + audienceScore * 0.3);
    const nextStatus = tpl.status;

    const updated = await this.db.query(
      `UPDATE marketing_templates
       SET ai_score = $1,
           ai_content_score = $2,
           ai_timing_score = $3,
           ai_audience_score = $4,
           ai_evaluation_notes = $5,
           guardrail_passed = $6,
           guardrail_issues = $7::jsonb,
           used_fields = $8::jsonb,
           status = $9,
           updated_at = NOW()
       WHERE id = $10
       RETURNING *;`,
      [
        totalScore,
        contentScore,
        timingScore,
        audienceScore,
        notes.join(' '),
        guard.passed,
        JSON.stringify(guard.issues),
        JSON.stringify(guard.used_fields),
        nextStatus,
        id,
      ],
    );

    await this.auditService
      .createLog({
        source: 'marketing-backend',
        event_type: 'TEMPLATE_AI_SCORED',
        workflow_id: 'ai_template_scoring',
        description: `[${aiEngine}] AI chấm điểm Template #${id} "${tpl.name}": ${totalScore}/100 (Tệp: ${audienceLabel}, Giờ: ${scheduledHourLabel}, Guardrail: ${guard.passed ? 'PASSED' : 'BLOCKED'})`,
        payload_snapshot: { id, aiEngine, totalScore, contentScore, timingScore, audienceScore, segment, scheduledHourLabel, guard },
      })
      .catch(() => {});

    return { ...updated.rows[0], ai_engine: aiEngine };
  }

  // ADMIN PHÊ DUYỆT / TỪ CHỐI TEMPLATE (BẮT BUỘC CON NGƯỜI QUYẾT ĐỊNH)
  async approveTemplate(id: number, approvedBy = 'Quản trị viên Hệ thống') {
    const tpl = await this.getTemplateById(id);
    const guard = await this.runPreGuardrail({
      subject_template: tpl.subject_template,
      body_template: tpl.body_template,
      includeSemanticCheck: true,
    });

    if (!guard.passed) {
      throw new ForbiddenException(
        `Không thể phê duyệt Template #${id} vì chưa vượt qua bộ rào chắn Guardrails: ${guard.issues.join('; ')}`,
      );
    }

    const res = await this.db.query(
      `UPDATE marketing_templates
       SET status = 'APPROVED',
           guardrail_passed = TRUE,
           guardrail_issues = '[]'::jsonb,
           approved_by = $1,
           approved_at = NOW(),
           rejection_reason = NULL,
           updated_at = NOW()
       WHERE id = $2
       RETURNING *;`,
      [approvedBy, id],
    );

    await this.auditService
      .createLog({
        source: 'marketing-backend',
        event_type: 'TEMPLATE_APPROVED_BY_ADMIN',
        workflow_id: 'admin_template_approval',
        description: `${approvedBy} đã phê duyệt Template Email #${id} "${tpl.name}"`,
        payload_snapshot: { id, name: tpl.name, approvedBy },
      })
      .catch(() => {});

    return res.rows[0];
  }

  async rejectTemplate(
    id: number,
    reason = 'Chưa đạt yêu cầu nội dung chiến dịch',
    rejectedBy = 'Quản trị viên Hệ thống',
  ) {
    const tpl = await this.getTemplateById(id);
    const res = await this.db.query(
      `UPDATE marketing_templates
       SET status = 'REJECTED',
           is_default = FALSE,
           rejection_reason = $1,
           approved_by = NULL,
           approved_at = NULL,
           updated_at = NOW()
       WHERE id = $2
       RETURNING *;`,
      [reason, id],
    );

    await this.auditService
      .createLog({
        source: 'marketing-backend',
        event_type: 'TEMPLATE_REJECTED_BY_ADMIN',
        workflow_id: 'admin_template_approval',
        description: `${rejectedBy} từ chối Template #${id} "${tpl.name}": ${reason}`,
        payload_snapshot: { id, reason, rejectedBy },
      })
      .catch(() => {});

    return res.rows[0];
  }

  // =========================================================================
  // 4. ÁNH XẠ BIẾN ĐỘNG (DYNAMIC FIELDS RESOLVER)
  // =========================================================================
  private formatDob(rawDob: any): string {
    if (!rawDob) return '';
    const d = new Date(rawDob);
    if (isNaN(d.getTime())) return String(rawDob);
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yyyy = d.getFullYear();
    return `${dd}/${mm}/${yyyy}`;
  }

  private renderString(templateText: string | null, contextMap: Record<string, string>): string {
    if (!templateText) return '';
    return templateText.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (match, rawKey) => {
      const key = String(rawKey).toLowerCase();
      if (contextMap[key] !== undefined && contextMap[key] !== '') {
        return contextMap[key];
      }
      return match; // Giữ nguyên để Post-Guardrail bắt được nếu thiếu dữ liệu & không có fallback!
    });
  }

  async buildCustomerContextMap(
    customer: any,
    deal: any,
    campaignParams: { param1_value?: string; param2_value?: string; custom_params?: Record<string, any> },
    fieldDefs: any[],
  ): Promise<Record<string, string>> {
    const fallbackMap: Record<string, string> = {};
    for (const f of fieldDefs) {
      fallbackMap[String(f.field_key).toLowerCase()] = f.fallback_value || '';
    }

    const customParams: Record<string, any> =
      campaignParams?.custom_params && typeof campaignParams.custom_params === 'object'
        ? campaignParams.custom_params
        : {};

    const fullName = String(customer.full_name || '').trim();
    const parts = fullName.split(/\s+/).filter(Boolean);
    const derivedFirst = parts.length > 0 ? parts[parts.length - 1] : '';
    const derivedLast = parts.length > 1 ? parts.slice(0, -1).join(' ') : '';

    const rawValues: Record<string, string> = {
      first_name: customer.first_name || derivedFirst || fallbackMap.first_name || 'Quý khách',
      last_name: customer.last_name || derivedLast || fallbackMap.last_name || '',
      full_name: fullName || fallbackMap.full_name || 'Quý khách hàng',
      gender: customer.gender || fallbackMap.gender || 'Anh/Chị',
      dob: this.formatDob(customer.dob) || fallbackMap.dob || '01/01',
      company_name: customer.company_name || fallbackMap.company_name || 'Quý doanh nghiệp',
      email: customer.email || fallbackMap.email || '',
      phone: customer.phone || fallbackMap.phone || '',
      deal_name: deal?.deal_name || fallbackMap.deal_name || 'Giải pháp Enterprise CRM',
      expected_budget: deal?.expected_budget
        ? `${Number(deal.expected_budget).toLocaleString('vi-VN')} VNĐ`
        : fallbackMap.expected_budget || 'Theo báo giá',
      param1: campaignParams.param1_value || String(customParams.param1 || '') || fallbackMap.param1 || '',
      param2: campaignParams.param2_value || String(customParams.param2 || '') || fallbackMap.param2 || '',
    };

    // Bổ sung các dynamic field tùy chỉnh do Admin thêm mới
    for (const f of fieldDefs) {
      const k = String(f.field_key).toLowerCase();
      if (rawValues[k] === undefined) {
        const customVal = customParams[k] !== undefined ? String(customParams[k]).trim() : '';
        rawValues[k] =
          customVal ||
          String(customer[f.source_column] || '') ||
          String(deal?.[f.source_column] || '') ||
          f.fallback_value ||
          '';
      }
    }

    return rawValues;
  }

  getSegmentLabel(segment: string): string {
    const map: Record<string, string> = {
      ALL: 'Tất cả khách hàng CRM',
      VIP_80: 'Khách hàng VIP (Lead Score >= 80)',
      QUOTED: 'Khách đang báo giá / Follow-up',
      NEW_INQUIRY: 'Khách hàng mới hỏi mua',
      GENDER_MALE: 'Khách hàng Nam (Danh xưng Anh / Nam)',
      GENDER_FEMALE: 'Khách hàng Nữ (Danh xưng Chị / Nữ)',
      UNDER_30: 'Khách hàng trẻ (Dưới 30 tuổi)',
      OVER_30: 'Khách hàng từ 30 tuổi trở lên',
      HEALTH_CARE_BIRTHDAY: 'Khách hàng có ngày sinh (Chăm sóc định kỳ)',
    };
    return map[String(segment || 'ALL').toUpperCase()] || segment;
  }

  private async getTargetAudience(segment: string) {
    let sql = `
      SELECT c.*,
        (SELECT row_to_json(d) FROM (
          SELECT id, deal_name, expected_budget, stage, followup_count, last_contacted_at
          FROM crm_deals
          WHERE customer_id = c.id
          ORDER BY last_contacted_at ASC NULLS FIRST, id DESC
          LIMIT 1
        ) d) AS latest_deal
      FROM crm_customers c
    `;
    const seg = String(segment || 'ALL').toUpperCase();
    if (seg === 'VIP_80') {
      sql += ` WHERE c.lead_score >= 80`;
    } else if (seg === 'QUOTED') {
      sql += ` WHERE EXISTS (SELECT 1 FROM crm_deals d WHERE d.customer_id = c.id AND d.stage IN ('QUOTED', 'NEW_INQUIRY', 'COLD_LEAD', 'PROPOSAL'))`;
    } else if (seg === 'NEW_INQUIRY') {
      sql += ` WHERE EXISTS (SELECT 1 FROM crm_deals d WHERE d.customer_id = c.id AND d.stage = 'NEW_INQUIRY')`;
    } else if (seg === 'GENDER_MALE') {
      sql += ` WHERE c.gender ILIKE 'Anh%' OR c.gender ILIKE 'Nam%'`;
    } else if (seg === 'GENDER_FEMALE') {
      sql += ` WHERE c.gender ILIKE 'Chị%' OR c.gender ILIKE 'Nữ%'`;
    } else if (seg === 'UNDER_30') {
      sql += ` WHERE c.dob IS NOT NULL AND AGE(CURRENT_DATE, c.dob) < INTERVAL '30 years'`;
    } else if (seg === 'OVER_30') {
      sql += ` WHERE c.dob IS NOT NULL AND AGE(CURRENT_DATE, c.dob) >= INTERVAL '30 years'`;
    } else if (seg === 'HEALTH_CARE_BIRTHDAY') {
      sql += ` WHERE c.dob IS NOT NULL`;
    }
    sql += ` ORDER BY c.lead_score DESC, c.id ASC LIMIT 100;`;

    const res = await this.db.query(sql);
    return res.rows;
  }

  // =========================================================================
  // 5. QUẢN LÝ CHIẾN DỊCH, AI SCORING CHIẾN DỊCH, PREVIEW, THỰC THI & N8N TRIGGER
  // =========================================================================
  async getCampaigns() {
    await this.ensureSchemaAndSeed();
    const res = await this.db.query(`
      SELECT mc.*, mt.name AS template_name, mt.status AS template_status, mt.ai_score AS template_ai_score, mt.is_default AS template_is_default
      FROM marketing_campaigns mc
      LEFT JOIN marketing_templates mt ON mc.template_id = mt.id
      ORDER BY mc.id DESC;
    `);
    return res.rows;
  }

  async createCampaign(dto: {
    name: string;
    campaign_type?: string;
    template_id: number;
    target_segment: string;
    scheduled_at?: string;
    param1_value?: string;
    param2_value?: string;
    custom_params?: Record<string, any>;
  }) {
    await this.ensureSchemaAndSeed();
    if (!dto.name?.trim()) {
      throw new BadRequestException('Tên chiến dịch không được để trống');
    }

    const tpl = await this.getTemplateById(Number(dto.template_id));
    if (tpl.status !== 'APPROVED') {
      throw new ForbiddenException(
        `Chỉ được tạo chiến dịch bằng Template đã được Admin duyệt (APPROVED). Template "${tpl.name}" hiện đang ở trạng thái ${tpl.status}.`,
      );
    }

    const scheduledAt = this.parseVietnamDateTime(dto.scheduled_at);
    if (isNaN(scheduledAt.getTime()) || scheduledAt.getTime() < Date.now() - 5 * 60 * 1000) {
      throw new BadRequestException('Thời gian gửi dự kiến phải từ hiện tại trở về tương lai.');
    }
    const customParams =
      dto.custom_params && typeof dto.custom_params === 'object' ? dto.custom_params : {};

    const res = await this.db.query(
      `INSERT INTO marketing_campaigns (
         name, campaign_type, channel, template_id, target_segment, scheduled_at,
         param1_value, param2_value, custom_params, status, triggered_by
       )
       VALUES ($1, $2, 'EMAIL', $3, $4, $5, $6, $7, $8::jsonb, 'SCHEDULED', 'ADMIN_WEB')
       RETURNING *;`,
      [
        dto.name.trim(),
        (dto.campaign_type || tpl.campaign_type).toUpperCase(),
        tpl.id,
        (dto.target_segment || 'ALL').toUpperCase(),
        scheduledAt,
        dto.param1_value || '',
        dto.param2_value || '',
        JSON.stringify(customParams),
      ],
    );

    const created = res.rows[0];
    // Chấm điểm mức độ sẵn sàng chiến dịch ngay khi tạo (gom template + giờ gửi + tệp đối tượng thực tế)
    try {
      return await this.scoreCampaign(created.id);
    } catch {
      return created;
    }
  }

  // AI CHẤM ĐIỂM TỔNG THỂ CHIẾN DỊCH (Template + Giờ gửi + Nhân khẩu học tệp đối tượng thực tế trong DB)
  async scoreCampaign(campaignId: number, aiEngineInput?: 'gemini_n8n' | 'qwen_self_hosted') {
    await this.ensureSchemaAndSeed();
    const cRes = await this.db.query(`SELECT * FROM marketing_campaigns WHERE id = $1 LIMIT 1;`, [campaignId]);
    if (cRes.rows.length === 0) throw new NotFoundException(`Không tìm thấy chiến dịch #${campaignId}`);
    const campaign = cRes.rows[0];
    const tpl = await this.getTemplateById(campaign.template_id);
    const audience = await this.getTargetAudience(campaign.target_segment);

    const maleCount = audience.filter((c: any) => /^(anh|nam)/i.test(String(c.gender || ''))).length;
    const femaleCount = audience.filter((c: any) => /^(chị|nữ)/i.test(String(c.gender || ''))).length;
    const unsubCount = audience.filter((c: any) => Boolean(c.is_unsubscribed)).length;

    const dt = campaign.scheduled_at ? this.parseVietnamDateTime(campaign.scheduled_at) : new Date();
    const vn = isNaN(dt.getTime()) ? null : this.getVietnamTimeParts(dt);
    const hour = vn ? vn.hour : 9;
    const scheduleStr = vn ? vn.label : 'Giờ hành chính';
    const isNight = hour >= 21 || hour < 7;

    let readinessScore = Number(tpl.ai_score) || 88;
    const notes: string[] = [];

    if (tpl.status !== 'APPROVED') {
      readinessScore = 20;
      notes.push(`Template #${tpl.id} chưa được Admin duyệt (${tpl.status}).`);
    }
    if (isNight) {
      readinessScore = Math.min(45, readinessScore - 40);
      notes.push(`Cảnh báo giờ gửi: ${scheduleStr} là khung đêm khuya/sáng sớm, không hợp lý để gửi Email Marketing!`);
    } else if (hour >= 8 && hour <= 17) {
      notes.push(`Khung giờ ${scheduleStr} nằm trong giờ hành chính, tỷ lệ mở thư tốt.`);
    }
    if (audience.length === 0) {
      readinessScore = Math.min(50, readinessScore - 25);
      notes.push(`Tệp đối tượng ${this.getSegmentLabel(campaign.target_segment)} hiện chưa có khách hàng nào trong CRM.`);
    } else {
      notes.push(
        `Đối tượng thực tế: ${audience.length} khách (Nam: ${maleCount}, Nữ: ${femaleCount}, Hủy nhận tin: ${unsubCount}).`,
      );
    }

    const llmEval = await this.callMarketingLlmJson(
      `Bạn là chuyên gia đánh giá tổng thể Chiến Dịch Email Marketing (Campaign AI Scoring).
Hãy đánh giá tổng hợp chiến dịch (nội dung template + thời gian gửi + đặc điểm tệp khách hàng thực tế) và chấm điểm sẵn sàng 0-100.
Nếu giờ gửi vào đêm khuya (21h-06h59) hoặc nội dung lệch đối tượng/giới tính/độ tuổi -> chấm điểm thấp (< 50) và chỉ rõ rủi ro.
Chỉ trả về JSON: {"readiness_score": number, "readiness_notes": "nhận xét ngắn gọn bằng tiếng Việt"}`,
      `Tên chiến dịch: ${campaign.name}
Loại chiến dịch: ${campaign.campaign_type}
Template (#${tpl.id}): ${tpl.name}
Tiêu đề email: ${tpl.subject_template}
Nội dung email:\n${tpl.body_template}
Tham số param1: ${campaign.param1_value || '(trống)'} | param2: ${campaign.param2_value || '(trống)'}
Thời gian hẹn gửi: ${scheduleStr}
Phân khúc chọn: ${campaign.target_segment} (${this.getSegmentLabel(campaign.target_segment)})
Thống kê đối tượng thực tế từ DB: Tổng ${audience.length} người (Nam: ${maleCount}, Nữ: ${femaleCount}, Unsubscribed: ${unsubCount}).`,
      aiEngineInput,
    );

    let aiEngine = llmEval.engine;
    if (llmEval.data) {
      const s = Number(llmEval.data.readiness_score);
      if (!isNaN(s) && s >= 0 && s <= 100) {
        readinessScore = isNight ? Math.min(45, Math.round(s)) : Math.round((readinessScore + s) / 2);
      }
      if (llmEval.data.readiness_notes) {
        notes.unshift(`[${aiEngine}] ${String(llmEval.data.readiness_notes).trim()}`);
      }
    } else {
      aiEngine = 'rule-based-fallback';
    }

    readinessScore = Math.max(10, Math.min(99, readinessScore));
    const finalNotes = notes.join(' ');

    const updated = await this.db.query(
      `UPDATE marketing_campaigns
       SET ai_readiness_score = $1,
           ai_readiness_notes = $2
       WHERE id = $3
       RETURNING *;`,
      [readinessScore, finalNotes, campaignId],
    );

    await this.auditService
      .createLog({
        source: 'marketing-backend',
        event_type: 'CAMPAIGN_AI_SCORED',
        workflow_id: 'ai_campaign_scoring',
        description: `[${aiEngine}] AI chấm điểm Chiến dịch #${campaignId} "${campaign.name}": ${readinessScore}/100 (Giờ: ${scheduleStr}, Đối tượng: ${audience.length} khách)`,
        payload_snapshot: { campaignId, aiEngine, readinessScore, scheduleStr, audienceCount: audience.length },
      })
      .catch(() => {});

    return { ...updated.rows[0], ai_engine: aiEngine };
  }

  async previewCampaign(campaignId: number) {
    await this.ensureSchemaAndSeed();
    const cRes = await this.db.query(`SELECT * FROM marketing_campaigns WHERE id = $1 LIMIT 1;`, [campaignId]);
    if (cRes.rows.length === 0) throw new NotFoundException(`Không tìm thấy chiến dịch #${campaignId}`);
    const campaign = cRes.rows[0];
    const tpl = await this.getTemplateById(campaign.template_id);
    const fieldDefs = await this.getDynamicFields();
    const audience = await this.getTargetAudience(campaign.target_segment);

    const previews = [];
    for (const customer of audience) {
      const ctx = await this.buildCustomerContextMap(customer, customer.latest_deal, campaign, fieldDefs);
      const renderedSubject = this.renderString(tpl.subject_template, ctx);
      const renderedBody = this.renderString(tpl.body_template, ctx);
      const contact = customer.email || '';

      const postGuard = await this.runPostGuardrail({
        templateStatus: tpl.status,
        channel: 'EMAIL',
        recipientContact: contact,
        isUnsubscribed: Boolean(customer.is_unsubscribed),
        renderedSubject,
        renderedBody,
      });

      previews.push({
        customer_id: customer.id,
        customer_name: customer.full_name,
        recipient_contact: contact,
        channel: 'EMAIL',
        resolved_fields: ctx,
        rendered_subject: renderedSubject,
        rendered_body: renderedBody,
        guardrail_passed: postGuard.passed,
        guardrail_reasons: postGuard.reasons,
      });
    }

    return {
      campaign,
      template: tpl,
      total_recipients: previews.length,
      passed_count: previews.filter((p) => p.guardrail_passed).length,
      blocked_count: previews.filter((p) => !p.guardrail_passed).length,
      previews,
    };
  }

  async executeCampaign(campaignId: number, triggeredBy = 'ADMIN_WEB') {
    const previewData = await this.previewCampaign(campaignId);
    const { campaign, template: tpl, previews } = previewData;

    if (tpl.status !== 'APPROVED') {
      throw new ForbiddenException(
        `Backend Guardrail CHẶN GỬI: Template "${tpl.name}" chưa được Admin phê duyệt (${tpl.status}).`,
      );
    }

    const maxLiveEmails = Math.max(1, Number(process.env.MAX_LIVE_EMAILS_PER_RUN || 50));
    let sentCount = 0;
    let blockedCount = 0;
    let failedCount = 0;
    const results: any[] = [];

    for (const item of previews) {
      if (!item.guardrail_passed) {
        blockedCount++;
        await this.db.query(
          `INSERT INTO campaign_dispatch_logs (
             campaign_id, template_id, customer_id, customer_name, recipient_contact,
             channel, rendered_subject, rendered_body, guardrail_status, guardrail_reason,
             delivery_status, triggered_by
           ) VALUES ($1,$2,$3,$4,$5,'EMAIL',$6,$7,'BLOCKED',$8,'BLOCKED',$9);`,
          [
            campaign.id,
            tpl.id,
            item.customer_id,
            item.customer_name,
            item.recipient_contact,
            item.rendered_subject,
            item.rendered_body,
            item.guardrail_reasons.join('; '),
            triggeredBy,
          ],
        );
        results.push({ ...item, delivery_status: 'BLOCKED' });
        continue;
      }

      const htmlEmail = this.renderTemplateHtml({
        tpl,
        campaignType: campaign.campaign_type,
        renderedSubject: item.rendered_subject,
        renderedBody: item.rendered_body,
        triggeredBy,
      });

      let deliveryStatus = 'FAILED';
      if (sentCount < maxLiveEmails && item.recipient_contact.includes('@')) {
        const mailRes = await this.mailService
          .sendMail(item.recipient_contact, item.rendered_subject, htmlEmail, tpl.company_name || 'VKU Enterprise Marketing')
          .catch(() => null);
        deliveryStatus = mailRes ? 'SENT' : 'FAILED';
      } else {
        deliveryStatus = 'SKIPPED_RATE_CAP';
      }

      if (deliveryStatus === 'SENT') {
        sentCount++;
      } else {
        failedCount++;
      }

      await this.db.query(
        `INSERT INTO campaign_dispatch_logs (
           campaign_id, template_id, customer_id, customer_name, recipient_contact,
           channel, rendered_subject, rendered_body, guardrail_status, guardrail_reason,
           delivery_status, triggered_by
         ) VALUES ($1,$2,$3,$4,$5,'EMAIL',$6,$7,'PASSED','Đạt Pre-Guardrail & Post-Guardrail (Template đã duyệt)',$8,$9);`,
        [
          campaign.id,
          tpl.id,
          item.customer_id,
          item.customer_name,
          item.recipient_contact,
          item.rendered_subject,
          item.rendered_body,
          deliveryStatus,
          triggeredBy,
        ],
      );

      // Nếu là chiến dịch FOLLOW_UP và gửi thành công -> Cập nhật followup_count trong crm_deals
      if (deliveryStatus === 'SENT' && campaign.campaign_type === 'FOLLOW_UP') {
        await this.db.query(
          `UPDATE crm_deals
           SET followup_count = followup_count + 1,
               last_contacted_at = NOW(),
               stage = CASE WHEN followup_count >= 2 THEN 'COLD_LEAD' ELSE 'QUOTED' END,
               updated_at = NOW()
           WHERE customer_id = $1 AND stage IN ('QUOTED', 'NEW_INQUIRY');`,
          [item.customer_id],
        );
      }

      results.push({ ...item, delivery_status: deliveryStatus });
    }

    await this.db.query(
      `UPDATE marketing_campaigns
       SET status = 'COMPLETED',
           total_recipients = $1,
           sent_count = $2,
           blocked_count = $3,
           triggered_by = $4,
           last_executed_at = NOW()
       WHERE id = $5;`,
      [previews.length, sentCount, blockedCount, triggeredBy, campaign.id],
    );

    await this.auditService
      .createLog({
        source: 'marketing-backend',
        event_type: 'MARKETING_CAMPAIGN_EXECUTED',
        workflow_id: triggeredBy === 'N8N_TRIGGER' ? 'flow08_n8n_trigger_backend' : 'admin_campaign_dispatch',
        description: `Thực thi chiến dịch Email "${campaign.name}" (Trigger: ${triggeredBy}): Gửi thật ${sentCount}/${previews.length}, Guardrail chặn ${blockedCount}, Lỗi/Bỏ qua ${failedCount}`,
        payload_snapshot: { campaign_id: campaign.id, template_id: tpl.id, sentCount, blockedCount, failedCount, triggeredBy },
      })
      .catch(() => {});

    return {
      success: true,
      campaign_id: campaign.id,
      campaign_name: campaign.name,
      channel: 'EMAIL',
      template_used: tpl.name,
      triggered_by: triggeredBy,
      total_recipients: previews.length,
      sent_count: sentCount,
      blocked_count: blockedCount,
      failed_count: failedCount,
      results,
      executed_at: new Date().toISOString(),
    };
  }

  // CỔNG NHẬN TRIGGER DUY NHẤT TỪ N8N (n8n CHỈ LÀM TRIGGER, BACKEND LÀM CHỦ 100% LOGIC!)
  async handleN8nTrigger(payload?: { campaign_id?: number; campaign_type?: string; target_email?: string }) {
    await this.ensureSchemaAndSeed();
    let targetCampaignId = payload?.campaign_id ? Number(payload.campaign_id) : null;

    if (!targetCampaignId) {
      const cType = payload?.campaign_type ? payload.campaign_type.toUpperCase() : 'FOLLOW_UP';
      // Ưu tiên chiến dịch gắn với Template MẶC ĐỊNH (is_default = TRUE) đã APPROVED cho mùa/loại đó
      const found = await this.db.query(
        `SELECT mc.id
         FROM marketing_campaigns mc
         JOIN marketing_templates mt ON mc.template_id = mt.id
         WHERE mt.status = 'APPROVED' AND mt.channel = 'EMAIL' AND mc.campaign_type = $1
         ORDER BY mt.is_default DESC, mc.id DESC LIMIT 1;`,
        [cType],
      );
      if (found.rows.length > 0) {
        targetCampaignId = found.rows[0].id;
      } else {
        const anyApproved = await this.db.query(
          `SELECT mc.id
           FROM marketing_campaigns mc
           JOIN marketing_templates mt ON mc.template_id = mt.id
           WHERE mt.status = 'APPROVED' AND mt.channel = 'EMAIL'
           ORDER BY mt.is_default DESC, mc.id DESC LIMIT 1;`,
        );
        targetCampaignId = anyApproved.rows[0]?.id || null;
      }
    }

    if (!targetCampaignId) {
      throw new ForbiddenException(
        'Không có chiến dịch nào gắn với Template Email đã được Admin phê duyệt (APPROVED). Hệ thống từ chối tự ý gửi!',
      );
    }

    const execResult = await this.executeCampaign(targetCampaignId, 'N8N_TRIGGER');
    if (execResult.total_recipients === 0 && payload?.target_email && String(payload.target_email).includes('@')) {
      const fallbackEmail = String(payload.target_email).trim().toLowerCase();
      const tpl = await this.getDefaultApprovedTemplate(payload?.campaign_type || 'FOLLOW_UP');
      if (tpl) {
        const fieldDefs = await this.getDynamicFields();
        const campRes = await this.db.query(`SELECT * FROM marketing_campaigns WHERE id = $1 LIMIT 1;`, [targetCampaignId]);
        const camp = campRes.rows[0] || { id: targetCampaignId, campaign_type: 'FOLLOW_UP', param1_value: 'Ưu đãi triển khai miễn phí 10%', param2_value: '31/12/2026' };
        const custObj = { full_name: 'Quý Khách Hàng', email: fallbackEmail, company_name: 'Doanh nghiệp đối tác', gender: 'Anh/Chị' };
        const ctx = await this.buildCustomerContextMap(custObj, null, camp, fieldDefs);
        const renderedSubject = this.renderString(tpl.subject_template, ctx);
        const renderedBody = this.renderString(tpl.body_template, ctx);
        const postGuard = await this.runPostGuardrail({
          templateStatus: tpl.status,
          channel: 'EMAIL',
          recipientContact: fallbackEmail,
          isUnsubscribed: false,
          renderedSubject,
          renderedBody,
        });
        if (postGuard.passed) {
          const htmlEmail = this.renderTemplateHtml({
            tpl,
            campaignType: camp.campaign_type,
            renderedSubject,
            renderedBody,
            triggeredBy: 'N8N_TRIGGER',
          });
          const mailRes = await this.mailService
            .sendMail(fallbackEmail, renderedSubject, htmlEmail, tpl.company_name || 'VKU Enterprise Marketing')
            .catch(() => null);
          const deliveryStatus = mailRes ? 'SENT' : 'FAILED';
          await this.db.query(
            `INSERT INTO campaign_dispatch_logs (
               campaign_id, template_id, customer_id, customer_name, recipient_contact,
               channel, rendered_subject, rendered_body, guardrail_status, guardrail_reason,
               delivery_status, triggered_by
             ) VALUES ($1,$2,NULL,$3,$4,'EMAIL',$5,$6,'PASSED','Đạt Pre-Guardrail & Post-Guardrail (Direct Target)',$7,'N8N_TRIGGER');`,
            [camp.id, tpl.id, custObj.full_name, fallbackEmail, renderedSubject, renderedBody, deliveryStatus],
          );
          if (deliveryStatus === 'SENT') {
            execResult.total_recipients = 1;
            execResult.sent_count = 1;
          }
        }
      }
    }
    return execResult;
  }

  async getDispatchLogs(limit = 50) {
    await this.ensureSchemaAndSeed();
    const res = await this.db.query(
      `SELECT l.*, mc.name AS campaign_name, mt.name AS template_name
       FROM campaign_dispatch_logs l
       LEFT JOIN marketing_campaigns mc ON l.campaign_id = mc.id
       LEFT JOIN marketing_templates mt ON l.template_id = mt.id
       ORDER BY l.created_at DESC, l.id DESC
       LIMIT $1;`,
      [limit],
    );
    return res.rows;
  }

  // Trigger qua n8n Webhook từ Backend (Frontend -> Backend -> n8n Trigger -> Backend Execute)
  async dispatchViaN8nTrigger(campaignId?: number, targetEmail?: string) {
    const n8nBaseUrl =
      process.env.N8N_BASE_URL ||
      (process.env.DATABASE_URL?.includes('supabase') ? 'https://n8n.kieutrang.me' : 'http://localhost:5678');

    let n8nTriggered = false;
    try {
      const res = await fetch(`${n8nBaseUrl}/webhook/m3-flow8-followup-trigger`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          campaign_id: campaignId || null,
          target_email: targetEmail || null,
          requested_from: 'backend_admin',
          timestamp: new Date().toISOString(),
        }),
        signal: AbortSignal.timeout(5000),
      });
      if (res.ok) n8nTriggered = true;
    } catch {
      n8nTriggered = false;
    }

    // Nếu n8n chưa bật hoặc timeout, Backend vẫn thực thi trực tiếp để đảm bảo tính sẵn sàng
    if (!n8nTriggered) {
      const execRes = await this.handleN8nTrigger({ campaign_id: campaignId, target_email: targetEmail });
      return {
        ...execRes,
        n8n_trigger_reached: false,
        note: 'n8n Trigger chưa phản hồi kịp, Backend đã trực tiếp thực thi chiến dịch với Template đã duyệt & Guardrails.',
      };
    }

    return {
      success: true,
      n8n_trigger_reached: true,
      architecture: 'Frontend -> Backend -> n8n Trigger -> Backend (/api/v1/marketing/n8n-trigger)',
      campaign_id: campaignId || null,
      message: 'Đã phát tín hiệu qua n8n Trigger! n8n gọi ngược về Backend API để lấy Template mặc định đã duyệt và gửi đi.',
      dispatched_at: new Date().toISOString(),
    };
  }

  // =========================================================================
  // 6. LANDING PAGE CÔNG KHAI (CHỌN TEMPLATE ID + NHẬP DYNAMIC FIELDS)
  // =========================================================================
  async getLandingTemplates() {
    await this.ensureSchemaAndSeed();
    const [templates, dynamicFields] = await Promise.all([
      this.getTemplates({ status: 'APPROVED' }),
      this.getDynamicFields(),
    ]);
    return {
      templates,
      dynamic_fields: dynamicFields,
    };
  }

  async submitLandingPage(dto: {
    template_id: number;
    first_name: string;
    last_name?: string;
    gender?: string;
    dob?: string;
    email: string;
    phone?: string;
    company_name?: string;
    deal_name?: string;
    expected_budget?: number;
    param1?: string;
    param2?: string;
    custom_params?: Record<string, any>;
    preview_only?: boolean;
  }) {
    await this.ensureSchemaAndSeed();
    const templateId = Number(dto?.template_id);
    if (!templateId) {
      throw new BadRequestException('Vui lòng chọn Template ID hợp lệ');
    }
    const email = String(dto?.email || '').trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new BadRequestException('Vui lòng nhập Email hợp lệ');
    }
    const firstName = String(dto?.first_name || '').trim();
    if (!firstName) {
      throw new BadRequestException('Vui lòng nhập Tên (First Name)');
    }

    const tpl = await this.getTemplateById(templateId);
    if (tpl.status !== 'APPROVED') {
      throw new ForbiddenException(
        `Template #${tpl.id} "${tpl.name}" chưa được Admin phê duyệt (${tpl.status}). Landing Page chỉ phục vụ Template APPROVED!`,
      );
    }

    const lastName = String(dto?.last_name || '').trim();
    const fullName = `${lastName} ${firstName}`.trim();
    const gender = String(dto?.gender || 'Anh/Chị').trim();
    const dob = dto?.dob ? String(dto.dob).slice(0, 10) : null;
    const phone = String(dto?.phone || '').trim();
    const companyName = String(dto?.company_name || 'Khách hàng Landing Page').trim();

    // Lưu hoặc cập nhật khách hàng vào crm_customers với đầy đủ First Name, Last Name, Gender, DOB
    let customerRow: any = null;
    if (!dto.preview_only) {
      const custRes = await this.db.query(
        `INSERT INTO crm_customers (full_name, first_name, last_name, gender, dob, email, phone, company_name, lead_score, updated_at)
         VALUES ($1, $2, $3, $4, $5::date, $6, $7, $8, 75, NOW())
         ON CONFLICT (email) DO UPDATE SET
           full_name = EXCLUDED.full_name,
           first_name = EXCLUDED.first_name,
           last_name = EXCLUDED.last_name,
           gender = EXCLUDED.gender,
           dob = COALESCE(EXCLUDED.dob, crm_customers.dob),
           phone = COALESCE(NULLIF(EXCLUDED.phone, ''), crm_customers.phone),
           company_name = COALESCE(NULLIF(EXCLUDED.company_name, ''), crm_customers.company_name),
           updated_at = NOW()
         RETURNING *;`,
        [fullName, firstName, lastName, gender, dob, email, phone, companyName],
      );
      customerRow = custRes.rows[0];
    }

    const fieldDefs = await this.getDynamicFields();
    const ctx = await this.buildCustomerContextMap(
      customerRow || {
        full_name: fullName,
        first_name: firstName,
        last_name: lastName,
        gender,
        dob,
        email,
        phone,
        company_name: companyName,
      },
      {
        deal_name: dto.deal_name || 'Gói Giải Pháp Doanh Nghiệp VKU',
        expected_budget: dto.expected_budget || 50000000,
      },
      {
        param1_value: dto.param1,
        param2_value: dto.param2,
        custom_params: dto.custom_params || {},
      },
      fieldDefs,
    );

    const renderedSubject = this.renderString(tpl.subject_template, ctx);
    const renderedBody = this.renderString(tpl.body_template, ctx);

    const postGuard = await this.runPostGuardrail({
      templateStatus: tpl.status,
      channel: 'EMAIL',
      recipientContact: email,
      isUnsubscribed: Boolean(customerRow?.is_unsubscribed),
      renderedSubject,
      renderedBody,
    });

    if (!postGuard.passed) {
      if (!dto.preview_only) {
        await this.db.query(
          `INSERT INTO campaign_dispatch_logs (
             campaign_id, template_id, customer_id, customer_name, recipient_contact,
             channel, rendered_subject, rendered_body, guardrail_status, guardrail_reason,
             delivery_status, triggered_by
           ) VALUES (NULL,$1,$2,$3,$4,'EMAIL',$5,$6,'BLOCKED',$7,'BLOCKED','LANDING_PAGE');`,
          [tpl.id, customerRow?.id || null, fullName, email, renderedSubject, renderedBody, postGuard.reasons.join('; ')],
        );
      }
      return {
        success: false,
        preview_only: Boolean(dto.preview_only),
        template_id: tpl.id,
        template_name: tpl.name,
        guardrail_passed: false,
        guardrail_reasons: postGuard.reasons,
        rendered_subject: renderedSubject,
        rendered_body: renderedBody,
      };
    }

    const renderedHtml = this.renderTemplateHtml({
      tpl,
      campaignType: tpl.campaign_type,
      renderedSubject,
      renderedBody,
      triggeredBy: 'LANDING_PAGE',
    });

    if (dto.preview_only) {
      return {
        success: true,
        preview_only: true,
        template_id: tpl.id,
        template_name: tpl.name,
        channel: 'EMAIL',
        brand_color: tpl.brand_color,
        logo_url: tpl.logo_url,
        company_name: tpl.company_name,
        guardrail_passed: true,
        resolved_fields: ctx,
        rendered_subject: renderedSubject,
        rendered_body: renderedBody,
        rendered_html: renderedHtml,
      };
    }

    const mailRes = await this.mailService
      .sendMail(email, renderedSubject, renderedHtml, tpl.company_name || 'VKU Enterprise')
      .catch(() => null);
    const deliveryStatus = mailRes ? 'SENT' : 'FAILED';

    await this.db.query(
      `INSERT INTO campaign_dispatch_logs (
         campaign_id, template_id, customer_id, customer_name, recipient_contact,
         channel, rendered_subject, rendered_body, guardrail_status, guardrail_reason,
         delivery_status, triggered_by
       ) VALUES (NULL,$1,$2,$3,$4,'EMAIL',$5,$6,'PASSED','Landing Page đạt Pre & Post-Guardrail (Template APPROVED)',$7,'LANDING_PAGE');`,
      [tpl.id, customerRow?.id || null, fullName, email, renderedSubject, renderedBody, deliveryStatus],
    );

    await this.auditService
      .createLog({
        source: 'landing-page',
        event_type: 'LANDING_PAGE_TEMPLATE_DISPATCHED',
        workflow_id: 'landing_page_dynamic_fields',
        description: `Landing Page dùng Template #${tpl.id} "${tpl.name}" gửi email cho ${fullName} (${email}) — ${deliveryStatus}`,
        payload_snapshot: { template_id: tpl.id, customer_id: customerRow?.id, email, firstName, deliveryStatus },
      })
      .catch(() => {});

    return {
      success: deliveryStatus === 'SENT',
      preview_only: false,
      template_id: tpl.id,
      template_name: tpl.name,
      channel: 'EMAIL',
      delivery_status: deliveryStatus,
      guardrail_passed: true,
      customer: customerRow,
      rendered_subject: renderedSubject,
      rendered_body: renderedBody,
      rendered_html: renderedHtml,
    };
  }

  private parseVietnamDateTime(raw?: string | Date | null): Date {
    if (!raw) return new Date();
    if (raw instanceof Date) return raw;
    const s = String(raw).trim();
    if (!s) return new Date();
    if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(s)) {
      return new Date(s);
    }
    const normalized = s.includes('T') ? s : s.replace(' ', 'T');
    return new Date(`${normalized}+07:00`);
  }

  private getVietnamTimeParts(dt: Date): { hour: number; minute: number; label: string } {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(dt);
    const get = (type: string) => parts.find((p) => p.type === type)?.value || '00';
    const hour = Number(get('hour')) % 24;
    const minute = Number(get('minute'));
    const label = `${get('day')}/${get('month')}/${get('year')} ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
    return { hour, minute, label };
  }
}
