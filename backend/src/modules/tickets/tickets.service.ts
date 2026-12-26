import { Injectable, Logger } from '@nestjs/common';
import { DatabaseService } from '../../core/database/database.service';
import { MailService } from '../../core/mail/mail.service';

@Injectable()
export class TicketsService {
  private readonly logger = new Logger(TicketsService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly mailService: MailService,
  ) {}

  async getDepartments() {
    const res = await this.db.query(
      `SELECT id, 
              COALESCE(code, UPPER(SUBSTRING(name FROM 1 FOR 4))) as code, 
              name, 
              description, 
              COALESCE(manager_email, head_email, 'tranngo170770@gmail.com') as manager_email, 
              COALESCE(head_email, manager_email, 'tranngo170770@gmail.com') as head_email,
              COALESCE(is_active, true) as is_active 
       FROM departments 
       ORDER BY id ASC;`
    );
    if (!res.rows || res.rows.length === 0) {
      return [
        { id: 1, code: 'TECH', name: 'Technical', description: 'Khắc phục sự cố API, hạ tầng kỹ thuật', manager_email: 'tranngo170770@gmail.com', head_email: 'tranngo170770@gmail.com', is_active: true },
        { id: 2, code: 'SALES', name: 'Sales', description: 'Tư vấn kinh doanh & báo giá giải pháp', manager_email: 'tranngo170770@gmail.com', head_email: 'tranngo170770@gmail.com', is_active: true },
        { id: 3, code: 'FINANCE', name: 'Finance', description: 'Đối soát hóa đơn & thanh toán', manager_email: 'tranngo170770@gmail.com', head_email: 'tranngo170770@gmail.com', is_active: true },
        { id: 4, code: 'GENERAL', name: 'General', description: 'Hỗ trợ giải đáp chung & thông tin', manager_email: 'tranngo170770@gmail.com', head_email: 'tranngo170770@gmail.com', is_active: true },
      ];
    }
    return res.rows;
  }

  async getRecentLogs(category?: string, priority?: string) {
    let query = 'SELECT * FROM email_triage_logs WHERE 1=1';
    const params: any[] = [];
    if (category && category !== 'All') {
      params.push(category);
      query += ` AND (category = $${params.length} OR classified_department = $${params.length})`;
    }
    if (priority && priority !== 'All') {
      params.push(`%${priority}%`);
      query += ` AND priority ILIKE $${params.length}`;
    }
    query += ' ORDER BY created_at DESC LIMIT 100;';
    const res = await this.db.query(query, params);
    
    // Chuẩn hóa và làm sạch logic dữ liệu P1-P4 & SLA chuẩn ITIL
    return res.rows.map((row) => {
      let normPriority = row.priority || 'P4 - Low';
      if (normPriority.includes('P1')) normPriority = 'P1 - Critical';
      else if (normPriority.includes('P2')) normPriority = 'P2 - High';
      else if (normPriority.includes('P3')) normPriority = 'P3 - Medium';
      else if (normPriority.includes('P4')) normPriority = 'P4 - Low';

      // Nhận diện ưu tiên theo từ khóa: Hóa đơn/Finance, Kỹ thuật khẩn cấp P1
      let normCategory = row.category || 'General';
      const text = `${row.subject || ''} ${row.body_snippet || ''}`.toLowerCase();
      
      if (/(hóa đơn|hoa don|invoice|vat|thuế|thue|quyết toán|quyet toan|đối soát|doi soat|chứng từ|chung tu)/i.test(text)) {
        normCategory = 'Finance';
        normPriority = 'P3 - Medium';
      } else if (/(sập|sap|504|500|outage|down|sự cố|su co|khẩn cấp|khan cap|quá tải|qua tai|không thể truy cập|khong the truy cap)/i.test(text)) {
        normCategory = 'Technical';
        normPriority = 'P1 - Critical';
      }

      // Tính hạn SLA chuẩn xác theo chuẩn ITIL
      let slaHours = 48;
      if (normPriority.includes('P1')) slaHours = 1;
      else if (normPriority.includes('P2')) slaHours = 4;
      else if (normPriority.includes('P3')) slaHours = 24;
      else if (normPriority.includes('P4')) slaHours = 48;

      let slaDeadline = row.sla_deadline;
      if (row.created_at) {
        const created = new Date(row.created_at);
        // Nếu deadline null hoặc bị gán nhầm 24h từ bug cũ cho P1
        if (!slaDeadline || (normPriority.includes('P1') && new Date(slaDeadline).getTime() - created.getTime() > 2 * 3600000)) {
          slaDeadline = new Date(created.getTime() + slaHours * 3600000).toISOString();
        }
      }

      return {
        ...row,
        category: normCategory,
        priority: normPriority,
        sla_deadline: slaDeadline,
      };
    });
  }

  async getStats() {
    const [totalRes, p1Res, techRes, pendingRes, ticketsRes] = await Promise.all([
      this.db.query('SELECT COUNT(*) FROM email_triage_logs;'),
      this.db.query("SELECT COUNT(*) FROM email_triage_logs WHERE priority ILIKE '%P1%';"),
      this.db.query("SELECT COUNT(*) FROM email_triage_logs WHERE category = 'Technical' OR classified_department = 'TECH';"),
      this.db.query("SELECT COUNT(*) FROM email_triage_logs WHERE status = 'PENDING';"),
      this.db.query("SELECT COUNT(*) FROM tickets WHERE status IN ('OPEN', 'PENDING');"),
    ]);

    return {
      total: parseInt(totalRes.rows[0]?.count || '0', 10),
      p1Count: parseInt(p1Res.rows[0]?.count || '0', 10),
      techCount: parseInt(techRes.rows[0]?.count || '0', 10),
      pendingCount: parseInt(pendingRes.rows[0]?.count || '0', 10),
      openTicketsCount: parseInt(ticketsRes.rows[0]?.count || '0', 10),
    };
  }

  async updateTriageStatus(id: number, status: string) {
    const res = await this.db.query(
      'UPDATE email_triage_logs SET status = $1 WHERE id = $2 RETURNING *;',
      [status, id]
    );
    return res.rows[0];
  }

  async createTicket(data: any) {
    const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const code = data.ticket_code || `TK-${today}-${Math.floor(1000 + Math.random() * 9000)}`;
    const category = data.category || 'Technical';
    const priority = data.priority || 'P1 - Critical';
    const assignedTo = data.assigned_to || 'Nguyễn Văn An';
    const agentEmail = data.agent_email || 'tranngo170770@gmail.com';
    const senderEmail = data.customer_email || data.sender_email || 'guest@enterprise.com';
    const title = data.title || data.subject || 'Yêu cầu hỗ trợ kỹ thuật';
    const description = data.description || '';
    const summary = data.summary || description.substring(0, 200);
    const assignedAgentId = data.assigned_agent_id ? parseInt(String(data.assigned_agent_id), 10) : null;
    const ticketStatus = data.status || 'PENDING';

    const pri = String(priority).toUpperCase();
    let normPriority = 'P2 - High';
    let slaInterval = '4 hours';
    if (pri.includes('P1')) {
      normPriority = 'P1 - Critical';
      slaInterval = '1 hour';
    } else if (pri.includes('P2')) {
      normPriority = 'P2 - High';
      slaInterval = '4 hours';
    } else if (pri.includes('P3')) {
      normPriority = 'P3 - Medium';
      slaInterval = '24 hours';
    } else if (pri.includes('P4')) {
      normPriority = 'P4 - Low';
      slaInterval = '48 hours';
    }

    const res = await this.db.query(
      `INSERT INTO tickets 
       (ticket_code, customer_email, sender_email, subject, title, description, summary, category, priority, assigned_agent_id, assigned_to, agent_email, sla_due_at, first_response_sla, status)
       VALUES ($1, $2, $2, $3, $3, $4, $5, $6, $7, $8, $9, $10, NOW() + INTERVAL '${slaInterval}', NOW() + INTERVAL '${slaInterval}', $11)
       ON CONFLICT (ticket_code) DO UPDATE SET
         subject = EXCLUDED.subject,
         title = EXCLUDED.title,
         description = EXCLUDED.description,
         summary = EXCLUDED.summary,
         category = EXCLUDED.category,
         priority = EXCLUDED.priority,
         assigned_to = EXCLUDED.assigned_to,
         agent_email = EXCLUDED.agent_email,
         assigned_agent_id = EXCLUDED.assigned_agent_id,
         status = EXCLUDED.status
       RETURNING *, (xmax = 0) AS is_new_ticket;`,
      [code, senderEmail, title, description, summary, category, normPriority, assignedAgentId, assignedTo, agentEmail, ticketStatus]
    );

    const savedTicket = res.rows[0];
    if (savedTicket?.is_new_ticket) {
      await this.adjustAgentWorkload(1, assignedAgentId, assignedTo, agentEmail);
    }

    // Tự động thêm comment phân tích ban đầu nếu có reproduce steps
    if (data.reproduce_steps || data.affected_module) {
      const commentText = `🤖 [AI Ticket Extractor Agent 3 - Khởi tạo tự động]\n- Module ảnh hưởng: ${data.affected_module || 'Hạ tầng / Ứng dụng'}\n- Các bước tái hiện:\n${Array.isArray(data.reproduce_steps) ? data.reproduce_steps.map((s: string, idx: number) => `  ${idx + 1}. ${s}`).join('\n') : data.reproduce_steps}\n- Tóm tắt: ${summary}`;
      await this.addTicketComment({
        ticket_code: code,
        ticket_id: res.rows[0]?.id,
        author_type: 'AI_AGENT',
        content: commentText,
      }).catch((e) => this.logger.warn(`Could not insert initial AI comment: ${e.message}`));
    }

    // Email đã được n8n Luồng 2 (Node 8 & 9) và Luồng 3 gửi độc quyền qua SMTP
    return { status: 'created', ticket: savedTicket };
  }

  async addTicketComment(data: { ticket_code?: string; ticket_id?: number; author_type: string; content: string }) {
    let ticketId = data.ticket_id;
    if (!ticketId && data.ticket_code) {
      const tRes = await this.db.query('SELECT id FROM tickets WHERE ticket_code = $1;', [data.ticket_code]);
      ticketId = tRes.rows[0]?.id;
    }

    const res = await this.db.query(
      `INSERT INTO ticket_comments (ticket_id, ticket_code, author_type, content)
       VALUES ($1, $2, $3, $4)
       RETURNING *;`,
      [ticketId || null, data.ticket_code || '', data.author_type || 'SYSTEM', data.content]
    );

    return res.rows[0];
  }

  async getTicketComments(ticketCode: string) {
    const res = await this.db.query(
      'SELECT * FROM ticket_comments WHERE ticket_code = $1 ORDER BY created_at ASC;',
      [ticketCode]
    );
    return res.rows;
  }

  async getAllTickets(status?: string, priority?: string) {
    let query = 'SELECT * FROM tickets WHERE 1=1';
    const params: any[] = [];
    if (status && status !== 'All') {
      params.push(status);
      query += ` AND status = $${params.length}`;
    }
    if (priority && priority !== 'All') {
      params.push(`%${priority}%`);
      query += ` AND priority ILIKE $${params.length}`;
    }
    query += ' ORDER BY id DESC;';
    const res = await this.db.query(query, params);
    return res.rows;
  }

  async getTicketByCode(ticketCode: string) {
    const res = await this.db.query('SELECT * FROM tickets WHERE ticket_code = $1;', [ticketCode]);
    return res.rows[0] || null;
  }

  async updateTicketStatus(ticketCode: string, status: string) {
    const res = await this.db.query(
      'UPDATE tickets SET status = $1 WHERE ticket_code = $2 RETURNING *;',
      [status, ticketCode]
    );
    return res.rows[0];
  }

  private async adjustAgentWorkload(
    delta: number,
    agentId?: number | null,
    agentName?: string | null,
    agentEmail?: string | null,
  ) {
    try {
      if (agentId) {
        const r = await this.db.query(
          'UPDATE support_agents SET active_tickets_count = GREATEST(active_tickets_count + $1, 0) WHERE id = $2 RETURNING id;',
          [delta, agentId],
        );
        if (r.rowCount && r.rowCount > 0) return r.rows[0];
      }
      if (agentName) {
        const r = await this.db.query(
          'UPDATE support_agents SET active_tickets_count = GREATEST(active_tickets_count + $1, 0) WHERE full_name = $2 OR name = $2 RETURNING id;',
          [delta, agentName],
        );
        if (r.rowCount && r.rowCount > 0) return r.rows[0];
      }
      if (agentEmail) {
        await this.db.query(
          `UPDATE support_agents
           SET active_tickets_count = GREATEST(active_tickets_count + $1, 0)
           WHERE id = (SELECT id FROM support_agents WHERE email = $2 ORDER BY active_tickets_count ASC LIMIT 1);`,
          [delta, agentEmail],
        );
      }
    } catch (err: any) {
      this.logger.warn(`Could not adjust agent workload: ${err.message}`);
    }
  }

  async resolveTicket(code: string) {
    const res = await this.db.query(
      "UPDATE tickets SET status = 'RESOLVED', resolved_at = NOW() WHERE ticket_code = $1 AND status <> 'RESOLVED' RETURNING *;",
      [code]
    );
    if (res.rows.length > 0) {
      const t = res.rows[0];
      await this.adjustAgentWorkload(-1, t.assigned_agent_id, t.assigned_to, t.agent_email);
      return t;
    }
    return this.getTicketByCode(code);
  }

  async getAvailableAgents(category?: string) {
    let query = "SELECT id, full_name, name, email, active_tickets_count, category, status, is_active FROM support_agents WHERE (status = 'AVAILABLE' OR is_active = true)";
    const params: any[] = [];
    if (category) {
      params.push(category);
      query += ` AND category = $1`;
    }
    query += ' ORDER BY active_tickets_count ASC;';
    const res = await this.db.query(query, params);
    return res.rows;
  }

  async getSlaStats() {
    const res = await this.db.query(`
      SELECT 
        COUNT(*) AS total,
        COUNT(CASE WHEN status IN ('OPEN', 'PENDING') AND COALESCE(sla_due_at, first_response_sla) < NOW() THEN 1 END) AS breached,
        COUNT(CASE WHEN status IN ('OPEN', 'PENDING') AND COALESCE(sla_due_at, first_response_sla) >= NOW() THEN 1 END) AS on_track,
        COUNT(CASE WHEN status = 'RESOLVED' THEN 1 END) AS resolved
      FROM tickets;
    `);
    return res.rows[0];
  }

  async getQuarantineLogs() {
    const res = await this.db.query(`
      SELECT id, sender_email, subject, quarantine_reason as reason, raw_payload as payload, created_at, 'email_quarantine_vault' as source
      FROM email_quarantine_vault
      WHERE subject NOT ILIKE '%hóa đơn%' AND subject NOT ILIKE '%hoa don%' AND subject NOT ILIKE '%vat%' AND subject NOT ILIKE '%quyết toán%'
      UNION ALL
      SELECT id, COALESCE(payload->>'sender_email', payload->>'senderEmail', payload->>'from', 'unknown') as sender_email, 
             COALESCE(payload->>'subject', event_type) as subject,
             event_type as reason, payload, created_at, source
      FROM system_audit_logs 
      WHERE (event_type LIKE '%QUARANTINE%' OR event_type LIKE '%BLACKLIST%' OR event_type LIKE '%SPAM%')
        AND event_type NOT IN ('EMAIL_QUARANTINED_SECURITY_GATE', 'SECURITY_QUARANTINE_BLOCKED')
        AND (payload->>'subject' NOT ILIKE '%hóa đơn%' OR payload->>'subject' IS NULL)
      ORDER BY created_at DESC 
      LIMIT 100;
    `);
    return res.rows;
  }

  async deleteInvoiceQuarantineLogs() {
    const res = await this.db.query(`
      DELETE FROM email_quarantine_vault 
      WHERE subject ILIKE '%hóa đơn%' OR subject ILIKE '%hoa don%' OR subject ILIKE '%vat%' OR subject ILIKE '%quyết toán%' OR subject ILIKE '%HD-%'
      RETURNING *;
    `);
    return { success: true, deletedCount: res.rowCount, deleted: res.rows };
  }

  async saveQuarantineLog(data: any) {
    const sender = data.sender_email || data.email || 'unknown@phishing.com';
    const subject = data.subject || 'Spam / Phishing Suspicious Email';
    const reason = data.quarantine_reason || data.reason || 'DMARC/SPF Fail & Phishing keywords detected';
    const rawPayload = data.payload || data.raw_payload || { note: 'Captured by AI Antispam Agent' };
    const payloadStr = typeof rawPayload === 'string' ? rawPayload : JSON.stringify(rawPayload);

    const res = await this.db.query(
      `INSERT INTO email_quarantine_vault (sender_email, subject, raw_payload, quarantine_reason)
       VALUES ($1, $2, $3::jsonb, $4)
       RETURNING *;`,
      [sender, subject, payloadStr, reason]
    );
    return res.rows[0];
  }

  async saveTriageLog(data: any) {
    const inbound = data.inbound_email || data.sender_email || 'client@enterprise.com';
    const sender = data.sender_email || inbound;
    const name = data.sender_name || 'Khách hàng';
    const subject = data.subject || 'Không có tiêu đề';
    const bodySnippet = String(data.body || data.clean_body || data.body_snippet || '').substring(0, 250);
    let department = data.department || data.classified_department || 'TECH';
    let category = data.category || 'Technical';
    
    // Kiểm tra ưu tiên từ khóa để DB stats khớp 100% với hiển thị: Hóa đơn -> FINANCE, Sự cố 504/outage -> TECH P1
    const fullText = `${subject} ${bodySnippet}`.toLowerCase();
    if (/(hóa đơn|hoa don|invoice|vat|thuế|thue|quyết toán|quyet toan|đối soát|doi soat|chứng từ|chung tu)/i.test(fullText)) {
      department = 'FINANCE';
      category = 'Finance';
      data.priority = 'P3 - Medium';
    } else if (/(sập|sap|504|500|outage|down|sự cố|su co|khẩn cấp|khan cap|quá tải|qua tai|không thể truy cập|khong the truy cap)/i.test(fullText)) {
      department = 'TECH';
      category = 'Technical';
      data.priority = 'P1 - Critical';
    }
    
    // Chuẩn hóa Priority P1 - P4 và SLA Deadline chuẩn ITIL
    let rawPriority = String(data.priority || 'P2').toUpperCase();
    let normPriority = 'P2 - High';
    let slaInterval = '4 hours';
    if (rawPriority.includes('P1')) {
      normPriority = 'P1 - Critical';
      slaInterval = '1 hour';
    } else if (rawPriority.includes('P2')) {
      normPriority = 'P2 - High';
      slaInterval = '4 hours';
    } else if (rawPriority.includes('P3')) {
      normPriority = 'P3 - Medium';
      slaInterval = '24 hours';
    } else if (rawPriority.includes('P4')) {
      normPriority = 'P4 - Low';
      slaInterval = '48 hours';
    }

    const sentiment = data.sentiment || (rawPriority.includes('P1') ? 'Khan cap' : 'Trung tinh');
    const confidence = Number(data.confidence_score || data.confidence || 0.95);
    const urgency = data.urgency_reason || 'AI Triage Auto';
    const slaDeadline = data.sla_deadline || null;

    const query = slaDeadline
      ? `INSERT INTO email_triage_logs (
          inbound_email, sender_email, sender_name, subject, body_snippet, 
          classified_department, category, priority, sentiment, 
          confidence_score, urgency_reason, sla_deadline, status
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'PROCESSED')
        RETURNING *;`
      : `INSERT INTO email_triage_logs (
          inbound_email, sender_email, sender_name, subject, body_snippet, 
          classified_department, category, priority, sentiment, 
          confidence_score, urgency_reason, sla_deadline, status
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NOW() + INTERVAL '${slaInterval}', 'PROCESSED')
        RETURNING *;`;

    const params = slaDeadline
      ? [inbound, sender, name, subject, bodySnippet, department, category, normPriority, sentiment, confidence, urgency, slaDeadline]
      : [inbound, sender, name, subject, bodySnippet, department, category, normPriority, sentiment, confidence, urgency];

    const res = await this.db.query(query, params);
    return res.rows[0];
  }

  async updateAgentWorkload(agentEmail?: string, agentId?: number, agentName?: string) {
    await this.adjustAgentWorkload(1, agentId, agentName, agentEmail);
    return { success: true };
  }

  async linkDraftToTicket(ticketCode: string, draftId: number) {
    const res = await this.db.query(
      `UPDATE tickets SET draft_id = $1 WHERE ticket_code = $2 RETURNING id, ticket_code, draft_id;`,
      [draftId, ticketCode],
    );
    return res.rows[0] || { ticket_code: ticketCode, draft_id: draftId };
  }
}

