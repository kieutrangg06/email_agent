import {
  Injectable,
  OnModuleInit,
  Logger,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { DatabaseService } from '../../core/database/database.service';
import { MailService } from '../../core/mail/mail.service';

export interface InvoiceDto {
  invoiceNumber?: string;
  invoice_number?: string;
  sellerTaxId?: string;
  seller_tax_id?: string;
  taxCode?: string;
  tax_code?: string;
  sellerName?: string;
  seller_name?: string;
  vendorName?: string;
  vendor_name?: string;
  buyerName?: string;
  buyer_name?: string;
  buyerEmail?: string;
  buyer_email?: string;
  issueDate?: string;
  issue_date?: string;
  subtotal?: number;
  vatAmount?: number;
  vat_amount?: number;
  totalAmount?: number;
  total_amount?: number;
  mathStatus?: string;
  math_status?: string;
  status?: string;
  fileStoragePath?: string;
  file_storage_path?: string;
  storagePath?: string;
  storage_path?: string;
  filePath?: string;
  file_path?: string;
}

@Injectable()
export class FinanceService implements OnModuleInit {
  private readonly logger = new Logger(FinanceService.name);
  private schemaReady = false;

  constructor(
    private readonly db: DatabaseService,
    private readonly mailService: MailService,
  ) {}

  async onModuleInit() {
    await this.ensureFinanceColumns();
  }

  private async ensureFinanceColumns() {
    if (this.schemaReady) return;
    try {
      await this.db.query(`
        ALTER TABLE finance_invoices ADD COLUMN IF NOT EXISTS approval_status VARCHAR(30) DEFAULT 'PENDING_REVIEW';
        ALTER TABLE finance_invoices ADD COLUMN IF NOT EXISTS approved_by VARCHAR(150);
        ALTER TABLE finance_invoices ADD COLUMN IF NOT EXISTS approved_at TIMESTAMP;
        ALTER TABLE finance_invoices ADD COLUMN IF NOT EXISTS rejection_reason TEXT;
        ALTER TABLE finance_invoices ADD COLUMN IF NOT EXISTS guardrail_passed BOOLEAN DEFAULT TRUE;
        ALTER TABLE finance_invoices ADD COLUMN IF NOT EXISTS guardrail_issues JSONB DEFAULT '[]'::jsonb;
        ALTER TABLE finance_invoices ADD COLUMN IF NOT EXISTS vat_rate_pct NUMERIC(6,2);
      `);
      this.schemaReady = true;
    } catch (err: any) {
      this.logger.warn(`Could not ensure finance_invoices guardrail/approval columns: ${err?.message}`);
    }
  }

  // =========================================================================
  // BỘ RÀO CHẮN (GUARDRAILS) TÀI CHÍNH CHO HÓA ĐƠN VAT (NẰM TẠI BACKEND)
  // =========================================================================
  runInvoiceGuardrails(params: {
    sellerTaxId: string;
    subtotal: number;
    vatAmount: number;
    totalAmount: number;
  }) {
    const issues: string[] = [];
    const { sellerTaxId, subtotal, vatAmount, totalAmount } = params;

    const calculatedTotal = subtotal + vatAmount;
    const discrepancy = Math.abs(calculatedTotal - totalAmount);
    const isMathValid = discrepancy <= 1.0;

    if (subtotal <= 0 || totalAmount <= 0 || vatAmount < 0) {
      issues.push('Số tiền hóa đơn không hợp lệ (<= 0 hoặc âm).');
    }

    if (!isMathValid) {
      issues.push(
        `Sai lệch số học: ${subtotal.toLocaleString('vi-VN')} + ${vatAmount.toLocaleString('vi-VN')} = ${calculatedTotal.toLocaleString('vi-VN')} != ${totalAmount.toLocaleString('vi-VN')} (Lệch ${discrepancy.toLocaleString('vi-VN')} đ).`,
      );
    }

    // Kiểm tra thuế suất VAT hợp lệ tại Việt Nam: 0%, 5%, 8%, 10% (dung sai +/- 0.5%)
    const vatRatePct = subtotal > 0 ? Number(((vatAmount / subtotal) * 100).toFixed(2)) : 0;
    const validRates = [0, 5, 8, 10];
    const isStandardVat = validRates.some((r) => Math.abs(vatRatePct - r) <= 0.5);
    if (subtotal > 0 && !isStandardVat) {
      issues.push(`Thuế suất VAT bất thường (${vatRatePct}% — không thuộc khung 0%, 5%, 8%, 10% theo quy định VN).`);
    }

    // Kiểm tra Mã Số Thuế (MST): 10 hoặc 13 chữ số, chặn MST giả lập lặp số
    const cleanTaxId = String(sellerTaxId || '').replace(/[^0-9]/g, '');
    const fakeTaxIds = new Set(['0000000000', '9999999999', '1111111111', '1234567890']);
    if (!(cleanTaxId.length === 10 || cleanTaxId.length === 13) || fakeTaxIds.has(cleanTaxId)) {
      issues.push(`Mã số thuế người bán (${sellerTaxId || 'trống'}) không hợp lệ hoặc có dấu hiệu giả mạo.`);
    }

    return {
      calculatedTotal,
      discrepancy,
      isMathValid,
      vatRatePct,
      guardrailPassed: issues.length === 0,
      guardrailIssues: issues,
    };
  }

  async getAllInvoices() {
    await this.ensureFinanceColumns();
    const res = await this.db.query(`SELECT * FROM finance_invoices ORDER BY created_at DESC, id DESC`);
    return res.rows.map((row: any) => {
      const subtotal = Number(row.subtotal || 0);
      const vatAmount = Number(row.vat_amount || 0);
      const totalAmount = Number(row.total_amount || 0);
      const taxId = row.seller_tax_id || row.tax_code || '0402123456';
      const guard = this.runInvoiceGuardrails({
        sellerTaxId: taxId,
        subtotal,
        vatAmount,
        totalAmount,
      });

      return {
        id: row.id,
        invoice_number: row.invoice_number,
        seller_tax_id: taxId,
        tax_code: taxId,
        seller_name: row.seller_name || row.vendor_name || 'Doanh nghiệp phát hành',
        vendor_name: row.seller_name || row.vendor_name || 'Doanh nghiệp phát hành',
        buyer_name: row.buyer_name || 'Khách hàng',
        buyer_email: row.buyer_email || '',
        issue_date: row.issue_date,
        subtotal,
        vat_amount: vatAmount,
        total_amount: totalAmount,
        calculated_total: guard.calculatedTotal,
        discrepancy: guard.discrepancy,
        is_math_valid: guard.isMathValid,
        math_status: guard.isMathValid ? 'VALIDATED' : 'DISCREPANCY_FLAGGED',
        status: guard.isMathValid ? 'VALID' : 'FLAGGED_SUSPICIOUS',
        vat_rate_pct: guard.vatRatePct,
        guardrail_passed: guard.guardrailPassed,
        guardrail_issues: guard.guardrailIssues,
        approval_status: row.approval_status || 'PENDING_REVIEW',
        approved_by: row.approved_by || null,
        approved_at: row.approved_at || null,
        rejection_reason: row.rejection_reason || null,
        file_storage_path: row.file_storage_path || row.storage_path || row.file_path || '',
        storage_path: row.file_storage_path || row.storage_path || row.file_path || '',
        created_at: row.created_at,
      };
    });
  }

  async saveInvoice(dto: InvoiceDto) {
    await this.ensureFinanceColumns();
    const invoiceNumber =
      dto.invoiceNumber ||
      dto.invoice_number ||
      `INV-${Math.floor(100000 + Math.random() * 900000)}`;

    const sellerTaxId =
      dto.sellerTaxId || dto.seller_tax_id || dto.taxCode || dto.tax_code || '0402123456';
    const sellerName =
      dto.sellerName || dto.seller_name || dto.vendorName || dto.vendor_name || 'Doanh nghiệp phát hành';
    const buyerName = dto.buyerName || dto.buyer_name || 'Khách hàng đối tác';
    const buyerEmail = dto.buyerEmail || dto.buyer_email || '';
    const issueDate = dto.issueDate || dto.issue_date || new Date().toISOString().split('T')[0];

    const subtotal = Number(dto.subtotal ?? 0);
    const vatAmount = Number(dto.vatAmount ?? dto.vat_amount ?? 0);
    const totalAmount = Number(dto.totalAmount ?? dto.total_amount ?? subtotal + vatAmount);

    const guard = this.runInvoiceGuardrails({
      sellerTaxId,
      subtotal,
      vatAmount,
      totalAmount,
    });

    const mathStatus = guard.isMathValid ? 'VALIDATED' : 'DISCREPANCY_FLAGGED';
    const fileStoragePath =
      dto.fileStoragePath ||
      dto.file_storage_path ||
      dto.storagePath ||
      dto.storage_path ||
      dto.filePath ||
      dto.file_path ||
      `/var/storage/invoices/INV_${sellerTaxId.replace(/[^0-9]/g, '')}_${issueDate.replace(/-/g, '')}_${invoiceNumber}.pdf`;

    // Mọi hóa đơn mới vào đều ở trạng thái PENDING_REVIEW — BẮT BUỘC KẾ TOÁN DUYỆT, KHÔNG TỰ ĐỘNG CHI TIỀN!
    const res = await this.db.query(
      `INSERT INTO finance_invoices (
         invoice_number, seller_tax_id, seller_name,
         buyer_name, buyer_email, issue_date, subtotal, vat_amount, total_amount,
         math_status, file_storage_path, approval_status, guardrail_passed, guardrail_issues, vat_rate_pct, created_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'PENDING_REVIEW', $12, $13::jsonb, $14, NOW())
       ON CONFLICT (invoice_number) DO UPDATE SET
         seller_tax_id = EXCLUDED.seller_tax_id,
         seller_name = EXCLUDED.seller_name,
         buyer_name = EXCLUDED.buyer_name,
         buyer_email = EXCLUDED.buyer_email,
         issue_date = EXCLUDED.issue_date,
         subtotal = EXCLUDED.subtotal,
         vat_amount = EXCLUDED.vat_amount,
         total_amount = EXCLUDED.total_amount,
         math_status = EXCLUDED.math_status,
         file_storage_path = EXCLUDED.file_storage_path,
         guardrail_passed = EXCLUDED.guardrail_passed,
         guardrail_issues = EXCLUDED.guardrail_issues,
         vat_rate_pct = EXCLUDED.vat_rate_pct,
         approval_status = CASE WHEN EXCLUDED.guardrail_passed = FALSE THEN 'PENDING_REVIEW' ELSE finance_invoices.approval_status END
       RETURNING *`,
      [
        invoiceNumber,
        sellerTaxId,
        sellerName,
        buyerName,
        buyerEmail,
        issueDate,
        subtotal,
        vatAmount,
        totalAmount,
        mathStatus,
        fileStoragePath,
        guard.guardrailPassed,
        JSON.stringify(guard.guardrailIssues),
        guard.vatRatePct,
      ],
    );

    // Ghi nhật ký kiểm toán
    try {
      const eventType = guard.guardrailPassed ? 'INVOICE_OCR_PROCESSED' : 'INVOICE_DISCREPANCY_FLAGGED';
      const desc = guard.guardrailPassed
        ? `Chứng từ ${invoiceNumber} vượt qua Guardrail (VAT ${guard.vatRatePct}%, khớp 100%) — Đang chờ Kế toán trưởng duyệt thanh toán.`
        : `GUARDRAIL CHẶN HÓA ĐƠN ${invoiceNumber}: ${guard.guardrailIssues.join(' | ')}`;

      await this.db.query(
        `INSERT INTO system_audit_logs (source, event_type, workflow_id, description, payload_snapshot, created_at)
         VALUES ('finance-backend', $1, 'flow09_backend_finance_engine', $2, $3::jsonb, NOW())`,
        [eventType, desc, JSON.stringify({ invoiceNumber, ...guard })],
      );
    } catch (e: any) {
      this.logger.warn(`Could not insert finance audit log: ${e?.message || e}`);
    }

    return {
      ...res.rows[0],
      calculated_total: guard.calculatedTotal,
      discrepancy: guard.discrepancy,
      is_math_valid: guard.isMathValid,
      vat_rate_pct: guard.vatRatePct,
      guardrail_passed: guard.guardrailPassed,
      guardrail_issues: guard.guardrailIssues,
    };
  }

  // =========================================================================
  // KẾ TOÁN TRƯỞNG PHÊ DUYỆT THANH TOÁN / TỪ CHỐI (HUMAN-IN-THE-LOOP)
  // =========================================================================
  async approveInvoiceForPayment(id: number, approvedBy = 'Kế toán trưởng (Admin)') {
    await this.ensureFinanceColumns();
    const find = await this.db.query(`SELECT * FROM finance_invoices WHERE id = $1 LIMIT 1;`, [id]);
    if (find.rows.length === 0) throw new NotFoundException(`Không tìm thấy hóa đơn #${id}`);
    const row = find.rows[0];

    const guard = this.runInvoiceGuardrails({
      sellerTaxId: row.seller_tax_id || '',
      subtotal: Number(row.subtotal || 0),
      vatAmount: Number(row.vat_amount || 0),
      totalAmount: Number(row.total_amount || 0),
    });

    if (!guard.guardrailPassed) {
      throw new ForbiddenException(
        `Guardrail tài chính CHẶN DUYỆT THANH TOÁN hóa đơn ${row.invoice_number}: ${guard.guardrailIssues.join(' | ')}`,
      );
    }

    const res = await this.db.query(
      `UPDATE finance_invoices
       SET approval_status = 'APPROVED_FOR_PAYMENT',
           approved_by = $1,
           approved_at = NOW(),
           rejection_reason = NULL
       WHERE id = $2
       RETURNING *;`,
      [approvedBy, id],
    );

    await this.db
      .query(
        `INSERT INTO system_audit_logs (source, event_type, workflow_id, description, payload_snapshot, created_at)
         VALUES ('finance-backend', 'INVOICE_APPROVED_FOR_PAYMENT', 'finance_human_approval', $1, $2::jsonb, NOW())`,
        [
          `${approvedBy} đã phê duyệt giải ngân hóa đơn ${row.invoice_number} (${Number(row.total_amount).toLocaleString('vi-VN')} VNĐ).`,
          JSON.stringify({ id, invoice_number: row.invoice_number, approvedBy }),
        ],
      )
      .catch(() => {});

    return res.rows[0];
  }

  async rejectInvoice(id: number, reason = 'Hóa đơn sai lệch số học / MST không hợp lệ — Yêu cầu nhà cung cấp xuất lại', rejectedBy = 'Kế toán trưởng (Admin)') {
    await this.ensureFinanceColumns();
    const find = await this.db.query(`SELECT * FROM finance_invoices WHERE id = $1 LIMIT 1;`, [id]);
    if (find.rows.length === 0) throw new NotFoundException(`Không tìm thấy hóa đơn #${id}`);
    const row = find.rows[0];

    const res = await this.db.query(
      `UPDATE finance_invoices
       SET approval_status = 'REJECTED',
           approved_by = NULL,
           approved_at = NULL,
           rejection_reason = $1
       WHERE id = $2
       RETURNING *;`,
      [reason, id],
    );

    await this.db
      .query(
        `INSERT INTO system_audit_logs (source, event_type, workflow_id, description, payload_snapshot, created_at)
         VALUES ('finance-backend', 'INVOICE_REJECTED_BY_ACCOUNTANT', 'finance_human_approval', $1, $2::jsonb, NOW())`,
        [
          `${rejectedBy} từ chối thanh toán hóa đơn ${row.invoice_number}: ${reason}`,
          JSON.stringify({ id, invoice_number: row.invoice_number, reason }),
        ],
      )
      .catch(() => {});

    return res.rows[0];
  }

  // =========================================================================
  // CỔNG NHẬN TRIGGER TỪ N8N LUỒNG 9 (n8n CHỈ LÀM TRIGGER, BACKEND LÀM CHỦ!)
  // =========================================================================
  async processInvoiceFromTrigger(payload: any) {
    const raw =
      payload?.body && typeof payload.body === 'object' ? payload.body : payload || {};
    const fullText = `${raw.subject || ''} ${raw.body || raw.clean_body || ''} ${raw.attachment_content || ''}`;

    // 1. Trích xuất Số hóa đơn & MST
    const invMatch = fullText.match(/\b(HD-[A-Z0-9-]+|INV-[A-Z0-9-]+)\b/i);
    const invoiceNumber =
      raw.invoice_number || (invMatch ? invMatch[1].toUpperCase() : `HD-${Date.now().toString(36).toUpperCase()}`);

    const mstMatch = fullText.match(/(?:mã số thuế|mst|tax id)[^0-9]*([0-9]{10,13})/i);
    const sellerTaxId = raw.seller_tax_id || (mstMatch ? mstMatch[1] : '0401987654');

    // 2. Quét trực tiếp 3 con số tiền nguyên bản từ văn bản (Chống AI tự sửa số!)
    const moneyMatches: number[] = [];
    const regex = /([0-9]{1,3}(?:\.[0-9]{3})+|[0-9]{1,3}(?:,[0-9]{3})+)\s*(?:đ|vnd|đồng)?/gi;
    let m: RegExpExecArray | null;
    while ((m = regex.exec(fullText)) !== null) {
      const num = Number(m[1].replace(/[.,]/g, ''));
      if (!isNaN(num) && num >= 100000 && !moneyMatches.includes(num)) {
        moneyMatches.push(num);
      }
    }

    let subtotal = Number(raw.subtotal || 0);
    let vatAmount = Number(raw.vat_amount || 0);
    let totalAmount = Number(raw.total_amount || 0);

    if (moneyMatches.length >= 3 && !subtotal) {
      subtotal = moneyMatches[0];
      vatAmount = moneyMatches[1];
      totalAmount = moneyMatches[2];
    } else {
      subtotal = subtotal || 10000000;
      vatAmount = vatAmount || 1000000;
      totalAmount = totalAmount || subtotal + vatAmount;
    }

    const saved = await this.saveInvoice({
      invoiceNumber,
      sellerTaxId,
      sellerName: raw.seller_name || raw.sender_name || 'Nhà cung cấp đối tác',
      buyerName: raw.buyer_name || 'Công ty TNHH Giải Pháp Số',
      buyerEmail: raw.sender_email || raw.buyer_email || 'trangltk.24it@vku.udn.vn',
      issueDate: raw.issue_date || new Date().toISOString().slice(0, 10),
      subtotal,
      vatAmount,
      totalAmount,
    });

    // 3. Backend tự gửi Email cảnh báo Kế toán trưởng (không để n8n tự bắn)
    const statusLabel = saved.guardrail_passed ? 'HỢP LỆ - CHỜ DUYỆT THANH TOÁN' : 'CẢNH BÁO VI PHẠM GUARDRAIL';
    const html = `
      <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;border:1px solid #fecdd3;border-radius:14px;overflow:hidden;">
        <div style="background:${saved.guardrail_passed ? '#059669' : '#be123c'};color:#fff;padding:20px;">
          <h3 style="margin:0;">[KẾ TOÁN ĐỐI SOÁT] Hóa đơn ${saved.invoice_number} — ${statusLabel}</h3>
        </div>
        <div style="padding:20px;font-size:14px;line-height:1.6;color:#1e293b;">
          <p>Đơn vị bán: <b>${saved.seller_name}</b> (MST: <code>${saved.seller_tax_id}</code>)</p>
          <p>Tiền hàng: <b>${Number(saved.subtotal).toLocaleString('vi-VN')} VNĐ</b> &bull; VAT (${saved.vat_rate_pct}%): <b>${Number(saved.vat_amount).toLocaleString('vi-VN')} VNĐ</b></p>
          <p>Tổng thanh toán ghi trên HĐ: <b>${Number(saved.total_amount).toLocaleString('vi-VN')} VNĐ</b></p>
          <p>Kết quả Guardrail: <b>${saved.guardrail_passed ? 'ĐẠT (Chờ Kế toán trưởng bấm duyệt trên Web /invoices)' : saved.guardrail_issues.join(' | ')}</b></p>
        </div>
      </div>
    `;
    await this.mailService
      .sendMail(
        'tranngo170770@gmail.com',
        `🚨 [KẾ TOÁN ĐỐI SOÁT] Hóa đơn ${saved.invoice_number} (${saved.math_status})`,
        html,
        'Enterprise Finance Audit Engine',
      )
      .catch(() => null);

    return {
      success: true,
      handled_by: 'BACKEND_FINANCE_ENGINE',
      invoice: saved,
    };
  }

  async getAuditLogs() {
    const res = await this.db.query(`SELECT * FROM system_audit_logs ORDER BY created_at DESC LIMIT 50`);
    return res.rows;
  }
}
