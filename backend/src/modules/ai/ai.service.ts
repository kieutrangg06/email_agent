import { Injectable, Logger } from '@nestjs/common';
import { KnowledgeService } from '../knowledge/knowledge.service';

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

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);
  private readonly defaultModel = process.env.OLLAMA_MODEL || 'qwen2.5:1.5b';

  constructor(private readonly knowledgeService: KnowledgeService) {}

  private getCandidateEndpoints(): string[] {
    if (process.env.OLLAMA_BASE_URL) {
      return [process.env.OLLAMA_BASE_URL.replace(/\/+$/, '')];
    }
    return ['http://127.0.0.1:11434', 'http://host.docker.internal:11434'];
  }

  private async probeOllama(): Promise<{
    available: boolean;
    endpoint: string | null;
    models: string[];
  }> {
    const hasCustomUrl = Boolean(process.env.OLLAMA_BASE_URL);
    const probeTimeoutMs = hasCustomUrl ? 6000 : 1500;

    for (const endpoint of this.getCandidateEndpoints()) {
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
          return { available: true, endpoint, models };
        }
      } catch {
        // Endpoint unreachable (expected on Cloud hosts without Ollama configured)
      } finally {
        clearTimeout(timeout);
      }
    }
    return { available: false, endpoint: null, models: [] };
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

  private async callOllamaChat(
    endpoint: string,
    model: string,
    messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
    jsonMode = false,
  ): Promise<{ content: string; duration_ms: number }> {
    const started = Date.now();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 90000);

    try {
      const res = await fetch(`${endpoint}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          model,
          messages,
          stream: false,
          ...(jsonMode ? { format: 'json' } : {}),
          options: {
            temperature: 0.2,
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
Hãy phân tích email khách hàng và trả về DUY NHẤT một JSON hợp lệ với đúng các trường sau:
{
  "is_spam": boolean,
  "category": "Technical" | "Sales" | "Finance" | "General",
  "priority": "P1 - Critical" | "P2 - High" | "P3 - Medium" | "P4 - Low",
  "sentiment": "Khan cap" | "positive" | "neutral" | "negative",
  "urgency_reason": "string ngắn gọn tiếng Việt",
  "suggested_reply": "email phản hồi chuyên nghiệp bằng tiếng Việt, dựa trên tài liệu RAG nếu phù hợp"
}`;

    const userPrompt = `Người gửi: ${dto.sender_email || 'khachhang@enterprise.vn'}
Tiêu đề: ${dto.subject || 'Không có tiêu đề'}
Nội dung: ${dto.body || ''}

Tài liệu tham khảo RAG nội bộ:
${ragSnippet || '(Không có tài liệu liên quan)'}`;

    try {
      const result = await this.callOllamaChat(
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
        parsed = JSON.parse(result.content);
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
      const result = await this.callOllamaChat(probe.endpoint, model, [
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
}
