import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DatabaseService } from '../../core/database/database.service';

export interface CreateAuditLogDto {
  event_type: string;
  workflow_id?: string;
  description?: string;
  payload_snapshot?: any;
  payload?: any;
  source?: string;
}

@Injectable()
export class AuditService implements OnModuleInit {
  private readonly logger = new Logger(AuditService.name);
  private tablesEnsured = false;

  constructor(private readonly db: DatabaseService) {}

  async onModuleInit() {
    await this.ensureAuditTable();
  }

  private async ensureAuditTable(): Promise<void> {
    if (this.tablesEnsured) return;
    try {
      await this.db.query(`
        CREATE TABLE IF NOT EXISTS system_audit_logs (
          id BIGSERIAL PRIMARY KEY,
          source VARCHAR(50) DEFAULT 'm1-system',
          event_type VARCHAR(100) NOT NULL,
          workflow_id VARCHAR(50),
          description TEXT,
          payload JSONB,
          payload_snapshot JSONB,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_system_audit_logs_workflow_id ON system_audit_logs (workflow_id);
        CREATE INDEX IF NOT EXISTS idx_system_audit_logs_event_type ON system_audit_logs (event_type);
        CREATE INDEX IF NOT EXISTS idx_system_audit_logs_created_at ON system_audit_logs (created_at DESC);

        CREATE TABLE IF NOT EXISTS email_senders_reputation (
          id SERIAL PRIMARY KEY,
          sender_email VARCHAR(255) UNIQUE,
          email VARCHAR(255) UNIQUE,
          reputation_score INT DEFAULT 100,
          failed_attempts INT DEFAULT 0,
          is_blocked BOOLEAN DEFAULT FALSE,
          status VARCHAR(20) DEFAULT 'neutral',
          notes TEXT,
          last_seen_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS email_quarantine_vault (
          id SERIAL PRIMARY KEY,
          sender_email VARCHAR(255),
          subject TEXT,
          raw_payload JSONB,
          quarantine_reason TEXT,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
      `);
      this.tablesEnsured = true;
    } catch (err: any) {
      this.logger.error(`Failed to ensure system_audit_logs table: ${err.message}`, err.stack);
    }
  }

  async createLog(dto: CreateAuditLogDto): Promise<any> {
    await this.ensureAuditTable();

    const eventType = dto.event_type || 'SYSTEM_EVENT';
    const workflowId = dto.workflow_id || null;
    const description = dto.description || '';
    const source = dto.source || 'm1-system';
    
    // Normalize payload snapshot
    const snapshot = dto.payload_snapshot !== undefined 
      ? (typeof dto.payload_snapshot === 'string' ? dto.payload_snapshot : JSON.stringify(dto.payload_snapshot))
      : (dto.payload !== undefined ? (typeof dto.payload === 'string' ? dto.payload : JSON.stringify(dto.payload)) : null);

    const payload = dto.payload !== undefined 
      ? (typeof dto.payload === 'string' ? dto.payload : JSON.stringify(dto.payload))
      : snapshot;

    const res = await this.db.query(
      `INSERT INTO system_audit_logs (event_type, workflow_id, description, payload_snapshot, payload, source)
       VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6)
       RETURNING *`,
      [eventType, workflowId, description, snapshot, payload, source],
    );

    return res.rows[0];
  }

  async getLogs(workflowId?: string, eventType?: string, limit: number = 50, offset: number = 0): Promise<any[]> {
    await this.ensureAuditTable();

    let sql = 'SELECT * FROM system_audit_logs WHERE 1=1';
    const params: any[] = [];

    if (workflowId) {
      params.push(workflowId);
      sql += ` AND workflow_id = $${params.length}`;
    }

    if (eventType) {
      params.push(eventType);
      sql += ` AND event_type = $${params.length}`;
    }

    const safeLimit = Math.min(Math.max(1, limit || 50), 200);
    const safeOffset = Math.max(0, offset || 0);

    params.push(safeLimit);
    sql += ` ORDER BY created_at DESC LIMIT $${params.length}`;

    if (safeOffset > 0) {
      params.push(safeOffset);
      sql += ` OFFSET $${params.length}`;
    }

    const res = await this.db.query(sql, params);
    return res.rows;
  }

  async getCountsByEventType(): Promise<{ total: number; by_event_type: Record<string, number>; items: Array<{ event_type: string; count: number }> }> {
    await this.ensureAuditTable();

    const groupRes = await this.db.query(`
      SELECT event_type, COUNT(*)::int AS count
      FROM system_audit_logs
      GROUP BY event_type
      ORDER BY count DESC
    `);

    const byEventType: Record<string, number> = {};
    let total = 0;

    for (const row of groupRes.rows) {
      byEventType[row.event_type] = row.count;
      total += row.count;
    }

    return {
      total,
      by_event_type: byEventType,
      items: groupRes.rows,
    };
  }

  async getSenderReputation(senderEmail: string) {
    await this.ensureAuditTable();
    if (!senderEmail) {
      return { reputation_score: 85, failed_attempts: 0, is_blocked: false };
    }
    const cleanEmail = senderEmail.trim().toLowerCase();
    const res = await this.db.query(
      'SELECT reputation_score, failed_attempts, is_blocked FROM email_senders_reputation WHERE sender_email = $1 OR email = $1 LIMIT 1;',
      [cleanEmail],
    );
    if (res.rows.length === 0) {
      return { reputation_score: 85, failed_attempts: 0, is_blocked: false };
    }
    return {
      reputation_score: Number(res.rows[0].reputation_score ?? 85),
      failed_attempts: Number(res.rows[0].failed_attempts ?? 0),
      is_blocked: Boolean(res.rows[0].is_blocked),
    };
  }

  async saveQuarantine(dto: { sender_email: string; subject?: string; raw_payload?: any; quarantine_reason?: string }) {
    await this.ensureAuditTable();
    const subject = dto.subject || 'Không có tiêu đề';
    const existing = await this.db.query(
      `SELECT * FROM email_quarantine_vault
       WHERE LOWER(sender_email) = LOWER($1)
         AND subject = $2
         AND created_at > NOW() - INTERVAL '15 seconds'
       ORDER BY created_at DESC LIMIT 1;`,
      [dto.sender_email, subject],
    );
    if (existing.rows.length > 0) {
      return existing.rows[0];
    }
    const rawPayload = dto.raw_payload ? (typeof dto.raw_payload === 'string' ? dto.raw_payload : JSON.stringify(dto.raw_payload)) : '{}';
    const res = await this.db.query(
      `INSERT INTO email_quarantine_vault (sender_email, subject, raw_payload, quarantine_reason)
       VALUES ($1, $2, $3::jsonb, $4)
       RETURNING *;`,
      [dto.sender_email, subject, rawPayload, dto.quarantine_reason || 'Quarantined'],
    );
    return res.rows[0];
  }

  async blockSenderReputation(senderEmail: string, notes = 'Blocked by Security Gate') {
    await this.ensureAuditTable();
    const email = (senderEmail || '').trim().toLowerCase();
    if (!email) return { success: false };
    await this.db.query(
      `INSERT INTO email_senders_reputation (sender_email, email, reputation_score, failed_attempts, is_blocked, status, notes)
       VALUES ($1, $1, 0, 1, TRUE, 'blocked', $2)
       ON CONFLICT (sender_email) DO UPDATE
         SET reputation_score = 0,
             failed_attempts = email_senders_reputation.failed_attempts + 1,
             is_blocked = TRUE,
             status = 'blocked',
             notes = $2,
             updated_at = CURRENT_TIMESTAMP;`,
      [email, notes],
    );
    return { success: true, email, reputation_score: 0, is_blocked: true };
  }

  async updateSenderStrike(dto: { sender_email: string }) {
    await this.ensureAuditTable();
    const email = (dto.sender_email || '').trim().toLowerCase();
    await this.db.query(
      `INSERT INTO email_senders_reputation (sender_email, email, reputation_score, failed_attempts, is_blocked, status, notes)
       VALUES ($1, $1, 85, 1, false, 'suspicious', 'Quarantined strike')
       ON CONFLICT (sender_email) DO NOTHING;`,
      [email],
    );
    const res = await this.db.query(
      `UPDATE email_senders_reputation 
       SET failed_attempts = failed_attempts + 1, 
           reputation_score = GREATEST(reputation_score - 15, 0) 
       WHERE sender_email = $1 OR email = $1
       RETURNING *;`,
      [email],
    );
    return res.rows[0] || { success: true };
  }
}

