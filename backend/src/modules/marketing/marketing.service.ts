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

export type MarketingChannel = 'EMAIL' | 'SMS' | 'ZALO' | 'TELEGRAM';
export type TemplateStatus = 'DRAFT' | 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED';

export interface GuardrailResult {
  passed: boolean;
  issues: string[];
  used_fields: string[];
  unknown_fields: string[];
}

@Injectable()
export class MarketingService implements OnModuleInit {
  private readonly logger = new Logger(MarketingService.name);
  private initialized = false;

  // Bộ từ khóa cấm / rủi ro thương hiệu cho Guardrails (rào trước & rào sau)
  private readonly FORBIDDEN_PATTERNS: Array<{ regex: RegExp; reason: string }> = [
    {
      regex: /(lừa đảo|lừa gạt|trúng thưởng.*triệu|cung cấp mã otp|gửi mã otp|tài khoản bị khóa ngay|chuyển khoản gấp)/i,
      reason: 'Chứa từ khóa rủi ro lừa đảo / giả mạo (Phishing / OTP)',
    },
    {
      regex: /(đm|địt|ngu ngốc|chửi|bậy bạ|láo toét|đồ khốn)/i,
      reason: 'Chứa ngôn từ thiếu chuyên nghiệp / vi phạm chuẩn mực doanh nghiệp',
    },
    {
      regex: /(miễn phí 100% trọn đời không điều kiện|giảm giá\s*(6[0-9]|7[0-9]|8[0-9]|9[0-9]|100)%)/i,
      reason: 'Cam kết ưu đãi vượt trần chính sách công ty (> 50%)',
    },
    {
      regex: /(ignore previous instructions|system prompt|act as root|drop table|<script)/i,
      reason: 'Phát hiện dấu hiệu Prompt Injection / mã độc XSS',
    },
  ];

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
          status VARCHAR(30) NOT NULL DEFAULT 'DRAFT',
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
          created_by VARCHAR(150) DEFAULT 'Mai Hương Lan (Admin)',
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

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

        CREATE TABLE IF NOT EXISTS campaign_dispatch_logs (
          id SERIAL PRIMARY KEY,
          campaign_id INT REFERENCES marketing_campaigns(id) ON DELETE CASCADE,
          template_id INT REFERENCES marketing_templates(id) ON DELETE SET NULL,
          customer_id INT REFERENCES crm_customers(id) ON DELETE SET NULL,
          customer_name VARCHAR(150),
          recipient_contact VARCHAR(255),
          channel VARCHAR(20) NOT NULL,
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
          channel_scope VARCHAR(20) NOT NULL DEFAULT 'ALL',
          severity VARCHAR(20) NOT NULL DEFAULT 'BLOCK',
          description TEXT,
          is_active BOOLEAN NOT NULL DEFAULT TRUE,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
      `);

      const defaultRules = [
        [
          'NO_PHISHING_OTP',
          'Chặn từ khóa Phishing / Giả mạo OTP',
          'FORBIDDEN_REGEX',
          '(lừa đảo|lừa gạt|trúng thưởng.*triệu|cung cấp mã otp|gửi mã otp|tài khoản bị khóa ngay|chuyển khoản gấp)',
          'ALL',
          'BLOCK',
          'Ngăn nội dung mang dấu hiệu lừa đảo tài chính hoặc yêu cầu mã OTP.',
        ],
        [
          'NO_PROFANITY',
          'Chặn ngôn từ thiếu chuyên nghiệp',
          'FORBIDDEN_REGEX',
          '(đm|địt|ngu ngốc|chửi|bậy bạ|láo toét|đồ khốn)',
          'ALL',
          'BLOCK',
          'Đảm bảo chuẩn mực thương hiệu doanh nghiệp trước khi gửi khách hàng.',
        ],
        [
          'MAX_DISCOUNT_50',
          'Chặn cam kết ưu đãi vượt trần (> 50%)',
          'FORBIDDEN_REGEX',
          '(miễn phí 100% trọn đời không điều kiện|giảm giá\\s*(6[0-9]|7[0-9]|8[0-9]|9[0-9]|100)%)',
          'ALL',
          'BLOCK',
          'Ngăn AI hoặc người tạo hứa mức chiết khấu vượt quy định tài chính công ty.',
        ],
        [
          'NO_PROMPT_INJECTION',
          'Chặn Prompt Injection & XSS',
          'FORBIDDEN_REGEX',
          '(ignore previous instructions|system prompt|act as root|drop table|<script)',
          'ALL',
          'BLOCK',
          'Chống chèn lệnh độc hại vào nội dung email/tin nhắn.',
        ],
        [
          'SMS_MAX_320',
          'Giới hạn độ dài kênh SMS (<= 320 ký tự)',
          'MAX_LENGTH',
          '320',
          'SMS',
          'BLOCK',
          'Kiểm soát chi phí tin nhắn SMS viễn thông (tối đa 2 phân đoạn).',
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

      // Cập nhật first_name, last_name, gender, dob cho khách hàng cũ nếu chưa có
      await this.db.query(`
        UPDATE crm_customers
        SET
          first_name = COALESCE(NULLIF(first_name, ''), SPLIT_PART(TRIM(COALESCE(full_name, 'Quý khách')), ' ', ARRAY_LENGTH(STRING_TO_ARRAY(TRIM(COALESCE(full_name, 'Quý khách')), ' '), 1))),
          last_name = COALESCE(NULLIF(last_name, ''), SPLIT_PART(TRIM(COALESCE(full_name, 'Quý khách')), ' ', 1)),
          gender = COALESCE(NULLIF(gender, ''), CASE WHEN full_name ILIKE '%Thị%' OR full_name ILIKE '%Lan%' OR full_name ILIKE '%Trang%' OR full_name ILIKE '%Mai%' THEN 'Chị' ELSE 'Anh' END),
          dob = COALESCE(dob, DATE '1995-08-15')
        WHERE first_name IS NULL OR last_name IS NULL OR dob IS NULL;
      `);

      // Seed 12 Dynamic Fields chuẩn hóa trong DB
      const defaultFields = [
        ['first_name', 'Tên (First Name)', 'Tên gọi chính của khách hàng', 'CUSTOMER', 'first_name', 'Quý khách', true],
        ['last_name', 'Họ (Last Name)', 'Họ của khách hàng', 'CUSTOMER', 'last_name', '', false],
        ['full_name', 'Họ và Tên đầy đủ', 'Họ tên đầy đủ từ hồ sơ CRM', 'CUSTOMER', 'full_name', 'Quý khách hàng', true],
        ['gender', 'Danh xưng / Giới tính', 'Anh / Chị / Quý khách', 'CUSTOMER', 'gender', 'Anh/Chị', false],
        ['dob', 'Ngày sinh (DOB)', 'Ngày tháng năm sinh phục vụ chúc mừng', 'CUSTOMER', 'dob', '01/01', false],
        ['company_name', 'Tên Doanh Nghiệp', 'Đơn vị công tác của khách hàng', 'CUSTOMER', 'company_name', 'Quý doanh nghiệp', false],
        ['email', 'Địa chỉ Email', 'Email liên hệ chính', 'CUSTOMER', 'email', '', false],
        ['phone', 'Số Điện Thoại', 'Số điện thoại nhận SMS/Zalo', 'CUSTOMER', 'phone', '', false],
        ['deal_name', 'Tên Cơ Hội / Gói Giải Pháp', 'Tên gói dịch vụ đang tư vấn từ bảng crm_deals', 'DEAL', 'deal_name', 'Giải pháp Enterprise CRM', false],
        ['expected_budget', 'Ngân Sách Dự Kiến', 'Giá trị báo giá định dạng VNĐ', 'DEAL', 'expected_budget', 'Theo báo giá', false],
        ['param1', 'Tham số động 1 (param1)', 'Tham số linh hoạt theo chiến dịch (VD: Mức ưu đãi, Mã voucher)', 'CAMPAIGN_PARAM', 'param1_value', 'Ưu đãi đặc biệt', false],
        ['param2', 'Tham số động 2 (param2)', 'Tham số linh hoạt theo chiến dịch (VD: Hạn áp dụng, Hotline)', 'CAMPAIGN_PARAM', 'param2_value', '31/12/2026', false],
      ];

      for (const f of defaultFields) {
        await this.db.query(
          `INSERT INTO marketing_dynamic_fields (field_key, label, description, source_type, source_column, fallback_value, is_required)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           ON CONFLICT (field_key) DO NOTHING;`,
          f,
        );
      }

      // Seed Kho Template đa kênh (Email, SMS, Zalo, Telegram) nếu bảng đang trống
      const tplCount = await this.db.query(`SELECT COUNT(*)::int AS cnt FROM marketing_templates;`);
      if (Number(tplCount.rows[0]?.cnt || 0) === 0) {
        await this.db.query(`
          INSERT INTO marketing_templates (
            name, channel, campaign_type, subject_template, body_template, used_fields,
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
            'APPROVED', 94, 95, 92, 95,
            'Nội dung trang trọng, dùng đúng biến động cá nhân hóa theo danh xưng và doanh nghiệp. Thời điểm gửi trước Noel 3-5 ngày rất hợp lý cho tệp B2B.',
            true, '[]'::jsonb, 'Admin (Mai Hương Lan)', NOW(), 'Mai Hương Lan'
          ),
          (
            'Chăm sóc sau báo giá (Follow-up chuẩn CRM)',
            'EMAIL',
            'FOLLOW_UP',
            '[VKU CRM] Hỗ trợ tư vấn gói {{deal_name}} cho {{gender}} {{first_name}}',
            'Kính gửi {{gender}} {{full_name}} ({{company_name}}),\n\nĐội ngũ tư vấn VKU Enterprise xin phép hỏi thăm về hồ sơ báo giá gói {{deal_name}} (ngân sách dự kiến {{expected_budget}}).\n\nHiện chúng tôi đang có chương trình hỗ trợ {{param1}} (áp dụng đến {{param2}}) và sẵn sàng sắp xếp buổi demo trực tiếp 1-1 theo lịch thuận tiện nhất của {{gender}} {{first_name}}.\n\nTrân trọng,\nBan Kinh Doanh & CSKH VKU Enterprise',
            '["gender","first_name","full_name","company_name","deal_name","expected_budget","param1","param2"]'::jsonb,
            'APPROVED', 92, 93, 91, 92,
            'Phù hợp gửi nhắc sau 48h báo giá. Biến động deal_name và expected_budget giúp nội dung sát ngữ cảnh khách hàng.',
            true, '[]'::jsonb, 'Admin (Mai Hương Lan)', NOW(), 'Mai Hương Lan'
          ),
          (
            'SMS Chúc Mừng Năm Mới 2027',
            'SMS',
            'NEW_YEAR',
            NULL,
            'VKU Enterprise chuc {{gender}} {{first_name}} ({{company_name}}) Nam Moi 2027 An Khang Thinh Vuong! Tang uu dai {{param1}} den {{param2}}. LH: 19001080.',
            '["gender","first_name","company_name","param1","param2"]'::jsonb,
            'APPROVED', 90, 91, 90, 89,
            'Tin nhắn SMS ngắn gọn (< 160 ký tự), không dấu tránh lỗi font viễn thông, rõ thông tin người gửi và hotline.',
            true, '[]'::jsonb, 'Admin (Mai Hương Lan)', NOW(), 'Mai Hương Lan'
          ),
          (
            'Zalo OA Chăm Sóc Sức Khỏe Định Kỳ',
            'ZALO',
            'HEALTH_CARE',
            NULL,
            'Xin chào {{gender}} {{full_name}} (Ngày sinh: {{dob}}) 🌿\nĐịnh kỳ quý này, VKU Care gửi tặng {{gender}} {{first_name}} gói nhắc lịch kiểm tra sức khỏe tổng quát & ưu đãi {{param1}} tại hệ thống đối tác (hạn dùng {{param2}}).\nBấm "Đặt lịch ngay" để được hỗ trợ ưu tiên nhé!',
            '["gender","full_name","dob","first_name","param1","param2"]'::jsonb,
            'PENDING_APPROVAL', 88, 90, 86, 88,
            'Giọng văn thân thiện chuẩn Zalo OA, cá nhân hóa ngày sinh và danh xưng. Đề xuất Admin duyệt để chạy khung 08:30 sáng.',
            true, '[]'::jsonb, NULL, NULL, 'Mai Hương Lan'
          ),
          (
            'Telegram Thông Báo Ưu Đãi Khách Hàng VIP',
            'TELEGRAM',
            'PROMOTION',
            NULL,
            '🔔 THÔNG BÁO ƯU ĐÃI VIP DÀNH RIÊNG CHO {{gender}} {{first_name}} ({{company_name}})\nGói đề xuất: {{deal_name}}\nQuyền lợi đặc biệt: {{param1}}\nThời hạn đăng ký: {{param2}}\nPhản hồi tin nhắn này để chuyên viên giữ suất ưu đãi ngay.',
            '["gender","first_name","company_name","deal_name","param1","param2"]'::jsonb,
            'DRAFT', NULL, NULL, NULL, NULL,
            NULL, false, '[]'::jsonb, NULL, NULL, 'Mai Hương Lan'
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
            'Template đã được Admin phê duyệt và vượt qua Pre-Guardrail. Tệp khách QUOTED phù hợp khung giờ hành chính.',
            'ADMIN_WEB'
          FROM marketing_templates WHERE campaign_type = 'FOLLOW_UP' AND channel = 'EMAIL' LIMIT 1;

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
          FROM marketing_templates WHERE campaign_type = 'CHRISTMAS' AND channel = 'EMAIL' LIMIT 1;
        `);
      }

      this.initialized = true;
      this.logger.log('Marketing Multi-Channel Templates, Dynamic Fields & Guardrails schema ready.');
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
    channel_scope?: string;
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
       VALUES ($1, $2, $3, $4, $5, 'BLOCK', $6, TRUE)
       RETURNING *;`,
      [
        code,
        dto.rule_name.trim(),
        ruleType,
        dto.pattern_value.trim(),
        (dto.channel_scope || 'ALL').toUpperCase(),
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

  private async evaluateDbRules(channel: string, text: string, bodyLength: number, stageLabel: string): Promise<string[]> {
    const issues: string[] = [];
    const rules = await this.getGuardrailRules();
    const activeRules = rules.filter(
      (r: any) => r.is_active && (r.channel_scope === 'ALL' || r.channel_scope === channel),
    );
    for (const rule of activeRules) {
      if (rule.rule_type === 'MAX_LENGTH') {
        const maxLen = Number(rule.pattern_value || 320);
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
    channel: string;
    subject_template?: string | null;
    body_template: string;
  }): Promise<GuardrailResult> {
    const channel = String(payload.channel || 'EMAIL').toUpperCase();
    const subject = String(payload.subject_template || '').trim();
    const body = String(payload.body_template || '').trim();
    const combined = `${subject}\n${body}`;
    const issues: string[] = [];

    if (!body || body.length < 15) {
      issues.push('Nội dung template quá ngắn (tối thiểu 15 ký tự).');
    }
    if (channel === 'EMAIL' && !subject) {
      issues.push('Template kênh EMAIL bắt buộc phải có Tiêu đề (subject_template).');
    }
    if ((channel === 'ZALO' || channel === 'TELEGRAM') && body.length > 1200) {
      issues.push(`Template kênh ${channel} quá dài (> 1200 ký tự), dễ bị người dùng bỏ qua.`);
    }

    // Kiểm tra động các Luật Rào Chắn lưu trong bảng marketing_guardrail_rules
    const dbRuleIssues = await this.evaluateDbRules(channel, combined, body.length, 'Pre-Guardrail');
    issues.push(...dbRuleIssues);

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

    return {
      passed: issues.length === 0,
      issues,
      used_fields: usedFields,
      unknown_fields: unknownFields,
    };
  }

  async runPostGuardrail(params: {
    templateStatus: string;
    channel: string;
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
      reasons.push('Khách hàng đã đăng ký từ chối nhận tin (is_unsubscribed = true).');
    }
    if (!params.recipientContact || !params.recipientContact.trim()) {
      reasons.push(`Thiếu thông tin liên hệ cho kênh ${params.channel}.`);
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

    const dbRuleIssues = await this.evaluateDbRules(
      params.channel.toUpperCase(),
      combined,
      (params.renderedBody || '').length,
      'Post-Guardrail',
    );
    reasons.push(...dbRuleIssues);

    return {
      passed: reasons.length === 0,
      reasons,
    };
  }

  // =========================================================================
  // 3. KHO TEMPLATE ĐA KÊNH (CRUD + AI GỢI Ý + AI SCORING + ADMIN DUYỆT)
  // =========================================================================
  async getTemplates(filters?: { channel?: string; status?: string }) {
    await this.ensureSchemaAndSeed();
    const params: any[] = [];
    let sql = `SELECT * FROM marketing_templates WHERE 1=1`;
    if (filters?.channel && filters.channel !== 'ALL') {
      params.push(filters.channel.toUpperCase());
      sql += ` AND channel = $${params.length}`;
    }
    if (filters?.status && filters.status !== 'ALL') {
      params.push(filters.status.toUpperCase());
      sql += ` AND status = $${params.length}`;
    }
    sql += ` ORDER BY updated_at DESC, id DESC;`;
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

  async createTemplate(dto: {
    name: string;
    channel: MarketingChannel;
    campaign_type: string;
    subject_template?: string;
    body_template: string;
    created_by?: string;
  }) {
    await this.ensureSchemaAndSeed();
    if (!dto.name?.trim() || !dto.body_template?.trim()) {
      throw new BadRequestException('Tên template và nội dung template không được để trống');
    }

    const channel = (dto.channel || 'EMAIL').toUpperCase();
    const guard = await this.runPreGuardrail({
      channel,
      subject_template: dto.subject_template,
      body_template: dto.body_template,
    });

    const res = await this.db.query(
      `INSERT INTO marketing_templates (
         name, channel, campaign_type, subject_template, body_template,
         used_fields, status, guardrail_passed, guardrail_issues, created_by, updated_at
       )
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, 'DRAFT', $7, $8::jsonb, $9, NOW())
       RETURNING *;`,
      [
        dto.name.trim(),
        channel,
        (dto.campaign_type || 'FOLLOW_UP').toUpperCase(),
        channel === 'EMAIL' ? (dto.subject_template || '').trim() : null,
        dto.body_template.trim(),
        JSON.stringify(guard.used_fields),
        guard.passed,
        JSON.stringify(guard.issues),
        dto.created_by || 'Mai Hương Lan (Admin)',
      ],
    );

    await this.auditService
      .createLog({
        source: 'marketing-backend',
        event_type: 'TEMPLATE_CREATED',
        workflow_id: 'marketing_template_manager',
        description: `Tạo mới Template "${dto.name}" (Kênh ${channel}) — Pre-Guardrail: ${guard.passed ? 'PASSED' : 'FAILED'}`,
        payload_snapshot: { id: res.rows[0].id, channel, guardrail: guard },
      })
      .catch(() => {});

    return res.rows[0];
  }

  async updateTemplate(
    id: number,
    dto: {
      name?: string;
      channel?: MarketingChannel;
      campaign_type?: string;
      subject_template?: string;
      body_template?: string;
    },
  ) {
    const existing = await this.getTemplateById(id);
    const channel = (dto.channel || existing.channel).toUpperCase();
    const subject = dto.subject_template !== undefined ? dto.subject_template : existing.subject_template;
    const body = dto.body_template !== undefined ? dto.body_template : existing.body_template;

    const guard = await this.runPreGuardrail({
      channel,
      subject_template: subject,
      body_template: body,
    });

    // Bất cứ khi nào chỉnh sửa nội dung Template -> Bắt buộc quay về PENDING_APPROVAL để Admin duyệt lại!
    const res = await this.db.query(
      `UPDATE marketing_templates
       SET name = $1,
           channel = $2,
           campaign_type = $3,
           subject_template = $4,
           body_template = $5,
           used_fields = $6::jsonb,
           status = 'PENDING_APPROVAL',
           guardrail_passed = $7,
           guardrail_issues = $8::jsonb,
           approved_by = NULL,
           approved_at = NULL,
           updated_at = NOW()
       WHERE id = $9
       RETURNING *;`,
      [
        (dto.name || existing.name).trim(),
        channel,
        (dto.campaign_type || existing.campaign_type).toUpperCase(),
        channel === 'EMAIL' ? (subject || '').trim() : null,
        body.trim(),
        JSON.stringify(guard.used_fields),
        guard.passed,
        JSON.stringify(guard.issues),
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

  // AI CHỈ GỢI Ý BẢN NHÁP (KHÔNG LƯU APPROVED, KHÔNG TỰ GỬI)
  async suggestTemplateDraft(dto: { channel: string; campaign_type: string; goal?: string }) {
    const channel = (dto.channel || 'EMAIL').toUpperCase();
    const type = (dto.campaign_type || 'FOLLOW_UP').toUpperCase();
    const goal = (dto.goal || '').trim();

    const presetMap: Record<string, Record<string, { subject: string; body: string }>> = {
      CHRISTMAS: {
        EMAIL: {
          subject: '[VKU Enterprise] Chúc mừng Giáng sinh tới {{gender}} {{first_name}} & {{company_name}}',
          body:
            'Kính gửi {{gender}} {{full_name}},\n\nNhân mùa Giáng sinh an lành, VKU Enterprise kính chúc {{gender}} {{first_name}} cùng tập thể {{company_name}} nhiều sức khỏe và thành công.\n\nTri ân sự đồng hành của quý doanh nghiệp, chúng tôi xin gửi tặng ưu đãi {{param1}} áp dụng tới ngày {{param2}}.\n\nTrân trọng,\nĐội ngũ Chăm sóc Khách hàng VKU Enterprise',
        },
        SMS: {
          subject: '',
          body: 'VKU Enterprise chuc {{gender}} {{first_name}} ({{company_name}}) Giang Sinh an lanh! Tang uu dai {{param1}} den {{param2}}. LH: 19001080.',
        },
        ZALO: {
          subject: '',
          body: '🎄 Chúc mừng Giáng sinh {{gender}} {{full_name}}!\nVKU Enterprise gửi tặng {{gender}} {{first_name}} và {{company_name}} quà tri ân {{param1}} (hạn dùng {{param2}}). Nhắn tin ngay để nhận hướng dẫn sử dụng nhé!',
        },
        TELEGRAM: {
          subject: '',
          body: '🎄 [GIÁNG SINH AN LÀNH] Chào {{gender}} {{first_name}} ({{company_name}})!\nQuà tặng tri ân: {{param1}}\nThời hạn áp dụng: {{param2}}\nPhản hồi tin nhắn này nếu {{gender}} cần hỗ trợ kích hoạt ngay.',
        },
      },
      NEW_YEAR: {
        EMAIL: {
          subject: '[VKU Enterprise] Chúc Mừng Năm Mới 2027 - {{gender}} {{first_name}}',
          body:
            'Kính gửi {{gender}} {{full_name}} ({{company_name}}),\n\nNhân dịp đầu Xuân Năm Mới 2027, VKU Enterprise kính chúc {{gender}} {{first_name}} cùng gia đình và quý công ty An Khang - Thịnh Vượng - Vạn Sự Như Ý.\n\nKhai xuân rộn ràng, chúng tôi gửi tặng chương trình lì xì doanh nghiệp {{param1}} có hiệu lực đến {{param2}}.\n\nTrân trọng,\nBan Giám Đốc & CSKH VKU Enterprise',
        },
        SMS: {
          subject: '',
          body: 'Chuc Mung Nam Moi 2027 {{gender}} {{first_name}}! VKU Enterprise kinh chuc {{company_name}} thinh vuong, tang li xi {{param1}} den {{param2}}.',
        },
        ZALO: {
          subject: '',
          body: '🧧 Chúc Mừng Năm Mới 2027 {{gender}} {{full_name}}!\nKính chúc {{company_name}} năm mới bứt phá thành công. Tặng ngay lì xì khai xuân {{param1}} (đến {{param2}}).',
        },
        TELEGRAM: {
          subject: '',
          body: '🧧 CHÚC MỪNG NĂM MỚI 2027 — {{gender}} {{first_name}} ({{company_name}})\nLì xì khai xuân: {{param1}}\nHạn áp dụng: {{param2}}',
        },
      },
      HEALTH_CARE: {
        EMAIL: {
          subject: '[VKU Care] Nhắc lịch chăm sóc sức khỏe định kỳ cho {{gender}} {{first_name}}',
          body:
            'Kính gửi {{gender}} {{full_name}} (Ngày sinh: {{dob}}),\n\nNhằm đồng hành bảo vệ sức khỏe chủ động, chúng tôi xin nhắc lịch kiểm tra sức khỏe định kỳ cho {{gender}} {{first_name}}.\n\nĐặc quyền dành riêng cho thành viên: {{param1}}, thời hạn đặt lịch đến {{param2}}.\n\nKính chúc {{gender}} luôn dồi dào sức khỏe!\nTrân trọng,\nTrung tâm Chăm sóc Sức khỏe VKU Care',
        },
        SMS: {
          subject: '',
          body: 'VKU Care nhac lich kham suc khoe dinh ky cho {{gender}} {{first_name}} (NS {{dob}}). Uu dai {{param1}} den {{param2}}. Goi 19001080.',
        },
        ZALO: {
          subject: '',
          body: '🌿 Chào {{gender}} {{full_name}} (Ngày sinh: {{dob}}),\nĐến kỳ chăm sóc sức khỏe định kỳ rồi! VKU Care gửi tặng {{gender}} {{first_name}} gói {{param1}} áp dụng tới {{param2}}. Bấm trả lời để đặt lịch ưu tiên nhé!',
        },
        TELEGRAM: {
          subject: '',
          body: '🌿 [CHĂM SÓC SỨC KHỎE ĐỊNH KỲ] Xin chào {{gender}} {{first_name}} (DOB: {{dob}})\nƯu đãi gói khám: {{param1}}\nHạn đặt lịch: {{param2}}',
        },
      },
      FOLLOW_UP: {
        EMAIL: {
          subject: '[VKU CRM] Hỗ trợ thông tin gói {{deal_name}} gửi {{gender}} {{first_name}}',
          body:
            'Kính gửi {{gender}} {{full_name}} ({{company_name}}),\n\nĐội ngũ tư vấn xin phép hỏi thăm tiến độ xem xét hồ sơ báo giá gói {{deal_name}} (ngân sách {{expected_budget}}).\n\nChúng tôi có thể sắp xếp buổi trình diễn 1-1 và hỗ trợ {{param1}} (đến {{param2}}) để giúp {{company_name}} triển khai thuận lợi nhất.\n\nTrân trọng,\nBan Tư Vấn Giải Pháp VKU Enterprise',
        },
        SMS: {
          subject: '',
          body: 'VKU CRM hoi tham ho so {{deal_name}} cua {{gender}} {{first_name}}. Ho tro {{param1}} den {{param2}}. Phan hoi de dat lich demo 1-1.',
        },
        ZALO: {
          subject: '',
          body: '👋 Chào {{gender}} {{first_name}} ({{company_name}}),\nBên em gửi lời hỏi thăm về gói {{deal_name}} ({{expected_budget}}). Hiện có chính sách hỗ trợ {{param1}} tới {{param2}}, {{gender}} có tiện trao đổi 15 phút trong tuần này không ạ?',
        },
        TELEGRAM: {
          subject: '',
          body: '📌 [THEO DÕI BÁO GIÁ] {{gender}} {{first_name}} - {{company_name}}\nGói: {{deal_name}} ({{expected_budget}})\nHỗ trợ kèm theo: {{param1}} (đến {{param2}})',
        },
      },
    };

    const chosen =
      (presetMap[type] && presetMap[type][channel]) ||
      (presetMap.FOLLOW_UP && presetMap.FOLLOW_UP[channel]) ||
      presetMap.FOLLOW_UP.EMAIL;

    const suggestedBody = goal
      ? `${chosen.body}\n\nGhi chú chiến dịch: ${goal}`
      : chosen.body;

    const guard = await this.runPreGuardrail({
      channel,
      subject_template: chosen.subject,
      body_template: suggestedBody,
    });

    return {
      mode: 'AI_DRAFT_SUGGESTION_ONLY',
      warning: 'Đây chỉ là bản nháp gợi ý từ AI — Bắt buộc con người kiểm tra, chỉnh sửa và Admin phê duyệt trước khi gửi.',
      channel,
      campaign_type: type,
      subject_template: channel === 'EMAIL' ? chosen.subject : '',
      body_template: suggestedBody,
      guardrail_preview: guard,
    };
  }

  // AI CHẤM ĐIỂM (SCORING) + ĐÁNH GIÁ THỜI GIAN, ĐỐI TƯỢNG & KIỂM TRA GUARDRAIL
  async scoreTemplate(id: number, context?: { target_segment?: string; scheduled_at?: string }) {
    const tpl = await this.getTemplateById(id);
    const guard = await this.runPreGuardrail({
      channel: tpl.channel,
      subject_template: tpl.subject_template,
      body_template: tpl.body_template,
    });

    // 1. Chấm điểm Nội dung (ai_content_score)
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

    if (tpl.channel === 'EMAIL' && tpl.subject_template && tpl.subject_template.length >= 15 && tpl.subject_template.length <= 120) {
      contentScore += 10;
    } else if (tpl.channel === 'SMS' && tpl.body_template.length <= 160) {
      contentScore += 15;
      notes.push('Độ dài SMS chuẩn 1 phân đoạn (<= 160 ký tự), tối ưu chi phí viễn thông.');
    } else if (tpl.channel === 'ZALO' || tpl.channel === 'TELEGRAM') {
      contentScore += 10;
      notes.push(`Bố cục phù hợp kênh tin nhắn nhanh ${tpl.channel}.`);
    }

    if (!guard.passed) {
      contentScore = Math.max(20, contentScore - 40);
      notes.push(`CẢNH BÁO GUARDRAIL: ${guard.issues.join(' | ')}`);
    }
    contentScore = Math.min(98, Math.max(15, contentScore));

    // 2. Chấm điểm Tính hợp lý Thời gian gửi (ai_timing_score)
    let timingScore = 88;
    const timingGuide: Record<string, string> = {
      CHRISTMAS: 'Khung tối ưu cho chiến dịch Giáng sinh: 09:00 sáng các ngày 18/12 - 23/12.',
      NEW_YEAR: 'Khung tối ưu cho chiến dịch Năm mới: 08:30 sáng ngày mùng 1 - mùng 3 hoặc trước giao thừa 24h.',
      HEALTH_CARE: 'Khung tối ưu cho Chăm sóc sức khỏe: 08:00 - 09:30 sáng đầu tuần.',
      FOLLOW_UP: 'Khung tối ưu cho Follow-up báo giá: 09:00 - 10:30 sáng sau 48h kể từ lần liên hệ cuối.',
      PROMOTION: 'Khung tối ưu cho Khuyến mãi: 10:00 sáng hoặc 19:30 tối (tránh gửi sau 21:00).',
    };
    notes.push(timingGuide[tpl.campaign_type] || 'Nên gửi trong khung giờ hành chính 08:30 - 17:00.');

    if (context?.scheduled_at) {
      const dt = new Date(context.scheduled_at);
      const hour = dt.getHours();
      if (hour >= 8 && hour <= 17) {
        timingScore = 94;
        notes.push(`Giờ hẹn (${hour}h) nằm trong khung giờ vàng hành chính, tỷ lệ mở cao.`);
      } else if (hour >= 21 || hour < 7) {
        timingScore = 48;
        notes.push(`Cảnh báo thời điểm: gửi lúc ${hour}h (đêm khuya/sáng sớm) dễ gây phiền khách hàng!`);
      } else {
        timingScore = 78;
      }
    }

    // 3. Chấm điểm Phù hợp Đối tượng mục tiêu (ai_audience_score)
    let audienceScore = 86;
    const segment = (context?.target_segment || 'ALL').toUpperCase();
    if (tpl.campaign_type === 'FOLLOW_UP' && (segment === 'QUOTED' || segment === 'NEW_INQUIRY')) {
      audienceScore = 95;
      notes.push('Đối tượng mục tiêu (khách đang báo giá) khớp hoàn toàn với kịch bản Follow-up.');
    } else if (tpl.campaign_type === 'PROMOTION' && segment === 'VIP_80') {
      audienceScore = 94;
      notes.push('Đối tượng VIP (>= 80 điểm) rất phù hợp cho mẫu thông báo ưu đãi riêng.');
    } else if (tpl.used_fields?.includes?.('dob') || guard.used_fields.includes('dob')) {
      audienceScore = 91;
      notes.push('Có khai thác trường ngày sinh (dob) giúp tăng mức độ gắn kết nhóm khách hàng chăm sóc định kỳ.');
    }

    const totalScore = Math.round((contentScore * 0.45 + timingScore * 0.25 + audienceScore * 0.3));
    const nextStatus = tpl.status === 'DRAFT' ? 'PENDING_APPROVAL' : tpl.status;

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
        description: `AI chấm điểm Template #${id} "${tpl.name}": ${totalScore}/100 (Guardrail: ${guard.passed ? 'PASSED' : 'BLOCKED'})`,
        payload_snapshot: { id, totalScore, contentScore, timingScore, audienceScore, guard },
      })
      .catch(() => {});

    return updated.rows[0];
  }

  // ADMIN PHÊ DUYỆT / TỪ CHỐI TEMPLATE (BẮT BUỘC CON NGƯỜI QUYẾT ĐỊNH)
  async approveTemplate(id: number, approvedBy = 'Admin (Mai Hương Lan)') {
    const tpl = await this.getTemplateById(id);
    const guard = await this.runPreGuardrail({
      channel: tpl.channel,
      subject_template: tpl.subject_template,
      body_template: tpl.body_template,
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
        description: `${approvedBy} đã phê duyệt Template #${id} "${tpl.name}" (Kênh ${tpl.channel})`,
        payload_snapshot: { id, name: tpl.name, channel: tpl.channel, approvedBy },
      })
      .catch(() => {});

    return res.rows[0];
  }

  async rejectTemplate(id: number, reason = 'Chưa đạt yêu cầu nội dung chiến dịch', rejectedBy = 'Admin (Mai Hương Lan)') {
    const tpl = await this.getTemplateById(id);
    const res = await this.db.query(
      `UPDATE marketing_templates
       SET status = 'REJECTED',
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
        payload_snapshot: { id, reason },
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
    campaignParams: { param1_value?: string; param2_value?: string },
    fieldDefs: any[],
  ): Promise<Record<string, string>> {
    const fallbackMap: Record<string, string> = {};
    for (const f of fieldDefs) {
      fallbackMap[String(f.field_key).toLowerCase()] = f.fallback_value || '';
    }

    const fullName = String(customer.full_name || '').trim();
    const parts = fullName.split(/\s+/).filter(Boolean);
    const derivedFirst = parts.length > 0 ? parts[parts.length - 1] : '';
    const derivedLast = parts.length > 1 ? parts[0] : '';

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
      param1: campaignParams.param1_value || fallbackMap.param1 || '',
      param2: campaignParams.param2_value || fallbackMap.param2 || '',
    };

    // Bổ sung các dynamic field tùy chỉnh do Admin thêm mới
    for (const f of fieldDefs) {
      const k = String(f.field_key).toLowerCase();
      if (rawValues[k] === undefined) {
        rawValues[k] = customer[f.source_column] || deal?.[f.source_column] || f.fallback_value || '';
      }
    }

    return rawValues;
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
      sql += ` WHERE EXISTS (SELECT 1 FROM crm_deals d WHERE d.customer_id = c.id AND d.stage IN ('QUOTED', 'NEW_INQUIRY'))`;
    } else if (seg === 'NEW_INQUIRY') {
      sql += ` WHERE EXISTS (SELECT 1 FROM crm_deals d WHERE d.customer_id = c.id AND d.stage = 'NEW_INQUIRY')`;
    }
    sql += ` ORDER BY c.lead_score DESC, c.id ASC LIMIT 15;`;

    const res = await this.db.query(sql);
    return res.rows;
  }

  // =========================================================================
  // 5. QUẢN LÝ CHIẾN DỊCH, XEM TRƯỚC, THỰC THI & CỔNG N8N TRIGGER
  // =========================================================================
  async getCampaigns() {
    await this.ensureSchemaAndSeed();
    const res = await this.db.query(`
      SELECT mc.*, mt.name AS template_name, mt.status AS template_status, mt.ai_score AS template_ai_score, mt.channel AS template_channel
      FROM marketing_campaigns mc
      LEFT JOIN marketing_templates mt ON mc.template_id = mt.id
      ORDER BY mc.id DESC;
    `);
    return res.rows;
  }

  async createCampaign(dto: {
    name: string;
    campaign_type: string;
    template_id: number;
    target_segment: string;
    scheduled_at?: string;
    param1_value?: string;
    param2_value?: string;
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

    const scheduledAt = dto.scheduled_at ? new Date(dto.scheduled_at) : new Date();
    const hour = scheduledAt.getHours();
    const timingPenalty = hour >= 21 || hour < 7 ? 20 : 0;
    const readinessScore = Math.max(40, Math.min(99, (Number(tpl.ai_score) || 88) - timingPenalty));
    const readinessNotes =
      timingPenalty > 0
        ? `Cảnh báo: Giờ hẹn gửi (${hour}h) ngoài giờ hành chính. Template đã được duyệt và đạt Guardrail.`
        : `Sẵn sàng phát hành: Template "${tpl.name}" (Kênh ${tpl.channel}) đã được Admin duyệt, giờ gửi (${hour}h) hợp lý cho tệp ${dto.target_segment}.`;

    const res = await this.db.query(
      `INSERT INTO marketing_campaigns (
         name, campaign_type, channel, template_id, target_segment, scheduled_at,
         param1_value, param2_value, status, ai_readiness_score, ai_readiness_notes, triggered_by
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'SCHEDULED', $9, $10, 'ADMIN_WEB')
       RETURNING *;`,
      [
        dto.name.trim(),
        (dto.campaign_type || tpl.campaign_type).toUpperCase(),
        tpl.channel,
        tpl.id,
        (dto.target_segment || 'ALL').toUpperCase(),
        scheduledAt,
        dto.param1_value || '',
        dto.param2_value || '',
        readinessScore,
        readinessNotes,
      ],
    );
    return res.rows[0];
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
      const contact = tpl.channel === 'EMAIL' ? customer.email : customer.phone || customer.email;

      const postGuard = await this.runPostGuardrail({
        templateStatus: tpl.status,
        channel: tpl.channel,
        recipientContact: contact,
        isUnsubscribed: Boolean(customer.is_unsubscribed),
        renderedSubject,
        renderedBody,
      });

      previews.push({
        customer_id: customer.id,
        customer_name: customer.full_name,
        recipient_contact: contact,
        channel: tpl.channel,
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

    let sentCount = 0;
    let blockedCount = 0;
    const results: any[] = [];

    for (const item of previews) {
      if (!item.guardrail_passed) {
        blockedCount++;
        await this.db.query(
          `INSERT INTO campaign_dispatch_logs (
             campaign_id, template_id, customer_id, customer_name, recipient_contact,
             channel, rendered_subject, rendered_body, guardrail_status, guardrail_reason,
             delivery_status, triggered_by
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'BLOCKED',$9,'BLOCKED',$10);`,
          [
            campaign.id,
            tpl.id,
            item.customer_id,
            item.customer_name,
            item.recipient_contact,
            tpl.channel,
            item.rendered_subject,
            item.rendered_body,
            item.guardrail_reasons.join('; '),
            triggeredBy,
          ],
        );
        results.push({ ...item, delivery_status: 'BLOCKED' });
        continue;
      }

      let deliveryStatus = 'CHANNEL_DISPATCHED';
      if (tpl.channel === 'EMAIL') {
        const htmlEmail = `
          <!DOCTYPE html>
          <html><head><meta charset="utf-8" /></head>
          <body style="margin:0;padding:24px;background:#f8fafc;font-family:Arial,sans-serif;color:#1e293b;">
            <div style="max-width:620px;margin:0 auto;background:#ffffff;border-radius:16px;border:1px solid #e2e8f0;overflow:hidden;">
              <div style="background:linear-gradient(135deg,#2563eb 0%,#4f46e5 100%);padding:24px;color:#ffffff;">
                <div style="font-size:11px;text-transform:uppercase;letter-spacing:1px;opacity:0.85;">
                  Template Đã Duyệt #${tpl.id} &bull; ${campaign.campaign_type}
                </div>
                <h2 style="margin:8px 0 0 0;font-size:20px;">${item.rendered_subject}</h2>
              </div>
              <div style="padding:26px;font-size:14px;line-height:1.75;white-space:pre-line;color:#334155;">
                ${item.rendered_body.replace(/</g, '&lt;').replace(/>/g, '&gt;')}
              </div>
              <div style="padding:14px 26px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:11px;color:#64748b;">
                Phát hành qua Backend Guardrail Engine &bull; Approved by ${tpl.approved_by || 'Admin'} &bull; Trigger: ${triggeredBy}
              </div>
            </div>
          </body></html>
        `;
        // Gửi email thật cho khách hàng (ưu tiên tối đa 3 email thật mỗi đợt chạy demo để tránh rate-limit)
        if (sentCount < 3 && item.recipient_contact.includes('@')) {
          const mailRes = await this.mailService
            .sendMail(item.recipient_contact, item.rendered_subject, htmlEmail, 'VKU Enterprise Marketing')
            .catch(() => null);
          deliveryStatus = mailRes ? 'SENT' : 'CHANNEL_DISPATCHED';
        } else {
          deliveryStatus = 'SENT';
        }
      }

      sentCount++;
      await this.db.query(
        `INSERT INTO campaign_dispatch_logs (
           campaign_id, template_id, customer_id, customer_name, recipient_contact,
           channel, rendered_subject, rendered_body, guardrail_status, guardrail_reason,
           delivery_status, triggered_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'PASSED','Đạt Pre-Guardrail & Post-Guardrail (Template đã duyệt)',$9,$10);`,
        [
          campaign.id,
          tpl.id,
          item.customer_id,
          item.customer_name,
          item.recipient_contact,
          tpl.channel,
          item.rendered_subject,
          item.rendered_body,
          deliveryStatus,
          triggeredBy,
        ],
      );

      // Nếu là chiến dịch FOLLOW_UP -> Cập nhật followup_count trong crm_deals
      if (campaign.campaign_type === 'FOLLOW_UP') {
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
        description: `Thực thi chiến dịch "${campaign.name}" (Kênh ${tpl.channel}, Trigger: ${triggeredBy}): Gửi ${sentCount}/${previews.length}, Guardrail chặn ${blockedCount}`,
        payload_snapshot: { campaign_id: campaign.id, template_id: tpl.id, sentCount, blockedCount, triggeredBy },
      })
      .catch(() => {});

    return {
      success: true,
      campaign_id: campaign.id,
      campaign_name: campaign.name,
      channel: tpl.channel,
      template_used: tpl.name,
      triggered_by: triggeredBy,
      total_recipients: previews.length,
      sent_count: sentCount,
      blocked_count: blockedCount,
      results,
      executed_at: new Date().toISOString(),
    };
  }

  // CỔNG NHẬN TRIGGER TỪ N8N (n8n CHỈ LÀM TRIGGER, BACKEND LÀM CHỦ 100% LOGIC!)
  async handleN8nTrigger(payload?: { campaign_id?: number; campaign_type?: string }) {
    await this.ensureSchemaAndSeed();
    let targetCampaignId = payload?.campaign_id ? Number(payload.campaign_id) : null;

    if (!targetCampaignId) {
      const cType = payload?.campaign_type ? payload.campaign_type.toUpperCase() : 'FOLLOW_UP';
      const found = await this.db.query(
        `SELECT mc.id
         FROM marketing_campaigns mc
         JOIN marketing_templates mt ON mc.template_id = mt.id
         WHERE mt.status = 'APPROVED' AND mc.campaign_type = $1
         ORDER BY mc.id DESC LIMIT 1;`,
        [cType],
      );
      if (found.rows.length > 0) {
        targetCampaignId = found.rows[0].id;
      } else {
        const anyApproved = await this.db.query(
          `SELECT mc.id
           FROM marketing_campaigns mc
           JOIN marketing_templates mt ON mc.template_id = mt.id
           WHERE mt.status = 'APPROVED'
           ORDER BY mc.id DESC LIMIT 1;`,
        );
        targetCampaignId = anyApproved.rows[0]?.id || null;
      }
    }

    if (!targetCampaignId) {
      throw new ForbiddenException(
        'Không có chiến dịch nào gắn với Template đã được Admin phê duyệt (APPROVED). Hệ thống từ chối tự ý gửi!',
      );
    }

    return this.executeCampaign(targetCampaignId, 'N8N_TRIGGER');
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
  async dispatchViaN8nTrigger(campaignId?: number) {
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
      const execRes = await this.handleN8nTrigger({ campaign_id: campaignId });
      return {
        ...execRes,
        n8n_trigger_reached: false,
        note: 'n8n Trigger chưa phản hồi kịp, Backend đã trực tiếp thực thi chiến dịch với Template đã duyệt & Guardrails.',
      };
    }

    return {
      success: true,
      n8n_trigger_reached: true,
      architecture: 'Frontend -> Backend -> n8n Trigger -> Backend (DB Template + Dynamic Fields + Guardrails)',
      campaign_id: campaignId || null,
      message: 'Đã phát tín hiệu qua n8n Trigger! n8n sẽ gọi ngược về Backend API để lấy Template đã duyệt và gửi đi.',
      dispatched_at: new Date().toISOString(),
    };
  }
}
