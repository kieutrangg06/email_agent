import { Injectable, Logger } from '@nestjs/common';
import { DatabaseService } from '../../core/database/database.service';
import { MailService } from '../../core/mail/mail.service';
import { AnalyticsService } from '../analytics/analytics.service';
import { AuditService } from '../audit/audit.service';
import { CrmService } from '../crm/crm.service';
import { DraftsService } from '../drafts/drafts.service';
import { FinanceService } from '../finance/finance.service';
import { KnowledgeService } from '../knowledge/knowledge.service';
import { TicketsService } from '../tickets/tickets.service';

export interface LocalAnalyzeDto {
  sender_email?: string;
  subject: string;
  body: string;
  model?: string;
}

export interface LocalChatDto {
  message: string;
  model?: string;
}

export interface SelfHostedInboundDto {
  sender_name?: string;
  sender_email?: string;
  subject: string;
  body: string;
  attachment_name?: string;
  attachment_content?: string;
  model?: string;
}

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);
  private readonly defaultModel = process.env.OLLAMA_MODEL || 'qwen2.5:1.5b';

  constructor(
    private readonly db: DatabaseService,
    private readonly analyticsService: AnalyticsService,
    private readonly knowledgeService: KnowledgeService,
    private readonly mailService: MailService,
    private readonly auditService: AuditService,
    private readonly ticketsService: TicketsService,
    private readonly draftsService: DraftsService,
    private readonly crmService: CrmService,
    private readonly financeService: FinanceService,
  ) {}

  private getCandidateEndpoints(): string[] {
    if (process.env.OLLAMA_BASE_URL) {
      return [process.env.OLLAMA_BASE_URL.replace(/\/+$/, '')];
    }
    return ['http://127.0.0.1:11434', 'http://host.docker.internal:11434'];
  }

  private async probeOllama(): Promise<{
    available: boolean;
    mode: 'ollama' | 'gradio';
    endpoint: string | null;
    models: string[];
  }> {
    const hasCustomUrl = Boolean(process.env.OLLAMA_BASE_URL);
    const probeTimeoutMs = hasCustomUrl ? 6000 : 1500;

    for (const endpoint of this.getCandidateEndpoints()) {
      // 1. Thử chuẩn Ollama (/api/tags)
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), probeTimeoutMs);
      try {
        const res = await fetch(`${endpoint}/api/tags`, {
          signal: controller.signal,
        });
        if (res.ok) {
          const data: any = await res.json();
          const models = Array.isArray(data?.models)
            ? data.models.map((m: any) => m.name).filter(Boolean)
            : [];
          return { available: true, mode: 'ollama', endpoint, models };
        }
      } catch {
        // Ignore and try Gradio Space probe if custom URL
      } finally {
        clearTimeout(timeout);
      }

      // 2. Nếu là Hugging Face Gradio Space, thử /gradio_api/info
      if (hasCustomUrl || endpoint.includes('hf.space')) {
        const gController = new AbortController();
        const gTimeout = setTimeout(() => gController.abort(), probeTimeoutMs);
        try {
          const gRes = await fetch(`${endpoint}/gradio_api/info`, {
            signal: gController.signal,
          });
          if (gRes.ok) {
            return {
              available: true,
              mode: 'gradio',
              endpoint,
              models: [process.env.HF_MODEL_ID || 'Qwen/Qwen2.5-1.5B-Instruct'],
            };
          }
        } catch {
          // Gradio Space unreachable or sleeping
        } finally {
          clearTimeout(gTimeout);
        }
      }
    }
    return { available: false, mode: 'ollama', endpoint: null, models: [] };
  }

  async getStatus() {
    const probe = await this.probeOllama();
    const isCloud = Boolean(process.env.DATABASE_URL?.includes('supabase'));
    const activeModel = probe.models[0] || this.defaultModel;

    return {
      active_provider: probe.available ? 'ollama-local' : 'gemini-cloud',
      local_ollama_available: probe.available,
      local_endpoint: probe.endpoint,
      default_local_model: activeModel,
      available_local_models: probe.models,
      cloud_fallback: 'Google Gemini API (n8n Cloud)',
      environment: isCloud ? 'cloud' : 'local',
      timestamp: new Date().toISOString(),
    };
  }

  private async callGradioChat(
    endpoint: string,
    messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
    jsonMode = false,
  ): Promise<{ content: string; duration_ms: number }> {
    const started = Date.now();
    const systemMsg = messages.find((m) => m.role === 'system')?.content || '';
    const userMsg = messages.find((m) => m.role === 'user')?.content || '';

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 120000);

    try {
      const hfToken = process.env.HF_TOKEN?.trim();
      const authHeaders: Record<string, string> = hfToken
        ? { Authorization: `Bearer ${hfToken}` }
        : {};

      const initRes = await fetch(`${endpoint}/gradio_api/call/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        signal: controller.signal,
        body: JSON.stringify({
          data: [systemMsg, userMsg, 0.2, jsonMode],
        }),
      });

      if (!initRes.ok) {
        const errText = await initRes.text().catch(() => '');
        throw new Error(`Gradio Queue HTTP ${initRes.status}: ${errText}`);
      }

      const initData: any = await initRes.json();
      const eventId = initData?.event_id;
      if (!eventId) {
        throw new Error('Gradio không trả về event_id');
      }

      const streamRes = await fetch(`${endpoint}/gradio_api/call/chat/${eventId}`, {
        headers: authHeaders,
        signal: controller.signal,
      });
      if (!streamRes.ok) {
        throw new Error(`Gradio Stream HTTP ${streamRes.status}`);
      }

      const sseText = await streamRes.text();
      let currentEvent = '';
      for (const rawLine of sseText.split('\n')) {
        const line = rawLine.trim();
        if (line.startsWith('event:')) {
          currentEvent = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          const payload = line.slice(5).trim();
          if (currentEvent === 'complete') {
            const parsed = JSON.parse(payload);
            const content = Array.isArray(parsed) ? String(parsed[0] ?? '') : String(parsed ?? '');
            return { content, duration_ms: Date.now() - started };
          }
          if (currentEvent === 'error') {
            throw new Error(`Gradio ZeroGPU error: ${payload}`);
          }
        }
      }

      throw new Error('Không nhận được sự kiện complete từ Gradio Space');
    } finally {
      clearTimeout(timeout);
    }
  }

  private async callLlmChat(
    mode: 'ollama' | 'gradio',
    endpoint: string,
    model: string,
    messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
    jsonMode = false,
  ): Promise<{ content: string; duration_ms: number }> {
    if (mode === 'gradio') {
      return this.callGradioChat(endpoint, messages, jsonMode);
    }
    return this.callOllamaChat(endpoint, model, messages, jsonMode);
  }

  private async callOllamaChat(
    endpoint: string,
    model: string,
    messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
    jsonMode = false,
  ): Promise<{ content: string; duration_ms: number }> {
    const started = Date.now();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 120000);

    try {
      const res = await fetch(`${endpoint}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          model,
          messages,
          stream: false,
          keep_alive: '24h',
          ...(jsonMode ? { format: 'json' } : {}),
          options: {
            temperature: 0.2,
            num_ctx: 1536,
            num_predict: 320,
          },
        }),
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(`Ollama HTTP ${res.status}: ${errText}`);
      }

      const data: any = await res.json();
      return {
        content: data?.message?.content || '',
        duration_ms: Date.now() - started,
      };
    } finally {
      clearTimeout(timeout);
    }
  }

  private escapeControlCharsInJsonStrings(input: string): string {
    let out = '';
    let inString = false;
    let escaped = false;
    for (let i = 0; i < input.length; i++) {
      const ch = input[i];
      if (escaped) {
        out += ch;
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        out += ch;
        if (inString) escaped = true;
        continue;
      }
      if (ch === '"') {
        inString = !inString;
        out += ch;
        continue;
      }
      if (inString) {
        if (ch === '\n') {
          out += '\\n';
          continue;
        }
        if (ch === '\r') {
          out += '\\r';
          continue;
        }
        if (ch === '\t') {
          out += '\\t';
          continue;
        }
      }
      out += ch;
    }
    return out;
  }

  private parseAiJson(raw: string): Record<string, any> {
    const clean = String(raw || '').replace(/```json/gi, '').replace(/```/g, '').trim();
    const start = clean.indexOf('{');
    const end = clean.lastIndexOf('}');
    const base =
      start !== -1
        ? end > start
          ? clean.slice(start, end + 1)
          : clean.slice(start)
        : clean;

    const repaired = this.escapeControlCharsInJsonStrings(base);
    const candidates = [base, repaired, `${repaired}}`, `${repaired}"}`];

    for (const candidate of candidates) {
      try {
        const parsed = JSON.parse(candidate);
        if (parsed && typeof parsed === 'object') {
          return parsed;
        }
      } catch {
        // try next repair candidate
      }
    }

    const extractStr = (key: string): string => {
      const m = repaired.match(new RegExp(`"${key}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)`, 's'));
      return m ? m[1].replace(/\\n/g, '\n').replace(/\\"/g, '"').trim() : '';
    };
    const suggested = extractStr('suggested_reply');
    if (suggested) {
      return {
        is_spam: /"is_spam"\s*:\s*true/i.test(repaired),
        category: extractStr('category') || 'General',
        priority: extractStr('priority') || 'P3 - Medium',
        sentiment: extractStr('sentiment') || 'neutral',
        urgency_reason: extractStr('urgency_reason'),
        suggested_reply: suggested,
      };
    }

    throw new Error('Model response is not valid JSON');
  }

  private normalizeSentimentVi(raw: any, priority = ''): string {
    const s = String(raw || '').trim().toLowerCase();
    if (
      priority.includes('P1') ||
      /(khẩn cấp|khan cap|urgent|critical|emergency)/i.test(s)
    ) {
      return 'Khẩn cấp';
    }
    if (/(tích cực|tich cuc|positive|happy|excited)/i.test(s)) return 'Tích cực';
    if (/(tiêu cực|tieu cuc|negative|angry|frustrated|unhappy)/i.test(s)) return 'Tiêu cực';
    return 'Trung lập';
  }

  private cleanReplyBody(rawReply: string): string {
    return String(rawReply || '')
      .replace(/^\s*(Kính gửi|Xin chào|Chào|Dear)[^\n]*,?\s*\n+/i, '')
      .replace(/\n*\s*(Trân trọng|Thân ái|Best regards|Sincerely|\[Your Name\])[\s\S]*$/i, '')
      .trim();
  }

  private async getRagContext(queryText: string): Promise<any[]> {
    try {
      return await this.knowledgeService.searchByVector(null, 3, queryText);
    } catch (err: any) {
      this.logger.warn(`Knowledge lookup skipped: ${err.message}`);
      return [];
    }
  }

  async analyzeEmailLocal(dto: LocalAnalyzeDto) {
    const probe = await this.probeOllama();
    if (!probe.available || !probe.endpoint) {
      return {
        success: false,
        provider: 'gemini-cloud',
        local_ollama_available: false,
        message:
          'AI Local (Ollama) chưa chạy trên máy chủ này. Hệ thống Cloud Render mặc định sử dụng Google Gemini API qua n8n.',
      };
    }

    const model = dto.model || (probe.models.includes(this.defaultModel) ? this.defaultModel : probe.models[0] || this.defaultModel);
    const docs = await this.getRagContext(`${dto.subject || ''} ${dto.body || ''}`);
    const ragSnippet = docs
      .map((d, i) => `[Tài liệu ${i + 1}: ${d.title}] ${String(d.content || '').slice(0, 350)}`)
      .join('\n');

    const systemPrompt = `Bạn là AI Email Triage & RAG Assistant chạy cục bộ (Ollama Local).
Hãy phân tích email khách hàng và trả về DUY NHẤT một JSON hợp lệ. BẮT BUỘC viết tất cả nội dung mô tả và câu trả lời hoàn toàn bằng TIẾNG VIỆT (tuyệt đối KHÔNG viết tiếng Anh).
Cấu trúc JSON:
{
  "is_spam": boolean,
  "category": "Technical" | "Sales" | "Finance" | "General",
  "priority": "P1 - Critical" | "P2 - High" | "P3 - Medium" | "P4 - Low",
  "sentiment": "Khan cap" | "positive" | "neutral" | "negative",
  "urgency_reason": "string ngắn gọn bằng tiếng Việt",
  "suggested_reply": "Nội dung trả lời CHI TIẾT, RÕ RÀNG từng bước bằng TIẾNG VIỆT dựa trên tài liệu RAG liên quan (không viết lời chào hay chữ ký [Your Name])."
}`;

    const userPrompt = `Người gửi: ${dto.sender_email || 'khachhang@enterprise.vn'}
Tiêu đề: ${dto.subject || 'Không có tiêu đề'}
Nội dung: ${dto.body || ''}

Tài liệu tham khảo RAG nội bộ:
${ragSnippet || '(Không có tài liệu liên quan)'}`;

    try {
      const result = await this.callLlmChat(
        probe.mode,
        probe.endpoint,
        model,
        [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        true,
      );

      let parsed: any = {};
      try {
        parsed = this.parseAiJson(result.content);
      } catch {
        parsed = { raw_response: result.content };
      }

      return {
        success: true,
        provider: 'ollama-local',
        model,
        duration_ms: result.duration_ms,
        rag_sources: docs.map((d) => ({ id: d.id, title: d.title, category: d.category })),
        analysis: parsed,
      };
    } catch (err: any) {
      return {
        success: false,
        provider: 'ollama-local',
        local_ollama_available: true,
        message: `Không thể gọi Ollama tại ${probe.endpoint}: ${err?.message || 'Timeout hoặc model đang tải'}`,
      };
    }
  }

  async chatLocal(dto: LocalChatDto) {
    const probe = await this.probeOllama();
    if (!probe.available || !probe.endpoint) {
      return {
        success: false,
        provider: 'gemini-cloud',
        local_ollama_available: false,
        message:
          'AI Local (Ollama) chưa chạy trên môi trường này. Trên Cloud Render, các luồng AI xử lý bằng Google Gemini API.',
      };
    }

    const model = dto.model || (probe.models.includes(this.defaultModel) ? this.defaultModel : probe.models[0] || this.defaultModel);
    const docs = await this.getRagContext(dto.message || '');
    const ragSnippet = docs
      .map((d, i) => `[${i + 1}] ${d.title}: ${String(d.content || '').slice(0, 400)}`)
      .join('\n');

    try {
      const result = await this.callLlmChat(probe.mode, probe.endpoint, model, [
        {
          role: 'system',
          content:
            'Bạn là Trợ lý AI Nội bộ chạy hoàn toàn Offline trên Ollama Local. Trả lời ngắn gọn, chính xác bằng tiếng Việt dựa trên ngữ cảnh tri thức được cung cấp.',
        },
        {
          role: 'user',
          content: `Tài liệu nội bộ:\n${ragSnippet || '(Chưa có tài liệu khớp)'}\n\nCâu hỏi: ${dto.message}`,
        },
      ]);

      return {
        success: true,
        provider: 'ollama-local',
        model,
        duration_ms: result.duration_ms,
        reply: result.content,
        sources: docs.map((d) => ({ id: d.id, title: d.title })),
      };
    } catch (err: any) {
      return {
        success: false,
        provider: 'ollama-local',
        local_ollama_available: true,
        message: `Lỗi gọi Ollama tại ${probe.endpoint}: ${err?.message || 'Timeout'}`,
      };
    }
  }

  async sendSecuritySocAlert(
    senderEmail: string,
    subject: string,
    reason: string,
    providerLabel = 'Security Gateway',
  ) {
    return this.mailService.sendMail(
      'tranngo170770@gmail.com',
      `🚨 [SECURITY SOC] Cảnh báo Email Bị Cách Ly: ${senderEmail}`,
      `<p>Cổng bảo mật (<b>${providerLabel}</b>) đã chặn và cô lập email từ <b>${senderEmail}</b>.</p><p><b>Tiêu đề:</b> ${subject}</p><p><b>Lý do:</b> ${reason}</p>`,
      'Enterprise Security SOC',
    );
  }

  async checkAndQuarantineSecurityThreat(
    dto: SelfHostedInboundDto,
    providerLabel = 'Security Gateway',
    aiResult?: { is_spam?: boolean; is_phishing?: boolean },
    options?: { skipEmail?: boolean; blockSender?: boolean },
  ): Promise<any | null> {
    const senderEmail = (dto.sender_email || 'trangltk.24it@vku.udn.vn').trim().toLowerCase();
    const subject = dto.subject || 'Không có tiêu đề';
    const textBody = dto.body || '';
    const attachmentName = dto.attachment_name || '';
    const attachmentContent = dto.attachment_content || '';
    const lowerAll = `${subject} ${textBody} ${attachmentName} ${attachmentContent}`.toLowerCase();

    const reputation = await this.auditService
      .getSenderReputation(senderEmail)
      .catch(() => ({ reputation_score: 85, failed_attempts: 0, is_blocked: false }));

    const hasDangerousAttachment =
      /\.(exe|bat|cmd|vbs|scr|ps1)$/i.test(attachmentName.trim()) ||
      /\.(exe|bat|cmd|vbs|scr|ps1)\b/i.test(`${subject} ${textBody}`);
    const isInvoiceBusiness =
      /(hóa đơn|hoa don|vat|invoice|quyết toán|quyet toan|đối soát|doi soat|chứng từ|chung tu)/i.test(
        lowerAll,
      );
    const hasPhishingKeywords =
      /(otp|mạo danh|mao danh|trúng thưởng|trung thuong|vietcombannk|trojan|phishing|tài khoản bị khóa|tai khoan bi khoa|xác thực.*ngay|xac thuc.*ngay|virus|malware)/i.test(
        `${senderEmail} ${lowerAll}`,
      );
    const aiSaysSpam = Boolean(aiResult?.is_spam || aiResult?.is_phishing);

    if (
      !(
        hasDangerousAttachment ||
        reputation.is_blocked ||
        reputation.reputation_score < 20 ||
        (!isInvoiceBusiness && (aiSaysSpam || hasPhishingKeywords))
      )
    ) {
      return null;
    }

    const reason = hasDangerousAttachment
      ? `Phát hiện tệp thực thi nguy hiểm: ${attachmentName || 'đính kèm .exe/.bat/.vbs'}`
      : 'Phát hiện dấu hiệu Spam / Phishing / Giả mạo ngân hàng hoặc mã độc';

    await this.auditService
      .saveQuarantine({
        sender_email: senderEmail,
        subject,
        raw_payload: { ...dto, provider: providerLabel },
        quarantine_reason: reason,
      })
      .catch(() => {});

    const protectedDemoSenders = new Set([
      'trangltk.24it@vku.udn.vn',
      'tranngo170770@gmail.com',
      'kieutrangg06123@gmail.com',
    ]);
    if (options?.blockSender && !protectedDemoSenders.has(senderEmail)) {
      await this.auditService.blockSenderReputation(senderEmail, reason).catch(() => {});
    } else if (!protectedDemoSenders.has(senderEmail)) {
      await this.auditService.updateSenderStrike({ sender_email: senderEmail }).catch(() => {});
    }

    if (!options?.skipEmail) {
      await this.sendSecuritySocAlert(senderEmail, subject, reason, providerLabel).catch(() => {});
    }

    await this.auditService
      .createLog({
        event_type: 'EMAIL_QUARANTINED_SECURITY_GATE',
        workflow_id: providerLabel.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
        description: reason,
        payload_snapshot: { senderEmail, subject, providerLabel },
      })
      .catch(() => {});

    return {
      success: true,
      action: 'QUARANTINED',
      reason,
      provider: providerLabel,
    };
  }

  // =========================================================================
  // 🚀 XỬ LÝ TOÀN BỘ LUỒNG DOANH NGHIỆP BẰNG AI SELF-HOSTED (QWEN2.5 HF / OLLAMA)
  // Tạo Triage Log, Ticket, RAG Draft (/approval), CRM Deal, Hóa Đơn & Gửi Email thật
  // =========================================================================
  async processInboundWithSelfHostedAi(dto: SelfHostedInboundDto) {
    const probe = await this.probeOllama();
    if (!probe.available || !probe.endpoint) {
      return {
        success: false,
        provider: 'gemini-cloud',
        local_ollama_available: false,
        message:
          'Self-Hosted AI (Hugging Face Space / Ollama) hiện chưa sẵn sàng. Hãy bật Ollama hoặc kiểm tra biến OLLAMA_BASE_URL.',
      };
    }

    const senderName = dto.sender_name || 'Lê Thị Kiều Trang';
    const senderEmail = (dto.sender_email || 'trangltk.24it@vku.udn.vn').trim().toLowerCase();
    const subject = dto.subject || 'Không có tiêu đề';
    const textBody = dto.body || '';
    const attachmentName = dto.attachment_name || '';
    const attachmentContent = dto.attachment_content || '';
    const combinedText = `${subject}\n${textBody}\n${attachmentContent}`.trim();
    const lowerAll = `${subject} ${textBody} ${attachmentName} ${attachmentContent}`.toLowerCase();

    const model =
      dto.model ||
      (probe.models.includes(this.defaultModel)
        ? this.defaultModel
        : probe.models[0] || this.defaultModel);

    // 1. Kiểm tra an ninh pre-check trước (tệp .exe, phishing domain, blacklist)
    const preQuarantine = await this.checkAndQuarantineSecurityThreat(dto, probe.mode === 'gradio' ? 'hf-zerogpu-qwen2.5' : 'ollama-local');
    if (preQuarantine) {
      return { ...preQuarantine, model, duration_ms: 0 };
    }

    const isInvoiceBusiness =
      /(hóa đơn|hoa don|vat|invoice|quyết toán|quyet toan|đối soát|doi soat|chứng từ|chung tu)/i.test(
        lowerAll,
      );

    // 2. Truy xuất tài liệu RAG nội bộ từ pgvector / knowledge_base
    const docs = await this.getRagContext(`${subject} ${textBody}`);
    const ragSnippet = docs
      .map((d, i) => `[Tài liệu ${i + 1}: ${d.title}] ${String(d.content || '').slice(0, 500)}`)
      .join('\n');

    // 3. Gọi Qwen2.5 Self-Hosted phân tích ngữ nghĩa, bóc tách thực thể và soạn dự thảo RAG
    const systemPrompt = `Bạn là Hệ thống AI Doanh nghiệp (Qwen2.5 Self-Hosted).
Phân tích email và trả về DUY NHẤT một JSON hợp lệ. BẮT BUỘC viết hoàn toàn bằng TIẾNG VIỆT (tuyệt đối KHÔNG dùng tiếng Anh), chỉ dùng đúng Tài liệu RAG liên quan tới câu hỏi của khách hàng.
Cấu trúc JSON:
{
  "is_spam": boolean,
  "is_phishing": boolean,
  "category": "Technical" | "Sales" | "Finance" | "General",
  "priority": "P1 - Critical" | "P2 - High" | "P3 - Medium" | "P4 - Low",
  "sentiment": "Khan cap" | "positive" | "neutral" | "negative",
  "confidence_score": number,
  "urgency_reason": "string ngắn gọn tiếng Việt",
  "affected_module": "string",
  "reproduce_steps": ["bước 1", "bước 2"],
  "company_name": "string hoặc rỗng",
  "phone": "string hoặc rỗng",
  "expected_budget": number,
  "lead_score": number,
  "invoice_number": "string hoặc rỗng",
  "subtotal": number,
  "vat_amount": number,
  "total_amount": number,
  "suggested_reply": "Nội dung trả lời CHI TIẾT, RÕ RÀNG từng bước bằng tiếng Việt (4-8 câu cụ thể bám sát Tài liệu RAG tham khảo và yêu cầu trong email; KHÔNG viết lời chào 'Kính gửi...' hay chữ ký 'Trân trọng...' vì mẫu email tự gắn)."
}`;

    const userPrompt = `Người gửi: ${senderName} <${senderEmail}>
Tiêu đề: ${subject}
Tệp đính kèm: ${attachmentName || 'Không có'}
Nội dung:
${combinedText}

Tài liệu RAG tham khảo:
${ragSnippet || '(Không có tài liệu)'}`;

    let ai: any = {};
    let durationMs = 0;
    try {
      const llmRes = await this.callLlmChat(
        probe.mode,
        probe.endpoint,
        model,
        [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        true,
      );
      durationMs = llmRes.duration_ms;
      ai = this.parseAiJson(llmRes.content);
    } catch (err: any) {
      this.logger.warn(`Self-hosted AI JSON fallback: ${err?.message}`);
    }

    // 4. Rẽ nhánh An Ninh hậu AI: Cách ly nếu Qwen2.5 phát hiện Spam / Phishing
    const postQuarantine = await this.checkAndQuarantineSecurityThreat(
      dto,
      probe.mode === 'gradio' ? 'hf-zerogpu-qwen2.5' : 'ollama-local',
      ai,
    );
    if (postQuarantine) {
      return { ...postQuarantine, model, duration_ms: durationMs };
    }

    const isSalesIntent =
      /(báo giá|bao gia|hỏi giá|hoi gia|demo|mua phần mềm|mua goi|tư vấn triển khai|tu van|hợp đồng|hop dong|enterprise|ngân sách|ngan sach)/i.test(
        lowerAll,
      );
    const isGeneralProcedure =
      /(thủ tục|thu tuc|hành chính|hanh chinh|thẻ từ|the tu|gửi xe|gui xe|xe máy|xe may|vé xe|ve xe|giờ làm việc|nhan su moi|nhân sự mới)/i.test(
        lowerAll,
      );
    const isTechIssue =
      /(sập|sap|504|500|outage|lỗi|loi|error|bug|kỹ thuật|ky thuat|đăng nhập|dang nhap|mật khẩu|mat khau|server|database|nghẽn|nghen|không thể truy cập|khong the truy cap|crash)/i.test(
        lowerAll,
      );

    // 5. Chuẩn hóa phân loại phòng ban & SLA chuẩn ITIL (ưu tiên ngữ cảnh nghiệp vụ rõ ràng)
    let category: 'Technical' | 'Sales' | 'Finance' | 'General' = 'General';
    const rawCat = String(ai.category || '').toLowerCase();
    if (isInvoiceBusiness || rawCat.includes('fin')) category = 'Finance';
    else if (isSalesIntent) category = 'Sales';
    else if (isGeneralProcedure && !/(504|500|sập|sap|database|server|outage)/i.test(lowerAll)) category = 'General';
    else if (isTechIssue || rawCat.includes('tech')) category = 'Technical';
    else if (rawCat.includes('sale')) category = 'Sales';
    else category = 'General';

    const departmentMap: Record<string, string> = {
      Technical: 'TECH',
      Sales: 'SALES',
      Finance: 'FINANCE',
      General: 'GENERAL',
    };
    const department = departmentMap[category];

    let priority = String(ai.priority || 'P3 - Medium');
    if (category === 'Finance') priority = 'P3 - Medium';
    else if (
      category === 'Technical' &&
      (/(504|sập|sap|khẩn cấp|khan cap|outage|toàn bộ|không thể truy cập)/i.test(lowerAll) ||
        priority.includes('P1'))
    ) {
      priority = 'P1 - Critical';
    } else if (category === 'Sales' || priority.includes('P2')) {
      priority = 'P2 - High';
    } else if (category === 'General') {
      priority = 'P4 - Low';
    } else if (priority.includes('P1')) {
      priority = 'P1 - Critical';
    } else if (priority.includes('P3')) {
      priority = 'P3 - Medium';
    } else {
      priority = 'P4 - Low';
    }

    const sentimentVi = this.normalizeSentimentVi(ai.sentiment, priority);

    const confidence = Math.min(
      100,
      Math.max(50, Number(ai.confidence_score || 88) <= 1 ? Number(ai.confidence_score) * 100 : Number(ai.confidence_score || 88)),
    );

    // 6. Lưu vào email_triage_logs (Hiển thị ngay ở tab Hộp Thư & Phân Loại AI)
    const triageLog = await this.ticketsService.saveTriageLog({
      sender_email: senderEmail,
      sender_name: senderName,
      subject,
      body: textBody,
      department,
      category,
      priority,
      sentiment: sentimentVi,
      confidence_score: confidence / 100,
      urgency_reason: ai.urgency_reason || `Phân loại bởi ${model}`,
    });

    await this.auditService
      .createLog({
        event_type: 'SELF_HOSTED_AI_TRIAGED',
        workflow_id: 'self_hosted_ai_pipeline',
        description: `[${model}] Phân loại ${category} (${priority}) trong ${(durationMs / 1000).toFixed(2)}s`,
        payload_snapshot: { senderEmail, subject, category, priority, model, durationMs },
      })
      .catch(() => {});

    let createdTicket: any = null;
    let createdDraft: any = null;
    let createdDeal: any = null;
    let createdInvoice: any = null;

    // 7A. Nhánh Technical / General -> Tạo Ticket Least-Busy + RAG Draft (/approval) + Gửi Mail biên nhận
    if (category === 'Technical' || category === 'General') {
      const agents = await this.ticketsService
        .getAvailableAgents(category === 'Technical' ? 'Technical' : undefined)
        .catch(() => []);
      const allAgents = agents.length > 0 ? agents : await this.ticketsService.getAvailableAgents().catch(() => []);
      const chosenAgent = allAgents[0] || {
        id: null,
        full_name: 'Nguyễn Văn An',
        email: 'tranngo170770@gmail.com',
      };

      const ticketCode = `TK-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.floor(1000 + Math.random() * 9000)}`;
      const ticketRes = await this.ticketsService.createTicket({
        ticket_code: ticketCode,
        sender_email: senderEmail,
        customer_email: senderEmail,
        title: subject,
        description: textBody,
        summary: ai.urgency_reason || textBody.slice(0, 180),
        category,
        priority,
        assigned_agent_id: chosenAgent.id,
        assigned_to: chosenAgent.full_name || chosenAgent.name || 'Nguyễn Văn An',
        agent_email: chosenAgent.email || 'tranngo170770@gmail.com',
        affected_module: ai.affected_module || (category === 'Technical' ? 'Hệ thống / Ứng dụng' : 'Hành chính'),
        reproduce_steps: ai.reproduce_steps,
        status: 'OPEN',
      });
      createdTicket = ticketRes?.ticket || { ticket_code: ticketCode, title: subject, priority, sender_email: senderEmail, assigned_to: chosenAgent.full_name };

      // Gửi email biên nhận cho khách & thông báo tiếp nhận cho doanh nghiệp (bao gồm P1, Technical & General P4)
      await this.mailService.confirmCustomerTicketReceived(createdTicket).catch(() => {});
      await this.mailService.notifyEnterpriseNewTicket(createdTicket).catch(() => {});

      const rawSuggested = this.cleanReplyBody(ai.suggested_reply || '');
      const topRagDoc = docs[0];
      const replyBody =
        rawSuggested ||
        (topRagDoc
          ? `Hệ thống đã tiếp nhận yêu cầu "${subject}" (Mã vé: ${ticketCode}) của ${senderName}.\n\nDựa trên tài liệu hướng dẫn nội bộ (${topRagDoc.title}), xin gửi bạn thông tin xử lý chi tiết:\n${topRagDoc.content}\n\nBộ phận phụ trách (${chosenAgent.full_name || 'Chuyên viên hỗ trợ'}) sẽ theo dõi và hỗ trợ bạn cho đến khi hoàn tất.`
          : `Hệ thống đã tiếp nhận yêu cầu "${subject}" (Mã vé: ${ticketCode}) của ${senderName} và phân công cho ${chosenAgent.full_name || 'Chuyên viên hỗ trợ'} xử lý trong thời gian cam kết.`);

      const draftRes = await this.draftsService.createDraft({
        ticket_code: ticketCode,
        sender_email: senderEmail,
        sender_name: senderName,
        original_subject: subject,
        original_body: textBody,
        proposed_subject: `Phản hồi hỗ trợ cho vé ${ticketCode}: ${subject}`,
        proposed_body: replyBody,
        rag_sources: docs.map((d) => d.title),
        confidence_score: confidence,
        ai_model: model,
      });
      createdDraft = draftRes?.draft || draftRes;
      if (createdDraft?.id) {
        await this.ticketsService.linkDraftToTicket(ticketCode, createdDraft.id).catch(() => {});
      }
    }

    // 7B. Nhánh Sales -> Tạo Customer & CRM Deal (/crm) + Gửi Mail
    if (category === 'Sales') {
      const phoneMatch = combinedText.match(/(\+84|0)\s*\d[\d\s.-]{7,11}\d/);
      const phone = ai.phone || (phoneMatch ? phoneMatch[0].replace(/\s+/g, '') : '');
      const leadScore = Math.min(100, Math.max(60, Number(ai.lead_score || (combinedText.includes('250') ? 95 : 85))));
      const budget = Number(ai.expected_budget || (combinedText.includes('250') ? 250000000 : 50000000));
      const companyName = ai.company_name || 'Doanh nghiệp đối tác';

      const cust = await this.crmService.upsertCustomer({
        email: senderEmail,
        full_name: senderName,
        phone,
        company_name: companyName,
        lead_score: leadScore,
      });

      createdDeal = await this.crmService.createDeal({
        customer_id: cust.id,
        email: senderEmail,
        deal_name: `${companyName} - ${subject.slice(0, 50)}`,
        expected_budget: budget,
        stage: 'NEW_INQUIRY',
        campaign_tag: leadScore >= 80 ? 'ENTERPRISE_HIGH_VALUE' : 'SME_RETAIL',
      });

      await this.mailService
        .sendMail(
          senderEmail,
          `[Xác nhận tư vấn] ${subject}`,
          `<p>Kính gửi <b>${senderName}</b>, phòng Kinh doanh đã tiếp nhận yêu cầu báo giá của Quý khách và sẽ liên hệ lại sớm nhất.</p>`,
        )
        .catch(() => {});

      await this.mailService
        .sendMail(
          'tranngo170770@gmail.com',
          `[HOT LEAD ${leadScore}/100 - Qwen2.5] ${senderName} - ${budget.toLocaleString('vi-VN')} đ`,
          `<p>AI Self-Hosted (<b>${model}</b>) vừa bóc tách cơ hội mới:</p><ul><li>Khách hàng: ${senderName} (${senderEmail})</li><li>SĐT: ${phone || 'N/A'}</li><li>Ngân sách: <b>${budget.toLocaleString('vi-VN')} đ</b></li><li>Lead Score: <b>${leadScore}/100</b></li></ul>`,
          'Enterprise CRM Alert',
        )
        .catch(() => {});
    }

    // 7C. Nhánh Finance -> Bóc tách & Đối soát số học Hóa Đơn (/invoices) + Cảnh báo Kế toán
    if (category === 'Finance') {
      const invMatch = combinedText.match(/\b(HD[-A-Z0-9]+|INV[-A-Z0-9]+)\b/i);
      const parseNum = (re: RegExp) => {
        const m = combinedText.match(re);
        return m ? Number(m[1].replace(/[.,]/g, '')) : 0;
      };
      const subtotal = Number(ai.subtotal || parseNum(/tiền hàng[^0-9]*([0-9][0-9.,]{4,})/i) || 10000000);
      const vatAmount = Number(ai.vat_amount || parseNum(/(?:thuế|vat)[^0-9]*([0-9][0-9.,]{3,})/i) || 1000000);
      const totalAmount = Number(
        ai.total_amount || parseNum(/(?:tổng thanh toán|tổng tiền|tổng cộng)[^0-9]*([0-9][0-9.,]{4,})/i) || subtotal + vatAmount,
      );

      createdInvoice = await this.financeService.saveInvoice({
        invoice_number: ai.invoice_number || (invMatch ? invMatch[1].toUpperCase() : `HD-${Date.now().toString().slice(-6)}`),
        seller_name: senderName,
        buyer_email: senderEmail,
        subtotal,
        vat_amount: vatAmount,
        total_amount: totalAmount,
      });

      const discrepancy = Math.abs(subtotal + vatAmount - totalAmount);
      if (discrepancy > 1.0) {
        await this.mailService
          .sendInvoiceDiscrepancyAlert({ ...createdInvoice, discrepancy }, 'tranngo170770@gmail.com')
          .catch(() => {});
      } else {
        await this.mailService
          .sendMail(
            'tranngo170770@gmail.com',
            `[KẾ TOÁN ĐỐI SOÁT - Qwen2.5] Hóa đơn ${createdInvoice.invoice_number} (VALIDATED)`,
            `<p>Hóa đơn <b>${createdInvoice.invoice_number}</b> đã được đối soát khớp 100%: ${subtotal.toLocaleString('vi-VN')} + ${vatAmount.toLocaleString('vi-VN')} = ${totalAmount.toLocaleString('vi-VN')} VNĐ.</p>`,
            'Enterprise Finance Audit',
          )
          .catch(() => {});
      }

      // Gửi email xác nhận đối soát hóa đơn cho khách hàng / người gửi
      if (senderEmail && senderEmail.includes('@')) {
        const isMismatch = discrepancy > 1.0;
        const custSubject = isMismatch
          ? `[XÁC NHẬN HÓA ĐƠN - CẦN ĐỐI CHIẾU] Chứng từ ${createdInvoice.invoice_number} có chênh lệch số học`
          : `[XÁC NHẬN HÓA ĐƠN HỢP LỆ] Đã tiếp nhận & đối soát hóa đơn ${createdInvoice.invoice_number}`;
        const custHtml = isMismatch
          ? `<p>Kính gửi <b>${senderName}</b>,</p><p>Hệ thống Kế toán Tự động đã tiếp nhận hóa đơn <b>${createdInvoice.invoice_number}</b>. Tuy nhiên qua đối soát sơ bộ: Tiền hàng (<b>${subtotal.toLocaleString('vi-VN')} đ</b>) + Thuế VAT (<b>${vatAmount.toLocaleString('vi-VN')} đ</b>) đang lệch <b>${discrepancy.toLocaleString('vi-VN')} đ</b> so với Tổng thanh toán (<b>${totalAmount.toLocaleString('vi-VN')} đ</b>).</p><p>Bộ phận Tài chính - Kế toán sẽ liên hệ lại để đối chiếu chứng từ chính thức.</p>`
          : `<p>Kính gửi <b>${senderName}</b>,</p><p>Hệ thống Kế toán Tự động đã tiếp nhận và đối soát hợp lệ 100% hóa đơn <b>${createdInvoice.invoice_number}</b> (Tiền hàng: <b>${subtotal.toLocaleString('vi-VN')} đ</b> + VAT: <b>${vatAmount.toLocaleString('vi-VN')} đ</b> = Tổng: <b>${totalAmount.toLocaleString('vi-VN')} đ</b>).</p><p>Chứng từ đã được chuyển sang trạng thái <b>VALIDATED</b> để xử lý theo quy trình thanh toán.</p>`;
        await this.mailService.sendMail(senderEmail, custSubject, custHtml, 'Enterprise Finance Confirmation').catch(() => {});
      }
    }

    return {
      success: true,
      action: 'PROCESSED',
      provider: probe.mode === 'gradio' ? 'hf-zerogpu-qwen2.5' : 'ollama-local',
      model,
      duration_ms: durationMs,
      category_detected: category,
      priority_detected: priority,
      triage_log: triageLog,
      ticket: createdTicket,
      draft: createdDraft,
      deal: createdDeal,
      invoice: createdInvoice,
      rag_sources: docs.map((d) => ({ id: d.id, title: d.title })),
      analysis: {
        is_spam: false,
        category,
        priority,
        sentiment: sentimentVi,
        urgency_reason: ai.urgency_reason || '',
        suggested_reply: createdDraft?.proposed_body || ai.suggested_reply || '',
      },
    };
  }

  /**
   * Luồng 6 (Self-Hosted AI Local): Tổng hợp Báo cáo Điều hành 24H bằng Qwen2.5
   */
  async generateLocalExecutiveDigest() {
    const started = Date.now();
    const statsRes = await this.db.query(`
      SELECT 
        (SELECT COUNT(*)::int FROM email_triage_logs) AS total,
        (SELECT COUNT(*)::int FROM email_quarantine_vault) AS spam_blocked,
        (SELECT COUNT(*)::int FROM tickets) AS tickets_count,
        (SELECT COUNT(*)::int FROM tickets WHERE priority ILIKE '%P1%') AS p1_count,
        (SELECT COUNT(*)::int FROM tickets WHERE status IN ('RESOLVED', 'CLOSED')) AS resolved_tickets,
        (SELECT COUNT(*)::int FROM tickets WHERE priority ILIKE '%P1%' AND created_at >= NOW() - INTERVAL '7 days' AND created_at < CURRENT_DATE) AS p1_past_7_days,
        (SELECT COALESCE(SUM(expected_budget), 0)::bigint FROM crm_deals) AS pipeline_total;
    `);
    const row = statsRes.rows[0] || {};
    const totalEmails = Number(row.total || 0);
    const spamBlocked = Number(row.spam_blocked || 0);
    const ticketsCount = Number(row.tickets_count || 0);
    const p1Count = Number(row.p1_count || 0);
    const resolvedTickets = Number(row.resolved_tickets || 0);
    const pipelineTotal = Number(row.pipeline_total || 0);
    const p1Past7 = Number(row.p1_past_7_days || 0);
    const slaRate = ticketsCount > 0 ? Number(((resolvedTickets / ticketsCount) * 100).toFixed(1)) : 100.0;
    const avgDailyP1 = p1Past7 / 7;
    const incidentSpike = p1Count >= 3 || (avgDailyP1 > 0 && p1Count > avgDailyP1 * 1.2);

    const probe = await this.probeOllama();
    const model = probe.models[0] || this.defaultModel;
    let executiveSummary = `Tổng kết 24H: Tiếp nhận ${totalEmails} email (chặn ${spamBlocked} spam), tạo ${ticketsCount} vé hỗ trợ (${p1Count} P1), tỷ lệ SLA ${slaRate}%, pipeline đạt ${pipelineTotal.toLocaleString('vi-VN')} VNĐ.`;

    if (probe.available && probe.endpoint) {
      try {
        const llm = await this.callLlmChat(probe.mode, probe.endpoint, model, [
          {
            role: 'system',
            content:
              'Bạn là Trợ lý Điều hành Doanh nghiệp (Flow 6). Hãy viết bản tóm tắt điều hành ngắn gọn bằng tiếng Việt (tối đa 4 gạch đầu dòng, chỉ dùng đúng các con số được cung cấp, không bịa thêm số liệu).',
          },
          {
            role: 'user',
            content: `Số liệu thật: tổng email=${totalEmails}, spam chặn=${spamBlocked}, tổng ticket=${ticketsCount}, sự cố P1=${p1Count}, đã xử lý=${resolvedTickets}, SLA=${slaRate}%, pipeline=${pipelineTotal.toLocaleString('vi-VN')} VNĐ, đột biến P1=${incidentSpike ? 'CÓ' : 'KHÔNG'}. Hãy tóm tắt tình hình và 1 khuyến nghị hành động.`,
          },
        ]);
        if (llm.content?.trim()) {
          executiveSummary = llm.content.trim();
        }
      } catch (err: any) {
        this.logger.warn(`AI Local Digest fallback summary: ${err?.message || err}`);
      }
    }

    const reportDate = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
    const savedDigest = await this.analyticsService.saveDigest({
      report_date: reportDate,
      total_emails_received: totalEmails,
      total_tickets_created: ticketsCount,
      sla_compliance_rate: slaRate,
      executive_summary: executiveSummary,
      anomaly_detected: incidentSpike,
      incident_spike: incidentSpike,
    });

    const recipients = await this.analyticsService.getDigestRecipients();
    const targetEmail = recipients[0]?.email || 'tranngo170770@gmail.com';
    const sent = await this.mailService
      .sendExecutiveDailyDigest(
        {
          total: totalEmails,
          p1_count: p1Count,
          tickets_count: ticketsCount,
          pipeline_total: pipelineTotal,
          sla_rate: `${slaRate}%`,
        },
        targetEmail,
      )
      .catch(() => null);

    await this.auditService
      .createLog({
        event_type: 'SELF_HOSTED_AI_DIGEST',
        workflow_id: 'self_hosted_ai_flow6',
        description: `[${model}] Tạo & gửi Báo cáo Điều hành 24H tới ${targetEmail} (${((Date.now() - started) / 1000).toFixed(2)}s)`,
        payload_snapshot: { reportDate, totalEmails, p1Count, pipelineTotal, model, provider: probe.mode },
      })
      .catch(() => {});

    return {
      success: true,
      engine: 'qwen_self_hosted',
      provider: probe.available ? (probe.mode === 'gradio' ? 'hf-zerogpu-qwen2.5' : 'ollama-local') : 'deterministic-fallback',
      model,
      duration_ms: Date.now() - started,
      service: 'Báo Cáo Điều Hành 24H (AI Local)',
      recipient: targetEmail,
      result: sent ? 'SENT_SUCCESS' : 'FAILED',
      summary: savedDigest,
      executive_summary: executiveSummary,
      dispatched_at: new Date().toISOString(),
    };
  }

  /**
   * Luồng 8 (Self-Hosted AI Local): Soạn & gửi email chăm sóc khách hàng báo giá bằng Qwen2.5
   */
  async generateLocalSalesFollowup(dto?: { email?: string; deal_id?: number }) {
    const started = Date.now();
    const targetInputEmail = dto?.email?.trim() || 'trangltk.24it@vku.udn.vn';

    const dealRes = await this.db.query(
      `SELECT d.*, c.full_name as customer_name, c.email as customer_email, c.company_name
       FROM crm_deals d
       LEFT JOIN crm_customers c ON d.customer_id = c.id
       ORDER BY d.last_contacted_at ASC NULLS FIRST, d.created_at DESC
       LIMIT 10;`,
    );
    const rows = dealRes.rows || [];
    const deal =
      (dto?.deal_id ? rows.find((r) => Number(r.id) === Number(dto.deal_id)) : null) ||
      rows.find((r) => String(r.customer_email || '').toLowerCase() === targetInputEmail.toLowerCase()) ||
      rows[0] || {
        id: null,
        customer_name: 'Quý Khách Hàng',
        customer_email: targetInputEmail,
        deal_name: 'Hợp đồng giải pháp Email Automation Enterprise',
        expected_budget: 250000000,
        followup_count: 0,
      };

    if (deal?.id) {
      await this.crmService
        .updateDealActivity(Number(deal.id), {
          stage: Number(deal.followup_count || 0) >= 2 ? 'COLD_LEAD' : 'QUOTED',
        })
        .catch(() => {});
    }

    const recipient = deal.customer_email || targetInputEmail;
    const customerName = deal.customer_name || 'Quý khách';
    const dealName = deal.deal_name || 'Gói giải pháp Email Automation Enterprise';
    const budgetText = Number(deal.expected_budget || 0).toLocaleString('vi-VN');

    const probe = await this.probeOllama();
    const model = probe.models[0] || this.defaultModel;
    let followupBody = `Kính gửi ${customerName},\n\nĐội ngũ tư vấn Enterprise gửi lời hỏi thăm về hồ sơ báo giá "${dealName}" (ngân sách dự kiến ${budgetText} VNĐ). Chúng tôi sẵn sàng sắp xếp buổi demo trực tiếp và điều chỉnh phương án triển khai phù hợp nhất với doanh nghiệp của bạn.\n\nTrân trọng,\nĐội ngũ Kinh doanh Enterprise`;

    if (probe.available && probe.endpoint) {
      try {
        const llm = await this.callLlmChat(probe.mode, probe.endpoint, model, [
          {
            role: 'system',
            content:
              'Bạn là Lê Thị Bích - Chuyên viên CSKH & Kinh doanh B2B (Flow 8). Hãy viết một bức thư chăm sóc khách hàng ngắn gọn (3 câu), lịch sự hoàn toàn bằng tiếng Việt để hỏi thăm sau khi gửi báo giá và mời hẹn demo 1-1. TUYỆT ĐỐI KHÔNG dùng dấu ngoặc vuông hay placeholder như [Tên Khách Hàng], [Your Name]; luôn dùng tên khách hàng được cung cấp và ký tên "Trân trọng,\nLê Thị Bích - Ban Chăm Sóc Khách Hàng Enterprise".',
          },
          {
            role: 'user',
            content: `Khách hàng: ${customerName}. Gói giải pháp: ${dealName}. Lần chăm sóc thứ ${Number(deal.followup_count || 0) + 1}.`,
          },
        ]);
        if (llm.content?.trim()) {
          followupBody = llm.content
            .trim()
            .replace(/\[Tên Khách Hàng\]/gi, customerName)
            .replace(/Best regards,[\s\S]*$/i, 'Trân trọng,\nLê Thị Bích - Ban Chăm Sóc Khách Hàng Enterprise')
            .replace(/\[(?:Your Name|Your Position|Your Contact Information|Tên[^\]]*)\]/gi, 'Lê Thị Bích - Ban CSKH Enterprise');
        }
      } catch (err: any) {
        this.logger.warn(`AI Local Follow-up fallback template: ${err?.message || err}`);
      }
    }

    const htmlBody = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden;">
        <div style="background: linear-gradient(135deg, #2563eb 0%, #4f46e5 100%); color: #ffffff; padding: 24px;">
          <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 1px; opacity: 0.85;">AI Local Follow-up &bull; ${model}</div>
          <h2 style="margin: 8px 0 4px 0;">Chăm Sóc &amp; Hỗ Trợ Tư Vấn Giải Pháp</h2>
          <div style="font-size: 13px; opacity: 0.9;">Cơ hội: <b>${dealName}</b></div>
        </div>
        <div style="padding: 24px; color: #1e293b; font-size: 14px; line-height: 1.7; white-space: pre-line;">
          ${followupBody.replace(/</g, '&lt;').replace(/>/g, '&gt;')}
        </div>
        <div style="background: #f8fafc; padding: 14px 24px; font-size: 11px; color: #64748b; border-top: 1px solid #e2e8f0;">
          Hệ thống CRM AI Automation VKU &bull; Engine: ${probe.mode === 'gradio' ? 'HF ZeroGPU Qwen2.5' : 'Ollama Local Qwen2.5'}
        </div>
      </div>
    `;
    const sent = await this.mailService
      .sendMail(recipient, `[CHĂM SÓC BÁO GIÁ - ${model}] ${dealName}`, htmlBody, 'Enterprise AI CRM Follow-up')
      .catch(() => null);

    await this.auditService
      .createLog({
        event_type: 'SELF_HOSTED_AI_FOLLOWUP',
        workflow_id: 'self_hosted_ai_flow8',
        description: `[${model}] Chăm sóc báo giá tới ${recipient} cho deal "${dealName}" (${((Date.now() - started) / 1000).toFixed(2)}s)`,
        payload_snapshot: { deal_id: deal.id || null, recipient, dealName, model, provider: probe.mode },
      })
      .catch(() => {});

    return {
      success: true,
      engine: 'qwen_self_hosted',
      provider: probe.available ? (probe.mode === 'gradio' ? 'hf-zerogpu-qwen2.5' : 'ollama-local') : 'deterministic-fallback',
      model,
      duration_ms: Date.now() - started,
      service: 'Tự Động Chăm Sóc & Theo Dõi Báo Giá (AI Local)',
      recipient,
      result: sent ? 'SENT_SUCCESS' : 'FAILED',
      generated_message: followupBody,
      dispatched_at: new Date().toISOString(),
    };
  }
}
