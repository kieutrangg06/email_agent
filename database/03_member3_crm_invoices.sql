-- ====================================================================
-- DATABASE SCRIPT 03: MEMBER 3 - CRM GROWTH, NURTURING & FINANCE INVOICES
-- (OWNER: MEMBER 3 - feature/m3-crm-ocr)
-- Chuẩn hóa theo Đề án Micro-Workflows: 3 Luồng x 12 Nodes
-- ====================================================================

-- 1. Bảng Khách hàng CRM (crm_customers - Phục vụ Luồng 7)
CREATE TABLE IF NOT EXISTS crm_customers (
    id SERIAL PRIMARY KEY,
    full_name VARCHAR(100),
    email VARCHAR(255) UNIQUE NOT NULL,
    phone VARCHAR(30),
    company_name VARCHAR(150),
    lead_score INT DEFAULT 0, -- 0 đến 100
    is_unsubscribed BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_crm_customers_email ON crm_customers (email);
CREATE INDEX IF NOT EXISTS idx_crm_customers_score ON crm_customers (lead_score);

-- 2. Bảng Cơ hội bán hàng (crm_deals - Phục vụ Luồng 7 & Luồng 8)
CREATE TABLE IF NOT EXISTS crm_deals (
    id SERIAL PRIMARY KEY,
    customer_id INT REFERENCES crm_customers(id) ON DELETE CASCADE,
    deal_name VARCHAR(200) NOT NULL,
    expected_budget NUMERIC(15,2) DEFAULT 0,
    stage VARCHAR(30) DEFAULT 'NEW_INQUIRY', -- NEW_INQUIRY, QUOTED, COLD_LEAD, WON, LOST
    campaign_tag VARCHAR(50) DEFAULT 'ORGANIC',
    assigned_sales_rep VARCHAR(100) DEFAULT 'Nguyễn Văn An',
    followup_count INT DEFAULT 0,
    last_contacted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_crm_deals_stage ON crm_deals (stage);
CREATE INDEX IF NOT EXISTS idx_crm_deals_last_contacted ON crm_deals (last_contacted_at);

-- 3. Bảng Hóa đơn Kế toán & Đối soát số học (finance_invoices - Phục vụ Luồng 9)
CREATE TABLE IF NOT EXISTS finance_invoices (
    id SERIAL PRIMARY KEY,
    invoice_number VARCHAR(100) UNIQUE NOT NULL,
    seller_tax_id VARCHAR(50),
    seller_name VARCHAR(255),
    buyer_name VARCHAR(255),
    buyer_email VARCHAR(255),
    issue_date DATE DEFAULT CURRENT_DATE,
    subtotal NUMERIC(15,2) DEFAULT 0,
    vat_amount NUMERIC(15,2) DEFAULT 0,
    total_amount NUMERIC(15,2) DEFAULT 0,
    math_status VARCHAR(30) DEFAULT 'VALIDATED', -- VALIDATED, DISCREPANCY_FLAGGED
    file_storage_path TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_finance_invoices_number ON finance_invoices (invoice_number);
CREATE INDEX IF NOT EXISTS idx_finance_invoices_status ON finance_invoices (math_status);

-- ====================================================================
-- SEED DATA THỬ NGHIỆM CHO THÀNH VIÊN 3
-- ====================================================================

-- Seed Khách hàng CRM
INSERT INTO crm_customers (full_name, email, phone, company_name, lead_score, is_unsubscribed) VALUES
('Trần Văn Bình', 'director@vietcorp.vn', '0912345678', 'Viet Solution Corp', 90, false),
('Mai Hương Lan', 'lan.mai@vku.udn.vn', '0988776655', 'Đại học VKU', 85, false),
('Nguyễn Văn Minh', 'contact@partner.vn', '0903334444', 'Minh Phát Logistics', 65, false)
ON CONFLICT (email) DO UPDATE SET
    full_name = EXCLUDED.full_name,
    phone = EXCLUDED.phone,
    company_name = EXCLUDED.company_name,
    lead_score = EXCLUDED.lead_score;

-- Seed Cơ hội bán hàng CRM Deals
INSERT INTO crm_deals (customer_id, deal_name, expected_budget, stage, campaign_tag, followup_count, last_contacted_at) VALUES
(1, 'Hợp đồng phần mềm ERP Doanh nghiệp', 120000000, 'NEW_INQUIRY', 'ENTERPRISE_HIGH_VALUE', 0, NOW()),
(2, 'Hệ thống AI Email Helpdesk VKU', 60000000, 'QUOTED', 'ENTERPRISE_HIGH_VALUE', 1, NOW() - INTERVAL '3 days'),
(3, 'Tư vấn giải pháp quản lý kho', 15000000, 'QUOTED', 'SME_RETAIL', 2, NOW() - INTERVAL '4 days')
ON CONFLICT DO NOTHING;

-- Seed Hóa đơn Kế toán (Valid vs Discrepancy Flagged)
INSERT INTO finance_invoices (invoice_number, seller_tax_id, seller_name, buyer_name, buyer_email, issue_date, subtotal, vat_amount, total_amount, math_status, file_storage_path) VALUES
('INV-2026-0899', '0101234567', 'Công ty TNHH Thiết Bị Điện Tử', 'Trần Văn Bình', 'director@vietcorp.vn', '2026-10-02', 10000000.00, 1000000.00, 11000000.00, 'VALIDATED', '/var/storage/invoices/inv_2026_0899.pdf'),
('INV-2026-0900', '0309876543', 'Công ty Cổ phần Logistics Global', 'Nguyễn Văn Minh', 'contact@partner.vn', '2026-10-03', 5000000.00, 500000.00, 5800000.00, 'DISCREPANCY_FLAGGED', '/var/storage/invoices/inv_2026_0900.pdf'),
('INV-843950', '0402123456', 'Công ty Cổ phần Giải pháp Số NovaCRM', 'Tập Đoàn An Phát', 'contact@anphat.vn', '2026-10-04', 50000000.00, 5000000.00, 55000000.00, 'VALIDATED', '/var/storage/invoices/inv_843950.png')
ON CONFLICT (invoice_number) DO UPDATE SET
    subtotal = EXCLUDED.subtotal,
    vat_amount = EXCLUDED.vat_amount,
    total_amount = EXCLUDED.total_amount,
    math_status = EXCLUDED.math_status;

-- ====================================================================
-- MỞ RỘNG PHÂN HỆ EMAIL MARKETING, KHO TEMPLATE, DYNAMIC FIELDS & GUARDRAILS
-- ====================================================================

ALTER TABLE crm_customers ADD COLUMN IF NOT EXISTS first_name VARCHAR(60);
ALTER TABLE crm_customers ADD COLUMN IF NOT EXISTS last_name VARCHAR(60);
ALTER TABLE crm_customers ADD COLUMN IF NOT EXISTS gender VARCHAR(20) DEFAULT 'Anh/Chị';
ALTER TABLE crm_customers ADD COLUMN IF NOT EXISTS dob DATE;

-- 4. Bảng Quản lý Biến Động (Dynamic Fields)
CREATE TABLE IF NOT EXISTS marketing_dynamic_fields (
    id SERIAL PRIMARY KEY,
    field_key VARCHAR(60) UNIQUE NOT NULL,
    label VARCHAR(120) NOT NULL,
    description TEXT,
    source_type VARCHAR(30) DEFAULT 'CUSTOMER', -- CUSTOMER, DEAL, CAMPAIGN_PARAM
    source_column VARCHAR(60),
    fallback_value VARCHAR(255) DEFAULT '',
    is_required BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 5. Bảng Kho Template Email Marketing & Trạng thái Duyệt + AI Scoring + Mặc định theo mùa
CREATE TABLE IF NOT EXISTS marketing_templates (
    id SERIAL PRIMARY KEY,
    name VARCHAR(200) NOT NULL,
    channel VARCHAR(20) NOT NULL DEFAULT 'EMAIL',
    campaign_type VARCHAR(50) NOT NULL DEFAULT 'FOLLOW_UP', -- CHRISTMAS, NEW_YEAR, HEALTH_CARE, FOLLOW_UP, PROMOTION
    subject_template VARCHAR(255),
    body_template TEXT NOT NULL,
    used_fields JSONB DEFAULT '[]'::jsonb,
    brand_color VARCHAR(30) DEFAULT '#2563eb',
    logo_url TEXT DEFAULT '',
    company_name VARCHAR(150) DEFAULT 'VKU Enterprise',
    is_default BOOLEAN NOT NULL DEFAULT FALSE,
    status VARCHAR(30) NOT NULL DEFAULT 'DRAFT', -- DRAFT, PENDING_APPROVAL, APPROVED, REJECTED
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
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE marketing_templates ADD COLUMN IF NOT EXISTS is_default BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX IF NOT EXISTS idx_marketing_templates_channel ON marketing_templates (channel);
CREATE INDEX IF NOT EXISTS idx_marketing_templates_status ON marketing_templates (status);

-- 6. Bảng Quản lý Chiến dịch Email Marketing (Chỉ được dùng Template đã APPROVED)
CREATE TABLE IF NOT EXISTS marketing_campaigns (
    id SERIAL PRIMARY KEY,
    name VARCHAR(200) NOT NULL,
    campaign_type VARCHAR(50) NOT NULL DEFAULT 'FOLLOW_UP',
    channel VARCHAR(20) NOT NULL DEFAULT 'EMAIL',
    template_id INT NOT NULL REFERENCES marketing_templates(id) ON DELETE RESTRICT,
    target_segment VARCHAR(50) NOT NULL DEFAULT 'ALL', -- ALL, VIP_80, QUOTED, NEW_INQUIRY, GENDER_MALE, GENDER_FEMALE, UNDER_30, OVER_30, HEALTH_CARE_BIRTHDAY
    scheduled_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    param1_value VARCHAR(255) DEFAULT '',
    param2_value VARCHAR(255) DEFAULT '',
    custom_params JSONB DEFAULT '{}'::jsonb,
    status VARCHAR(30) NOT NULL DEFAULT 'SCHEDULED', -- DRAFT, SCHEDULED, COMPLETED, BLOCKED_BY_GUARDRAIL
    ai_readiness_score INT,
    ai_readiness_notes TEXT,
    total_recipients INT DEFAULT 0,
    sent_count INT DEFAULT 0,
    blocked_count INT DEFAULT 0,
    triggered_by VARCHAR(50) DEFAULT 'ADMIN_WEB', -- ADMIN_WEB, N8N_TRIGGER
    last_executed_at TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE marketing_campaigns ADD COLUMN IF NOT EXISTS custom_params JSONB DEFAULT '{}'::jsonb;

-- 7. Bảng Lịch sử Gửi & Kiểm soát Guardrail cho từng khách hàng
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
    guardrail_status VARCHAR(20) NOT NULL DEFAULT 'PASSED', -- PASSED, BLOCKED
    guardrail_reason TEXT,
    delivery_status VARCHAR(30) NOT NULL DEFAULT 'SENT', -- SENT, BLOCKED, FAILED
    triggered_by VARCHAR(50) DEFAULT 'BACKEND',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_campaign_dispatch_logs_campaign ON campaign_dispatch_logs (campaign_id);

-- 8. Bảng Luật Rào Chắn Guardrails cho Email Marketing (Admin bật/tắt/thêm luật trên Web)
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

-- 9. Mở rộng Guardrails & Phê duyệt Kế toán trưởng cho bảng Hóa đơn (Luồng 9)
ALTER TABLE finance_invoices ADD COLUMN IF NOT EXISTS approval_status VARCHAR(30) DEFAULT 'PENDING_REVIEW';
ALTER TABLE finance_invoices ADD COLUMN IF NOT EXISTS approved_by VARCHAR(150);
ALTER TABLE finance_invoices ADD COLUMN IF NOT EXISTS approved_at TIMESTAMP;
ALTER TABLE finance_invoices ADD COLUMN IF NOT EXISTS rejection_reason TEXT;
ALTER TABLE finance_invoices ADD COLUMN IF NOT EXISTS guardrail_passed BOOLEAN DEFAULT TRUE;
ALTER TABLE finance_invoices ADD COLUMN IF NOT EXISTS guardrail_issues JSONB DEFAULT '[]'::jsonb;
ALTER TABLE finance_invoices ADD COLUMN IF NOT EXISTS vat_rate_pct NUMERIC(6,2);
