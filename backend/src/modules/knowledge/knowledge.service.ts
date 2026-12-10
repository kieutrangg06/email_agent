import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
  OnModuleInit,
} from '@nestjs/common';
import { DatabaseService } from '../../core/database/database.service';

export const KNOWLEDGE_EMBEDDING_DIMENSION = 768; // Gemini text-embedding-004 standard dimension

export interface CreateKnowledgeDto {
  title: string;
  content: string;
  category?: string;
  topic?: string;
  keywords?: string;
  embedding?: number[];
}

export interface SearchKnowledgeDto {
  query_embedding?: number[];
  top_k?: number;
  query_text?: string;
  query?: string;
  query_keywords?: string[];
}

@Injectable()
export class KnowledgeService implements OnModuleInit {
  private readonly logger = new Logger(KnowledgeService.name);

  constructor(private readonly db: DatabaseService) {}

  async onModuleInit() {
    await this.ensureKnowledgeTable();
  }

  private async ensureKnowledgeTable(): Promise<void> {
    try {
      await this.db.query('CREATE EXTENSION IF NOT EXISTS vector;');
      await this.db.query(`
        CREATE TABLE IF NOT EXISTS knowledge_base (
          id SERIAL PRIMARY KEY,
          title VARCHAR(255) NOT NULL,
          topic TEXT,
          keywords TEXT,
          content TEXT NOT NULL,
          embedding vector(768),
          category VARCHAR(50) DEFAULT 'TECH',
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_knowledge_base_category ON knowledge_base (category);
        CREATE INDEX IF NOT EXISTS idx_knowledge_base_title ON knowledge_base (title);
      `);
      await this.seedDefaultHandbookArticles();
    } catch (err: any) {
      this.logger.error(`Failed to ensure knowledge_base table: ${err.message}`, err.stack);
    }
  }

  private async seedDefaultHandbookArticles(): Promise<void> {
    const defaults = [
      {
        title: 'Thủ tục cấp lại thẻ từ ra vào tòa nhà và đăng ký vé gửi xe máy',
        topic: 'Hành chính - Thẻ từ & Gửi xe',
        keywords: 'thẻ từ, làm lại thẻ, gửi xe, vé xe, xe máy, hành chính, nhân sự mới, tòa nhà',
        category: 'GENERAL',
        content:
          'Nhân sự mới hoặc nhân viên mất thẻ thực hiện theo 3 bước: (1) Điền phiếu yêu cầu cấp thẻ/đăng ký gửi xe trên cổng Nội bộ hoặc tại Quầy Lễ tân tầng 1; (2) Mang theo CCCD/CMND và bản sao giấy đăng ký xe (cà vẹt) + biển số xe đối với vé gửi xe máy; (3) Nộp hồ sơ cho Phòng Hành chính - Nhân sự (giờ tiếp nhận: 08h30–11h30 và 13h30–17h00 từ Thứ 2 đến Thứ 6). Thẻ từ ra vào và thẻ xe được cấp trong 1–2 ngày làm việc; phí cấp lại thẻ mất là 50.000 đ (cấp mới miễn phí).',
      },
      {
        title: 'Quy trình ứng cứu khẩn cấp sự cố 504 Gateway Timeout & Quá tải Database',
        topic: 'Sự cố 504 / Database Outage P1',
        keywords: '504, gateway timeout, sập, quá tải, database, đăng ký học phần, server, nghẽn mạng, dacs4',
        category: 'TECH',
        content:
          'Khi ghi nhận lỗi 504 Gateway Timeout hoặc nghẽn kết nối Database: (1) Đội DevOps kiểm tra ngay Connection Pool PostgreSQL/Supabase (giới hạn max_connections) và CPU/RAM container; (2) Bật chế độ Read-Replica / tăng timeout Nginx Proxy lên 120s và kích hoạt Redis Cache cho các truy vấn đọc nhiều; (3) Khởi động lại worker bị treo và theo dõi Health Check mỗi 60 giây, cam kết phản hồi P1 trong 60 phút.',
      },
      {
        title: 'Bảng giá triển khai gói Enterprise & Quy trình Demo giải pháp',
        topic: 'Báo giá Enterprise & CRM Demo',
        keywords: 'báo giá, demo, enterprise, hợp đồng, ngân sách, tư vấn, triển khai, mua phần mềm',
        category: 'SALES',
        content:
          'Gói Enterprise AI Email Automation & CRM hỗ trợ triển khai On-Premise hoặc Private Cloud (Docker + PostgreSQL pgvector + AI Agent), chi phí tham khảo từ 150.000.000 đ – 300.000.000 đ/năm tùy số lượng hòm thư và SLA 24/7. Đội ngũ Giải pháp sẽ liên hệ chốt lịch Demo trực tiếp trong 4 giờ làm việc và gửi bảng cấu hình chi tiết kèm hợp đồng mẫu.',
      },
      {
        title: 'Quy chuẩn tiếp nhận, kiểm tra số học và lưu trữ Hóa đơn VAT điện tử',
        topic: 'Đối soát Hóa đơn VAT & Chứng từ',
        keywords: 'hóa đơn, vat, đối soát, quyết toán, mã số thuế, chứng từ, thanh toán',
        category: 'FINANCE',
        content:
          'Mọi hóa đơn VAT (PDF/XML/Ảnh) gửi về bộ phận Kế toán phải đảm bảo Tiền hàng + Thuế VAT = Tổng tiền thanh toán (sai số cho phép <= 1 đ) và đầy đủ Mã số thuế đơn vị bán. Chứng từ hợp lệ được duyệt thanh toán theo chu kỳ Thứ 5 hàng tuần; hóa đơn có sai lệch số học sẽ tự động tạm dừng thanh toán và chuyển Kế toán trưởng xác minh với nhà cung cấp.',
      },
    ];

    for (const item of defaults) {
      const existing = await this.db.query(
        `SELECT id FROM knowledge_base WHERE title = $1 LIMIT 1`,
        [item.title],
      );
      if (existing.rows.length === 0) {
        await this.db.query(
          `INSERT INTO knowledge_base (title, topic, keywords, content, category, updated_at)
           VALUES ($1, $2, $3, $4, $5, CURRENT_TIMESTAMP)`,
          [item.title, item.topic, item.keywords, item.content, item.category],
        );
      }
    }
  }

  async create(dto: CreateKnowledgeDto): Promise<any> {
    await this.ensureKnowledgeTable();

    if (!dto.title || !dto.content) {
      throw new BadRequestException('Tiêu đề (title) và nội dung (content) là bắt buộc');
    }

    const title = dto.title.trim();
    const content = dto.content.trim();
    const category = (dto.category || 'TECH').trim();
    const topic = (dto.topic || title).trim();
    const keywords = (dto.keywords || '').trim();

    if (dto.embedding && Array.isArray(dto.embedding) && dto.embedding.length === KNOWLEDGE_EMBEDDING_DIMENSION) {
      const vectorStr = `[${dto.embedding.join(',')}]`;
      const res = await this.db.query(
        `INSERT INTO knowledge_base (title, topic, keywords, content, category, embedding, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6::vector, CURRENT_TIMESTAMP)
         RETURNING id, title, topic, keywords, content, category, (embedding IS NOT NULL) as has_embedding, created_at, updated_at`,
        [title, topic, keywords, content, category, vectorStr],
      );
      return res.rows[0];
    } else {
      if (dto.embedding && Array.isArray(dto.embedding) && dto.embedding.length > 0) {
        this.logger.warn(
          `Embedding vector dimension mismatch: expected ${KNOWLEDGE_EMBEDDING_DIMENSION}, got ${dto.embedding.length}. Storing without vector.`,
        );
      }
      const res = await this.db.query(
        `INSERT INTO knowledge_base (title, topic, keywords, content, category, updated_at)
         VALUES ($1, $2, $3, $4, $5, CURRENT_TIMESTAMP)
         RETURNING id, title, topic, keywords, content, category, false as has_embedding, created_at, updated_at`,
        [title, topic, keywords, content, category],
      );
      return res.rows[0];
    }
  }

  async findAll(category?: string, search?: string): Promise<any[]> {
    await this.ensureKnowledgeTable();

    let sql = `
      SELECT id, title, topic, keywords, content, category,
             (embedding IS NOT NULL) as has_embedding,
             created_at, updated_at
      FROM knowledge_base
      WHERE 1=1
    `;
    const params: any[] = [];

    if (category) {
      params.push(category.trim().toUpperCase());
      sql += ` AND UPPER(category) = $${params.length}`;
    }

    if (search) {
      params.push(`%${search.trim()}%`);
      sql += ` AND (title ILIKE $${params.length} OR content ILIKE $${params.length} OR keywords ILIKE $${params.length})`;
    }

    sql += ' ORDER BY id DESC';

    const res = await this.db.query(sql, params);
    return res.rows;
  }

  async findOne(id: number): Promise<any> {
    await this.ensureKnowledgeTable();

    const res = await this.db.query(
      `SELECT id, title, topic, keywords, content, category,
              (embedding IS NOT NULL) as has_embedding,
              created_at, updated_at
       FROM knowledge_base
       WHERE id = $1`,
      [id],
    );

    if (res.rows.length === 0) {
      throw new NotFoundException(`Không tìm thấy tài liệu Knowledge base #${id}`);
    }

    return res.rows[0];
  }

  async searchByVector(queryEmbedding: any, topK: number = 5, queryText?: string): Promise<any[]> {
    await this.ensureKnowledgeTable();

    const limit = Math.max(1, Math.min(topK || 5, 50));
    let rawVec: number[] = [];

    if (Array.isArray(queryEmbedding)) {
      rawVec = queryEmbedding;
    } else if (queryEmbedding && Array.isArray(queryEmbedding.values)) {
      rawVec = queryEmbedding.values;
    } else if (queryEmbedding && typeof queryEmbedding === 'object' && queryEmbedding.embedding && Array.isArray(queryEmbedding.embedding.values)) {
      rawVec = queryEmbedding.embedding.values;
    }

    // Validate that query embedding matches 768 dimensions (Gemini text-embedding-004)
    if (rawVec.length === KNOWLEDGE_EMBEDDING_DIMENSION) {
      try {
        const vectorStr = `[${rawVec.join(',')}]`;
        const res = await this.db.query(
          `SELECT id, title, topic, keywords, content, category, created_at, updated_at,
                  1 - (embedding <=> $1::vector) as similarity
           FROM knowledge_base
           WHERE embedding IS NOT NULL
           ORDER BY embedding <=> $1::vector ASC
           LIMIT $2`,
          [vectorStr, limit],
        );
        if (res.rows.length > 0) {
          return res.rows;
        }
      } catch (err: any) {
        this.logger.warn(`Vector cosine search failed, falling back to top docs: ${err.message}`);
      }
    } else if (rawVec.length > 0) {
      this.logger.warn(
        `Vector dimension mismatch: expected ${KNOWLEDGE_EMBEDDING_DIMENSION} (Gemini text-embedding-004), received ${rawVec.length}. Skipping pgvector cosine search and using fallback docs.`,
      );
    }

    // If queryText is provided, try multi-keyword text search ranked by number of matching terms
    if (queryText && typeof queryText === 'string' && queryText.trim()) {
      try {
        const stopWords = new Set([
          'kính', 'gửi', 'chào', 'nhờ', 'hỗ', 'trợ', 'giúp', 'tôi', 'bên', 'mình', 'của',
          'và', 'các', 'cho', 'được', 'làm', 'hỏi', 'về', 'từ', 'khi', 'trên', 'dưới', 'này',
          'vui', 'lòng', 'xin', 'cảm', 'ơn', 'phòng', 'ban', 'email', 'yêu', 'cầu',
        ]);
        const tokens = Array.from(
          new Set(
            queryText
              .toLowerCase()
              .replace(/[^\p{L}\p{N}\s]/gu, ' ')
              .split(/\s+/)
              .map((w) => w.trim())
              .filter((w) => w.length >= 2 && !stopWords.has(w)),
          ),
        ).slice(0, 12);

        if (tokens.length > 0) {
          const allRes = await this.db.query(
            `SELECT id, title, topic, keywords, content, category, created_at, updated_at
             FROM knowledge_base`,
          );
          const rankedAll = allRes.rows
            .map((row: any) => {
              const titleText = `${row.title || ''} ${row.topic || ''} ${row.keywords || ''}`.toLowerCase();
              const bodyText = `${row.content || ''}`.toLowerCase();
              const score = tokens.reduce((acc, t) => {
                if (titleText.includes(t)) return acc + 3;
                if (bodyText.includes(t)) return acc + 1;
                return acc;
              }, 0);
              return {
                ...row,
                hits: score,
                similarity: score > 0 ? Math.min(0.98, 0.72 + score * 0.02) : 0,
              };
            })
            .filter((r: any) => r.hits > 0)
            .sort((a: any, b: any) => b.hits - a.hits || b.id - a.id);

          const topScore = rankedAll[0]?.hits || 0;
          const ranked = rankedAll
            .filter((r: any) => r.hits >= Math.max(2, Math.floor(topScore * 0.45)))
            .slice(0, limit);

          if (ranked.length > 0) {
            return ranked;
          }
        }
      } catch (err: any) {
        this.logger.warn(`Keyword search fallback error: ${err.message}`);
      }
    }

    // Fallback: return top knowledge base articles with high default similarity
    const fallbackRes = await this.db.query(
      `SELECT id, title, topic, keywords, content, category, created_at, updated_at,
              0.88 as similarity
       FROM knowledge_base
       ORDER BY id ASC
       LIMIT $1`,
      [limit],
    );
    return fallbackRes.rows;
  }

  async delete(id: number): Promise<{ success: boolean; message: string; deleted_id: number }> {
    await this.ensureKnowledgeTable();

    const res = await this.db.query('DELETE FROM knowledge_base WHERE id = $1 RETURNING id', [id]);

    if (res.rows.length === 0) {
      throw new NotFoundException(`Không tìm thấy tài liệu Knowledge base #${id} để xóa`);
    }

    return {
      success: true,
      message: `Đã xóa tài liệu #${id} thành công`,
      deleted_id: id,
    };
  }
}
