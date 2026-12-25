import { Injectable, BadRequestException, NotFoundException, Logger } from '@nestjs/common';
import { DatabaseService } from '../../core/database/database.service';

export class CrmCustomerDto {
  email: string;
  sender_email?: string;
  customer_email?: string;
  fullName?: string;
  full_name?: string;
  firstName?: string;
  first_name?: string;
  lastName?: string;
  last_name?: string;
  gender?: string;
  dob?: string | null;
  phone?: string;
  companyName?: string;
  company_name?: string;
  company?: string;
  leadScore?: number;
  lead_score?: number;
  isUnsubscribed?: boolean;
  is_unsubscribed?: boolean;
}

export class CrmDealDto {
  customerId?: number;
  customer_id?: number;
  email?: string;
  sender_email?: string;
  dealName?: string;
  deal_name?: string;
  expectedBudget?: number;
  expected_budget?: number;
  stage?: string;
  campaignTag?: string;
  campaign_tag?: string;
  assignedSalesRep?: string;
  assigned_sales_rep?: string;
}

@Injectable()
export class CrmService {
  private readonly logger = new Logger(CrmService.name);

  constructor(private readonly db: DatabaseService) {}

  private deriveNameParts(fullName: string, firstName?: string, lastName?: string) {
    const cleanFull = String(fullName || '').trim();
    const parts = cleanFull.split(/\s+/).filter(Boolean);
    const derivedFirst = parts.length > 0 ? parts[parts.length - 1] : 'Quý khách';
    const derivedLast = parts.length > 1 ? parts.slice(0, -1).join(' ') : '';
    const f = String(firstName || '').trim() || derivedFirst;
    const l = String(lastName || '').trim() || derivedLast;
    const mergedFull = cleanFull || `${l} ${f}`.trim() || 'Khách hàng tiềm năng';
    return { fullName: mergedFull, firstName: f, lastName: l };
  }

  async getAllCustomers() {
    const res = await this.db.query(
      `SELECT * FROM crm_customers ORDER BY created_at DESC`
    );
    return res.rows.map((row: any) => {
      const derived = this.deriveNameParts(row.full_name, row.first_name, row.last_name);
      return {
        id: row.id,
        full_name: derived.fullName,
        first_name: derived.firstName,
        last_name: derived.lastName,
        gender: row.gender || 'Anh/Chị',
        dob: row.dob ? new Date(row.dob).toISOString().slice(0, 10) : null,
        email: row.email,
        phone: row.phone || '',
        company_name: row.company_name || row.company || 'Doanh nghiệp đối tác',
        lead_score: Number(row.lead_score || 0),
        is_unsubscribed: Boolean(row.is_unsubscribed),
        created_at: row.created_at,
        updated_at: row.updated_at,
      };
    });
  }

  async upsertCustomer(dto: CrmCustomerDto) {
    if (!dto || typeof dto !== 'object') {
      throw new BadRequestException('Request body is required');
    }

    const rawEmail = dto.email || dto.sender_email || dto.customer_email;
    if (!rawEmail || typeof rawEmail !== 'string' || !rawEmail.trim()) {
      throw new BadRequestException('Email is required and must be a valid non-empty string');
    }
    const email = rawEmail.trim().toLowerCase();

    const rawFull =
      dto.fullName ||
      dto.full_name ||
      `${dto.lastName || dto.last_name || ''} ${dto.firstName || dto.first_name || ''}`.trim() ||
      'Khách hàng tiềm năng';
    const { fullName, firstName, lastName } = this.deriveNameParts(
      rawFull,
      dto.firstName || dto.first_name,
      dto.lastName || dto.last_name,
    );
    const gender = String(dto.gender || '').trim() || 'Anh/Chị';
    const dob = dto.dob ? String(dto.dob).slice(0, 10) : null;
    const phone = dto.phone || null;
    const company = dto.companyName || dto.company_name || dto.company || 'Doanh nghiệp đối tác';
    const leadScore = Number(dto.leadScore ?? dto.lead_score ?? 65);
    const isUnsubscribed = Boolean(dto.isUnsubscribed ?? dto.is_unsubscribed ?? false);

    const res = await this.db.query(
      `INSERT INTO crm_customers (email, full_name, first_name, last_name, gender, dob, phone, company_name, lead_score, is_unsubscribed, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6::date, $7, $8, $9, $10, NOW())
       ON CONFLICT (email) DO UPDATE SET
         full_name = CASE
           WHEN EXCLUDED.full_name IS NOT NULL AND EXCLUDED.full_name NOT IN ('', 'Khách hàng tiềm năng', 'Quý khách', 'Khách hàng')
             THEN EXCLUDED.full_name
           ELSE COALESCE(NULLIF(crm_customers.full_name, ''), EXCLUDED.full_name)
         END,
         first_name = CASE
           WHEN EXCLUDED.full_name IS NOT NULL AND EXCLUDED.full_name NOT IN ('', 'Khách hàng tiềm năng', 'Quý khách', 'Khách hàng')
             THEN COALESCE(NULLIF(EXCLUDED.first_name, ''), crm_customers.first_name)
           ELSE crm_customers.first_name
         END,
         last_name = CASE
           WHEN EXCLUDED.full_name IS NOT NULL AND EXCLUDED.full_name NOT IN ('', 'Khách hàng tiềm năng', 'Quý khách', 'Khách hàng')
             THEN COALESCE(NULLIF(EXCLUDED.last_name, ''), crm_customers.last_name)
           ELSE crm_customers.last_name
         END,
         gender = COALESCE(NULLIF(EXCLUDED.gender, ''), crm_customers.gender),
         dob = COALESCE(EXCLUDED.dob, crm_customers.dob),
         phone = COALESCE(NULLIF(EXCLUDED.phone, ''), crm_customers.phone),
         company_name = CASE
           WHEN EXCLUDED.company_name IS NOT NULL AND EXCLUDED.company_name NOT IN ('', 'Doanh nghiệp đối tác', 'Quý doanh nghiệp')
             THEN EXCLUDED.company_name
           ELSE COALESCE(NULLIF(crm_customers.company_name, ''), EXCLUDED.company_name)
         END,
         lead_score = GREATEST(EXCLUDED.lead_score, crm_customers.lead_score),
         is_unsubscribed = EXCLUDED.is_unsubscribed,
         updated_at = NOW()
       RETURNING *`,
      [email, fullName, firstName, lastName, gender, dob, phone, company, leadScore, isUnsubscribed]
    );

    return res.rows[0];
  }

  async updateCustomer(id: number, dto: Partial<CrmCustomerDto>) {
    const cur = await this.db.query(`SELECT * FROM crm_customers WHERE id = $1 LIMIT 1;`, [id]);
    if (cur.rows.length === 0) {
      throw new NotFoundException(`Không tìm thấy khách hàng CRM #${id}`);
    }
    const existing = cur.rows[0];
    const nextFirst = dto.first_name ?? dto.firstName ?? existing.first_name ?? '';
    const nextLast = dto.last_name ?? dto.lastName ?? existing.last_name ?? '';
    const rawFull =
      dto.full_name ??
      dto.fullName ??
      (`${nextLast} ${nextFirst}`.trim() || existing.full_name || 'Khách hàng');
    const derived = this.deriveNameParts(rawFull, nextFirst, nextLast);
    const nextGender = dto.gender !== undefined ? String(dto.gender).trim() || 'Anh/Chị' : existing.gender || 'Anh/Chị';
    const nextDob =
      dto.dob !== undefined
        ? dto.dob
          ? String(dto.dob).slice(0, 10)
          : null
        : existing.dob
          ? new Date(existing.dob).toISOString().slice(0, 10)
          : null;
    const nextPhone = dto.phone !== undefined ? dto.phone : existing.phone;
    const nextCompany = dto.company_name ?? dto.companyName ?? existing.company_name;
    const nextUnsub =
      dto.is_unsubscribed !== undefined
        ? Boolean(dto.is_unsubscribed)
        : dto.isUnsubscribed !== undefined
          ? Boolean(dto.isUnsubscribed)
          : Boolean(existing.is_unsubscribed);

    const res = await this.db.query(
      `UPDATE crm_customers
       SET full_name = $1,
           first_name = $2,
           last_name = $3,
           gender = $4,
           dob = $5::date,
           phone = $6,
           company_name = $7,
           is_unsubscribed = $8,
           updated_at = NOW()
       WHERE id = $9
       RETURNING *;`,
      [derived.fullName, derived.firstName, derived.lastName, nextGender, nextDob, nextPhone, nextCompany, nextUnsub, id],
    );
    const row = res.rows[0];
    return {
      ...row,
      dob: row.dob ? new Date(row.dob).toISOString().slice(0, 10) : null,
    };
  }

  async getAllDeals() {
    const res = await this.db.query(
      `SELECT d.*, c.full_name as customer_name, c.email as customer_email, c.phone as customer_phone, c.lead_score
       FROM crm_deals d
       LEFT JOIN crm_customers c ON d.customer_id = c.id
       ORDER BY d.created_at DESC`
    );
    return res.rows;
  }

  async createDeal(dto: CrmDealDto) {
    let customerId = dto.customerId || dto.customer_id;
    const rawEmail = dto.email || dto.sender_email;

    if (!customerId && rawEmail) {
      const cust = await this.upsertCustomer({ email: rawEmail });
      customerId = cust.id;
    }

    if (!customerId) {
      const defaultCust = await this.upsertCustomer({
        email: 'trangltk.24it@vku.udn.vn',
        fullName: 'Khách hàng tiềm năng',
      });
      customerId = defaultCust.id;
    }

    const dealName = dto.dealName || dto.deal_name || 'Cơ hội tư vấn giải pháp CRM';
    const expectedBudget = Number(dto.expectedBudget ?? dto.expected_budget ?? 20000000);
    const stage = dto.stage || 'NEW_INQUIRY';
    const campaignTag = dto.campaignTag || dto.campaign_tag || 'ORGANIC';
    const assignedSalesRep = dto.assignedSalesRep || dto.assigned_sales_rep || 'Nguyễn Văn An';

    const res = await this.db.query(
      `INSERT INTO crm_deals (customer_id, deal_name, expected_budget, stage, campaign_tag, assigned_sales_rep, followup_count, last_contacted_at, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, 0, NOW(), NOW(), NOW())
       RETURNING *`,
      [customerId, dealName, expectedBudget, stage, campaignTag, assignedSalesRep]
    );

    return res.rows[0];
  }

  async updateDealActivity(dealId: number, data: { stage?: string; note?: string }) {
    const res = await this.db.query(
      `UPDATE crm_deals
       SET followup_count = followup_count + 1,
           last_contacted_at = NOW(),
           stage = COALESCE($2, stage),
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [dealId, data.stage || null]
    );
    return res.rows[0];
  }

  async getCustomerByEmail(email: string) {
    if (!email) return { id: null, email: '', full_name: null, lead_score: 50 };
    const cleanEmail = email.trim().toLowerCase();
    const res = await this.db.query(
      `SELECT id, email, full_name, lead_score FROM crm_customers WHERE LOWER(email) = $1 LIMIT 1;`,
      [cleanEmail],
    );
    if (res.rows.length === 0) {
      return { id: null, email: cleanEmail, full_name: null, lead_score: 50 };
    }
    return res.rows[0];
  }

  async getStaleDeals(limit = 10) {
    const res = await this.db.query(
      `SELECT d.id as deal_id, d.deal_name, d.expected_budget, d.stage, d.followup_count, d.last_contacted_at,
              c.id as customer_id, c.full_name, c.email, c.phone, c.company_name, c.is_unsubscribed 
       FROM crm_deals d 
       JOIN crm_customers c ON d.customer_id = c.id 
       WHERE d.stage IN ('QUOTED', 'NEW_INQUIRY') 
       ORDER BY d.last_contacted_at ASC 
       LIMIT $1;`,
      [limit],
    );
    return res.rows;
  }

  async getDealById(id: number) {
    const res = await this.db.query(
      `SELECT deal_name, expected_budget, campaign_tag FROM crm_deals WHERE id = $1 LIMIT 1;`,
      [id],
    );
    return res.rows[0] || null;
  }
}

