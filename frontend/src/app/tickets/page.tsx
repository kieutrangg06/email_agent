'use client';

import React, { useEffect, useState, useMemo, useRef } from 'react';
import { API_BASE_URL } from '../../lib/api';
import {
  RefreshCw,
  Search,
  Clock,
  CheckCircle2,
  AlertCircle,
  FileText,
  LifeBuoy,
  ShieldAlert,
  Send,
  Building,
  Mail,
  X,
  AlertTriangle,
  Users,
  Shield,
  Plus,
  Paperclip,
  Cpu,
  Sparkles,
} from 'lucide-react';

interface TriageLog {
  id: number;
  sender_email: string;
  sender_name?: string;
  subject: string;
  body_snippet: string;
  category: string;
  priority: string;
  sentiment: string;
  urgency_reason: string;
  sla_deadline: string;
  status: string;
  created_at: string;
}

interface Ticket {
  id: number;
  ticket_code: string;
  sender_email: string;
  title: string;
  description: string;
  summary?: string;
  category: string;
  priority: string;
  assigned_to: string;
  agent_email?: string;
  status: string;
  first_response_sla: string;
  sla_due_at?: string;
  created_at: string;
  resolved_at?: string;
}

interface Agent {
  id: number;
  name: string;
  email: string;
  category: string;
  status: string;
  active_tickets_count: number;
}

interface QuarantineLog {
  id: number;
  source?: string;
  event_type?: string;
  sender_email?: string;
  subject?: string;
  reason?: string;
  payload?: any;
  created_at: string;
}

export default function TicketsPage() {
  const [activeTab, setActiveTab] = useState<'triage' | 'tickets' | 'agents' | 'quarantine'>('triage');

  // Data states
  const [triageLogs, setTriageLogs] = useState<TriageLog[]>([]);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [quarantineLogs, setQuarantineLogs] = useState<QuarantineLog[]>([]);
  const [triageStats, setTriageStats] = useState({
    total: 0,
    p1Count: 0,
    techCount: 0,
    pendingCount: 0,
    openTicketsCount: 0,
  });
  const [slaStats, setSlaStats] = useState({
    total: 0,
    breached: 0,
    on_track: 0,
    resolved: 0,
  });

  // Filter states
  const [triageSearch, setTriageSearch] = useState('');
  const [triageCategory, setTriageCategory] = useState('All');
  const [triagePriority, setTriagePriority] = useState('All');
  const [triageStatusFilter, setTriageStatusFilter] = useState('All');

  const [ticketSearch, setTicketSearch] = useState('');
  const [ticketStatus, setTicketStatus] = useState('All');
  const [ticketPriority, setTicketPriority] = useState('All');

  // Modal / Detail states
  const [selectedMail, setSelectedMail] = useState<TriageLog | null>(null);
  const [selectedTicket, setSelectedTicket] = useState<Ticket | null>(null);

  // Customer Email Ingest Modal state
  const [showCustomerModal, setShowCustomerModal] = useState(false);
  const [custName, setCustName] = useState('Lê Thị Kiều Trang');
  const [custEmail, setCustEmail] = useState('trangltk.24it@vku.udn.vn');
  const [custSubject, setCustSubject] = useState('[SỰ CỐ KHẨN CẤP] Cổng đăng ký học phần DACS4 VKU bị lỗi 504');
  const [custBody, setCustBody] = useState('Kính gửi ban kỹ thuật, hệ thống đăng ký học phần bị nghẽn mạng quá tải cơ sở dữ liệu, đề nghị nâng cấp máy chủ khẩn cấp.');
  const [custAttachmentName, setCustAttachmentName] = useState('');
  const [aiEngineMode, setAiEngineMode] = useState<'gemini_n8n' | 'qwen_self_hosted'>('gemini_n8n');
  const [n8nHostLabel, setN8nHostLabel] = useState('PikaPods n8n');

  useEffect(() => {
    const h = window.location.hostname;
    if (h.includes('azure.com') || h === '20.243.67.152') {
      setN8nHostLabel('Azure VPS n8n (:8443)');
    } else if (h === 'localhost' || h === '127.0.0.1') {
      setN8nHostLabel('Local Docker n8n (:5678)');
    } else {
      setN8nHostLabel('PikaPods n8n');
    }
  }, []);

  // AI Local (Ollama) Modal state
  const [showLocalAiModal, setShowLocalAiModal] = useState(false);
  const [localAiStatus, setLocalAiStatus] = useState<any>(null);
  const [localAiSubject, setLocalAiSubject] = useState('[HỖ TRỢ KỸ THUẬT] Không đăng nhập được tài khoản CRM và cần báo giá nâng cấp');
  const [localAiBody, setLocalAiBody] = useState('Chào bộ phận hỗ trợ, tài khoản nhân viên bên mình báo lỗi mật khẩu khi truy cập CRM từ sáng nay. Nhờ kỹ thuật kiểm tra giúp.');
  const [localAiLoading, setLocalAiLoading] = useState(false);
  const [localAiResult, setLocalAiResult] = useState<any>(null);
  const [custAttachmentSize, setCustAttachmentSize] = useState(0);
  const [custAttachmentContent, setCustAttachmentContent] = useState('');
  const [isSubmittingCustEmail, setIsSubmittingCustEmail] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCustAttachmentName(file.name);
    setCustAttachmentSize(file.size);

    const reader = new FileReader();
    if (file.type.includes('text') || file.name.endsWith('.txt') || file.name.endsWith('.csv') || file.name.endsWith('.json') || file.name.endsWith('.md')) {
      reader.onload = () => {
        setCustAttachmentContent(reader.result as string);
      };
      reader.readAsText(file);
    } else {
      reader.onload = () => {
        setCustAttachmentContent(reader.result as string);
      };
      reader.readAsDataURL(file);
    }
  };

  const handleClearFile = () => {
    setCustAttachmentName('');
    setCustAttachmentSize(0);
    setCustAttachmentContent('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const formatFileSize = (bytes: number) => {
    if (bytes === 0) return '0 B';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  };

  const formatPriority = (p?: string) => {
    if (!p) return 'P4 - Low';
    if (p.includes('P1')) return 'P1 - Critical';
    if (p.includes('P2')) return 'P2 - High';
    if (p.includes('P3')) return 'P3 - Medium';
    return 'P4 - Low';
  };

  const formatSentimentVi = (s?: string) => {
    const val = (s || '').trim().toLowerCase();
    if (!val || val === 'neutral' || val === 'trung lập' || val === 'trung lap') return 'Trung lập';
    if (/(khẩn cấp|khan cap|urgent|critical)/i.test(val)) return 'Khẩn cấp';
    if (/(positive|tích cực|tich cuc)/i.test(val)) return 'Tích cực';
    if (/(negative|tiêu cực|tieu cuc|angry)/i.test(val)) return 'Tiêu cực';
    return s || 'Trung lập';
  };

  const formatSlaBadge = (deadline?: string, priority?: string, createdAt?: string) => {
    let target = deadline ? new Date(deadline) : null;
    const normPri = formatPriority(priority);
    if (normPri.includes('P1') && createdAt) {
      const created = new Date(createdAt);
      target = new Date(created.getTime() + 60 * 60 * 1000); // 1h SLA strictly
    } else if (normPri.includes('P2') && createdAt && (!deadline || Math.abs(new Date(deadline).getTime() - new Date(createdAt).getTime() - 4 * 3600000) > 3600000)) {
      target = new Date(new Date(createdAt).getTime() + 4 * 60 * 60 * 1000); // 4h SLA
    } else if (normPri.includes('P4') && createdAt && (!deadline || Math.abs(new Date(deadline).getTime() - new Date(createdAt).getTime() - 48 * 3600000) > 3600000)) {
      target = new Date(new Date(createdAt).getTime() + 48 * 60 * 60 * 1000); // 48h SLA
    }

    if (!target || isNaN(target.getTime())) {
      return <span className="text-slate-400 font-mono text-[11px]">---</span>;
    }
    const now = new Date();
    const diffMinutes = Math.round((target.getTime() - now.getTime()) / 60000);
    const isExpired = diffMinutes < 0;

    let badgeColor = 'bg-emerald-50 text-emerald-700 border-emerald-200';
    let statusText = `Còn ${diffMinutes > 60 ? `${Math.floor(diffMinutes / 60)}h${diffMinutes % 60}p` : `${diffMinutes}p`}`;

    if (isExpired) {
      badgeColor = 'bg-rose-50 text-rose-700 border-rose-200 font-bold';
      statusText = `Quá hạn ${Math.abs(diffMinutes)}p`;
    } else if (diffMinutes <= 60) {
      badgeColor = 'bg-amber-50 text-amber-700 border-amber-200 font-bold';
    }

    return (
      <div className="flex flex-col gap-0.5">
        <span className={`px-2 py-0.5 rounded-md text-[10px] border w-fit font-mono ${badgeColor}`}>
          {statusText}
        </span>
        <span className="font-mono text-[10px] text-slate-500">
          {target.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })} {target.toLocaleDateString('vi-VN')}
        </span>
      </div>
    );
  };

  // Feedback & Loading states
  const [loading, setLoading] = useState(true);
  const [toastMessage, setToastMessage] = useState<{ title: string; desc: string; type: 'success' | 'error' | 'info' } | null>(null);

  const showToast = (title: string, desc: string, type: 'success' | 'error' | 'info' = 'success') => {
    setToastMessage({ title, desc, type });
    setTimeout(() => setToastMessage(null), 5000);
  };

  // Fetch all endpoints
  const loadTriageData = async () => {
    try {
      const q = new URLSearchParams();
      if (triageCategory !== 'All') q.append('category', triageCategory);
      if (triagePriority !== 'All') q.append('priority', triagePriority);

      const [logsRes, statsRes] = await Promise.all([
        fetch(`${API_BASE_URL}/api/v1/triage/logs?${q.toString()}`).catch(() => null),
        fetch(`${API_BASE_URL}/api/v1/triage/stats`).catch(() => null),
      ]);
      if (logsRes && logsRes.ok) setTriageLogs(await logsRes.json());
      if (statsRes && statsRes.ok) setTriageStats(await statsRes.json());
    } catch (e) {
      console.warn('Error fetching triage data:', e);
    }
  };

  const loadTicketData = async () => {
    try {
      const q = new URLSearchParams();
      if (ticketStatus !== 'All') q.append('status', ticketStatus);
      if (ticketPriority !== 'All') q.append('priority', ticketPriority);

      const [res, slaRes] = await Promise.all([
        fetch(`${API_BASE_URL}/api/v1/tickets?${q.toString()}`).catch(() => null),
        fetch(`${API_BASE_URL}/api/v1/tickets/stats/sla`).catch(() => null),
      ]);
      if (res && res.ok) setTickets(await res.json());
      if (slaRes && slaRes.ok) setSlaStats(await slaRes.json());
    } catch (e) {
      console.warn('Error fetching tickets data:', e);
    }
  };

  const loadAgentsData = async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/tickets/agents`).catch(() => null);
      if (res && res.ok) setAgents(await res.json());
    } catch (e) {
      console.warn('Error fetching agents:', e);
    }
  };

  const loadQuarantineData = async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/triage/quarantine`).catch(() => null);
      if (res && res.ok) setQuarantineLogs(await res.json());
    } catch (e) {
      console.warn('Error fetching quarantine logs:', e);
    }
  };

  const reloadAll = async () => {
    setLoading(true);
    await Promise.all([loadTriageData(), loadTicketData(), loadAgentsData(), loadQuarantineData()]);
    setLoading(false);
  };

  useEffect(() => {
    reloadAll();
    const interval = setInterval(() => {
      loadTriageData();
      loadTicketData();
      loadAgentsData();
      loadQuarantineData();
    }, 3500);
    return () => clearInterval(interval);
  }, [triageCategory, triagePriority, ticketStatus, ticketPriority]);

  // Update Triage Status
  const handleUpdateTriageStatus = async (id: number, status: string) => {
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/triage/logs/${id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      if (res.ok) {
        showToast('Cập nhật thành công', `Đã đổi trạng thái sang ${status}`);
        await loadTriageData();
        if (selectedMail && selectedMail.id === id) {
          setSelectedMail({ ...selectedMail, status });
        }
      }
    } catch (e) {
      showToast('Lỗi cập nhật', 'Không thể kết nối đến Backend', 'error');
    }
  };

  // Resolve Ticket
  const handleResolveTicket = async (code: string) => {
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/tickets/${code}/resolve`, {
        method: 'PATCH',
      });
      if (res.ok) {
        showToast('Hoàn thành vé', `Vé ${code} đã được đánh dấu RESOLVED và cập nhật tải chuyên viên (-1)`);
        await Promise.all([loadTicketData(), loadAgentsData()]);
        if (selectedTicket && selectedTicket.ticket_code === code) {
          setSelectedTicket({ ...selectedTicket, status: 'RESOLVED' });
        }
      }
    } catch (e) {
      showToast('Lỗi xử lý', 'Không thể kết nối đến Backend', 'error');
    }
  };

  // Khách hàng gửi email thật vào hệ thống (AI Inbound Pipeline)
  const handleSendCustomerEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!custName || !custEmail || !custSubject || !custBody) {
      showToast('Thiếu thông tin', 'Vui lòng điền người gửi, tiêu đề và nội dung thư', 'error');
      return;
    }
    setIsSubmittingCustEmail(true);
    try {
      let data: any = null;
      let usedN8n = false;
      let usedQwenSelfHosted = false;

      if (aiEngineMode === 'qwen_self_hosted') {
        usedQwenSelfHosted = true;
        const res = await fetch(`${API_BASE_URL}/api/v1/ai/process-inbound`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sender_name: custName,
            sender_email: custEmail,
            subject: custSubject,
            body: custBody,
            attachment_name: custAttachmentName,
            attachment_content: custAttachmentContent,
          }),
        });
        data = await res.json();
        if (!res.ok || data?.success === false) {
          showToast(
            'Qwen2.5 Self-Hosted chưa sẵn sàng',
            data?.message || 'Không kết nối được Hugging Face ZeroGPU / Ollama. Hãy thử lại hoặc chọn Gemini Cloud.',
            'error',
          );
          return;
        }
      } else {
        // Gửi qua Backend Inbound API để đi qua Security Gate (chặn .exe/phishing) ➜ chuyển tiếp n8n PikaPods/Local (có Auto-Failover sang Qwen2.5 nếu Gemini 503)
        try {
          const res = await fetch(`${API_BASE_URL}/api/v1/inbound/process-email`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              sender_name: custName,
              sender_email: custEmail,
              subject: custSubject,
              body: custBody,
              attachment_name: custAttachmentName,
              attachment_content: custAttachmentContent,
            }),
          });
          data = await res.json();
          if (!res.ok || data?.success === false) {
            showToast(
              'Gemini / n8n đang quá tải (503)',
              data?.message || 'Không thể xử lý email qua n8n hoặc Self-Hosted AI dự phòng. Vui lòng thử lại.',
              'error',
            );
            return;
          }
          usedN8n = !data?.fallback_from_n8n && data?.action !== 'QUARANTINED';
        } catch (apiErr) {
          console.warn('Backend Inbound API unreachable, falling back directly to n8n webhook', apiErr);
          const isAzureHost = typeof window !== 'undefined' && (window.location.hostname.includes('azure.com') || window.location.hostname === '20.243.67.152');
          const isLocalHost = typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
          const n8nWebhookUrl =
            process.env.NEXT_PUBLIC_N8N_WEBHOOK_URL ||
            (isAzureHost
              ? 'https://kieutrang.japaneast.cloudapp.azure.com:8443/webhook/m1-flow1-ingest'
              : isLocalHost
              ? 'http://localhost:5678/webhook/m1-flow1-ingest'
              : 'https://berserk-quail.pikapod.net/webhook/m1-flow1-ingest');
          const n8nRes = await fetch(n8nWebhookUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              sender_name: custName,
              sender_email: custEmail,
              subject: custSubject,
              body: custBody,
              attachment_name: custAttachmentName,
              attachment_content: custAttachmentContent,
            }),
          });
          const n8nBody: any = await n8nRes.json().catch(() => ({}));
          if (!n8nRes.ok || n8nBody?.errorMessage) {
            showToast('Lỗi kết nối xử lý thư', 'Không thể kết nối Backend hoặc n8n Webhook.', 'error');
            return;
          }
          usedN8n = true;
          data = n8nBody;
        }
      }

      if (data?.action === 'QUARANTINED') {
        showToast('🛡️ AI Phát Hiện Đe Dọa An Ninh!', `Email đã bị cô lập vào Kho Cách Ly (Vault): ${data.reason}`, 'error');
        setActiveTab('quarantine');
      } else {
        const cat = data?.category_detected || 'Technical';
        const pri = data?.priority_detected || 'P1 - Critical';
        const qwenParts: string[] = [];
        if (data?.ticket?.ticket_code) qwenParts.push(`Ticket ${data.ticket.ticket_code}`);
        if (data?.draft?.id) qwenParts.push(`Draft #${data.draft.id} (/approval)`);
        if (data?.deal?.deal_name) qwenParts.push(`Deal CRM`);
        if (data?.invoice?.invoice_number) qwenParts.push(`Hóa đơn ${data.invoice.invoice_number}`);

        showToast(
          'Tiếp nhận & Xử lý thành công!',
          usedQwenSelfHosted
            ? `🧠 [${data?.model || 'Qwen2.5'}] Phân loại [${cat} | ${pri}] ➜ Đã tạo: ${qwenParts.join(', ') || 'Triage Log'} & gửi email thật!`
            : data?.fallback_from_n8n
            ? `⚡ Gemini n8n đang nghẽn (503) ➜ Tự động chuyển sang [${data?.model || 'Qwen2.5'}]: [${cat} | ${pri}] (${qwenParts.join(', ') || 'Đã xử lý'})!`
            : usedN8n
            ? `🚀 Đã xử lý qua ${
                data?.orchestrator ||
                (typeof window !== 'undefined' && (window.location.hostname.includes('azure.com') || window.location.hostname === '20.243.67.152')
                  ? 'Azure VPS n8n (:8443)'
                  : typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
                  ? 'n8n Local (Port 5678)'
                  : 'n8n Cloud (PikaPods)')
              }! Đang thực thi 9 luồng DAG!`
            : `🤖 AI Phân Loại: [${cat}] & Ưu Tiên: [${pri}] ➜ Đã phát email thật đến các hòm thư!`,
          'success'
        );
        if (cat === 'Technical') setActiveTab('tickets');
        else if (cat === 'General') setActiveTab('triage');
      }

      setShowCustomerModal(false);
      // Đợi 1.5 giây để n8n/Backend hoàn thành ghi dữ liệu vào CSDL rồi nạp lại
      setTimeout(() => {
        reloadAll();
      }, 1500);
    } catch {
      showToast('Lỗi gửi thư', 'Không thể kết nối đến máy chủ', 'error');
    } finally {
      setIsSubmittingCustEmail(false);
    }
  };

  // Filtered lists
  const filteredTriage = useMemo(() => {
    return triageLogs.filter((l) => {
      const matchSearch =
        l.subject.toLowerCase().includes(triageSearch.toLowerCase()) ||
        l.sender_email.toLowerCase().includes(triageSearch.toLowerCase()) ||
        (l.sender_name && l.sender_name.toLowerCase().includes(triageSearch.toLowerCase()));
      const matchStatus = triageStatusFilter === 'All' || l.status === triageStatusFilter;
      return matchSearch && matchStatus;
    });
  }, [triageLogs, triageSearch, triageStatusFilter]);

  const filteredTickets = useMemo(() => {
    return tickets.filter((t) => {
      const matchSearch =
        t.title.toLowerCase().includes(ticketSearch.toLowerCase()) ||
        t.ticket_code.toLowerCase().includes(ticketSearch.toLowerCase()) ||
        t.sender_email.toLowerCase().includes(ticketSearch.toLowerCase()) ||
        t.assigned_to.toLowerCase().includes(ticketSearch.toLowerCase());
      const matchStatus = ticketStatus === 'All' || t.status === ticketStatus;
      return matchSearch && matchStatus;
    });
  }, [tickets, ticketSearch, ticketStatus]);

  return (
    <div className="space-y-6 pb-12">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-50 max-w-md animate-bounce-short">
          <div
            className={`p-4 rounded-2xl shadow-xl border flex items-start gap-3 backdrop-blur-md ${
              toastMessage.type === 'success'
                ? 'bg-emerald-50/95 border-emerald-200 text-emerald-900'
                : toastMessage.type === 'error'
                ? 'bg-rose-50/95 border-rose-200 text-rose-900'
                : 'bg-sky-50/95 border-sky-200 text-sky-900'
            }`}
          >
            {toastMessage.type === 'success' && <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0 mt-0.5" />}
            {toastMessage.type === 'error' && <AlertTriangle className="w-5 h-5 text-rose-500 shrink-0 mt-0.5" />}
            <div className="space-y-0.5">
              <p className="font-bold text-sm">{toastMessage.title}</p>
              <p className="text-xs leading-relaxed opacity-90">{toastMessage.desc}</p>
            </div>
            <button
              onClick={() => setToastMessage(null)}
              className="text-slate-400 hover:text-slate-600 ml-auto"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Page Header */}
      <div className="bg-white/80 backdrop-blur-md p-6 rounded-3xl border border-rose-150 shadow-sm shadow-rose-100/40 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-800 tracking-tight">
            Hộp Thư &amp; Vé Hỗ Trợ
          </h1>
          <p className="text-slate-500 text-xs sm:text-sm mt-1">
            Trung tâm tiếp nhận yêu cầu và điều phối vé hỗ trợ khách hàng.
          </p>
        </div>

        <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
          <button
            onClick={async () => {
              setShowLocalAiModal(true);
              setLocalAiResult(null);
              try {
                const res = await fetch(`${API_BASE_URL}/api/v1/ai/status`, { cache: 'no-store' });
                if (res.ok) setLocalAiStatus(await res.json());
              } catch {
                setLocalAiStatus(null);
              }
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-700 text-xs sm:text-sm font-bold transition shadow-xs"
            title="Kiểm thử mô hình AI Local (Ollama) chạy hoàn toàn trên máy chủ nội bộ"
          >
            <Cpu className="w-4 h-4" />
            <span>AI Local (Ollama)</span>
          </button>

          <button
            onClick={() => setShowCustomerModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-r from-rose-500 to-pink-500 hover:from-rose-600 hover:to-pink-600 text-white text-xs sm:text-sm font-bold transition shadow-md shadow-rose-200"
            title="Mở cổng gửi email với vai trò Khách hàng thực tế"
          >
            <Send className="w-4 h-4" />
            <span>+ Gửi Email Khách Hàng</span>
          </button>

          <button
            onClick={reloadAll}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-rose-50 border border-rose-200 text-slate-700 text-xs sm:text-sm font-medium transition shadow-xs"
            title="Làm mới dữ liệu từ Database"
          >
            <RefreshCw className={`w-4 h-4 text-rose-500 ${loading ? 'animate-spin' : ''}`} />
            <span>Làm Mới</span>
          </button>
        </div>
      </div>

      {/* KPI Stats Ribbon */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
        <div className="bg-white p-4 rounded-2xl border border-rose-150 shadow-xs flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center font-bold">
            <Mail className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] font-medium text-slate-400">Tổng Thư Tiếp Nhận</p>
            <p className="text-xl font-extrabold text-slate-800">{triageStats.total}</p>
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-rose-150 shadow-xs flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-rose-100/80 text-rose-700 flex items-center justify-center font-bold">
            <AlertCircle className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] font-medium text-slate-400">Sự Cố P1 Khẩn Cấp</p>
            <p className="text-xl font-extrabold text-rose-600">{triageStats.p1Count}</p>
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-rose-150 shadow-xs flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center font-bold">
            <LifeBuoy className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] font-medium text-slate-400">Vé Kỹ Thuật Đang Mở</p>
            <p className="text-xl font-extrabold text-purple-700">{triageStats.openTicketsCount}</p>
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-rose-150 shadow-xs flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold">
            <Clock className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] font-medium text-slate-400">Vé Đang Trong Hạn SLA</p>
            <p className="text-xl font-extrabold text-emerald-700">{slaStats.on_track}</p>
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-rose-150 shadow-xs flex items-center gap-3 col-span-2 sm:col-span-1">
          <div className="w-10 h-10 rounded-xl bg-pink-50 text-pink-600 flex items-center justify-center font-bold">
            <ShieldAlert className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] font-medium text-slate-400">Thư Rác Cách Ly</p>
            <p className="text-xl font-extrabold text-pink-700">{quarantineLogs.length}</p>
          </div>
        </div>
      </div>

      {/* Main Navigation Tabs */}
      <div className="flex border-b border-rose-200/80 gap-2 overflow-x-auto pb-1">
        <button
          onClick={() => setActiveTab('triage')}
          className={`pb-3 px-4 text-xs sm:text-sm font-bold transition flex items-center gap-2 border-b-2 whitespace-nowrap ${
            activeTab === 'triage'
              ? 'border-rose-500 text-rose-600'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <Mail className="w-4 h-4" />
          <span>Hộp Thư &amp; Phân Loại AI ({triageLogs.length})</span>
        </button>

        <button
          onClick={() => setActiveTab('tickets')}
          className={`pb-3 px-4 text-xs sm:text-sm font-bold transition flex items-center gap-2 border-b-2 whitespace-nowrap ${
            activeTab === 'tickets'
              ? 'border-rose-500 text-rose-600'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <LifeBuoy className="w-4 h-4" />
          <span>Vé Hỗ Trợ &amp; SLA ({tickets.length})</span>
        </button>

        <button
          onClick={() => setActiveTab('agents')}
          className={`pb-3 px-4 text-xs sm:text-sm font-bold transition flex items-center gap-2 border-b-2 whitespace-nowrap ${
            activeTab === 'agents'
              ? 'border-rose-500 text-rose-600'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <Users className="w-4 h-4" />
          <span>Đội Ngũ Kỹ Thuật Viên ({agents.length})</span>
        </button>

        <button
          onClick={() => setActiveTab('quarantine')}
          className={`pb-3 px-4 text-xs sm:text-sm font-bold transition flex items-center gap-2 border-b-2 whitespace-nowrap ${
            activeTab === 'quarantine'
              ? 'border-rose-500 text-rose-600'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <ShieldAlert className="w-4 h-4" />
          <span>Kho Cách Ly An Ninh ({quarantineLogs.length})</span>
        </button>
      </div>

      {/* TAB 1: TRIAGE LOGS */}
      {activeTab === 'triage' && (
        <div className="space-y-4">
          {/* Filters Bar */}
          <div className="bg-white p-4 rounded-2xl border border-rose-150 shadow-xs flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[240px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={triageSearch}
                onChange={(e) => setTriageSearch(e.target.value)}
                placeholder="Tìm kiếm theo tiêu đề, người gửi..."
                className="w-full pl-9 pr-4 py-2 rounded-xl bg-slate-50 border border-rose-100 text-xs sm:text-sm text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-rose-300"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={triageCategory}
                onChange={(e) => setTriageCategory(e.target.value)}
                className="px-3 py-2 rounded-xl bg-slate-50 border border-rose-100 text-xs font-semibold text-slate-700 focus:outline-none"
              >
                <option value="All">Phòng ban: Tất cả</option>
                <option value="Technical">Kỹ thuật (Technical)</option>
                <option value="Sales">Kinh doanh (Sales)</option>
                <option value="Finance">Tài chính (Finance)</option>
                <option value="General">Hỏi đáp chung (General)</option>
              </select>

              <select
                value={triagePriority}
                onChange={(e) => setTriagePriority(e.target.value)}
                className="px-3 py-2 rounded-xl bg-slate-50 border border-rose-100 text-xs font-semibold text-slate-700 focus:outline-none"
              >
                <option value="All">Mức ưu tiên: Tất cả</option>
                <option value="P1">P1 - Critical</option>
                <option value="P2">P2 - High</option>
                <option value="P3">P3 - Medium</option>
                <option value="P4">P4 - Low</option>
              </select>

              <select
                value={triageStatusFilter}
                onChange={(e) => setTriageStatusFilter(e.target.value)}
                className="px-3 py-2 rounded-xl bg-slate-50 border border-rose-100 text-xs font-semibold text-slate-700 focus:outline-none"
              >
                <option value="All">Trạng thái: Tất cả</option>
                <option value="PENDING">PENDING (Chờ duyệt)</option>
                <option value="PROCESSED">PROCESSED (Đã xử lý)</option>
              </select>
            </div>
          </div>

          {/* Table */}
          <div className="bg-white rounded-3xl border border-rose-150 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-rose-50/50 border-b border-rose-100 text-slate-600 font-bold uppercase tracking-wider text-[11px]">
                    <th className="py-3.5 px-4">Người Gửi</th>
                    <th className="py-3.5 px-4">Tiêu Đề Thư</th>
                    <th className="py-3.5 px-3">Phòng Ban</th>
                    <th className="py-3.5 px-3">Mức Độ</th>
                    <th className="py-3.5 px-3">Cảm Xúc AI</th>
                    <th className="py-3.5 px-4">Hạn SLA</th>
                    <th className="py-3.5 px-3">Trạng Thái</th>
                    <th className="py-3.5 px-4 text-right">Thao Tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-rose-50">
                  {filteredTriage.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-12 text-center text-slate-400">
                        {loading ? (
                          <div className="flex items-center justify-center gap-2">
                            <RefreshCw className="w-4 h-4 animate-spin text-rose-500" />
                            <span>Đang tải dữ liệu...</span>
                          </div>
                        ) : (
                          'Chưa có dữ liệu phân loại nào phù hợp.'
                        )}
                      </td>
                    </tr>
                  ) : (
                    filteredTriage.map((log) => (
                      <tr
                        key={log.id}
                        className="hover:bg-rose-50/30 transition cursor-pointer"
                        onClick={() => setSelectedMail(log)}
                      >
                        <td className="py-3.5 px-4">
                          <p className="font-bold text-slate-800">{log.sender_name || 'Khách Hàng'}</p>
                          <p className="font-mono text-slate-400 text-[11px] truncate max-w-[160px]">{log.sender_email}</p>
                        </td>

                        <td className="py-3.5 px-4 max-w-xs">
                          <p className="font-semibold text-slate-800 truncate">{log.subject}</p>
                          <p className="text-slate-400 text-[11px] truncate">{log.body_snippet}</p>
                        </td>

                        <td className="py-3.5 px-3">
                          <span
                            className={`px-2.5 py-1 rounded-full font-bold text-[10px] ${
                              log.category === 'Technical'
                                ? 'bg-sky-50 text-sky-700 border border-sky-200'
                                : log.category === 'Sales'
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : log.category === 'Finance'
                                ? 'bg-purple-50 text-purple-700 border border-purple-200'
                                : 'bg-pink-50 text-pink-700 border border-pink-200'
                            }`}
                          >
                            {log.category}
                          </span>
                        </td>

                        <td className="py-3.5 px-3">
                          <span
                            className={`px-2 py-0.5 rounded-md font-bold text-[10px] ${
                              formatPriority(log.priority).includes('P1')
                                ? 'bg-rose-50 text-rose-600 border border-rose-200'
                                : formatPriority(log.priority).includes('P2')
                                ? 'bg-amber-50 text-amber-700 border border-amber-200'
                                : formatPriority(log.priority).includes('P3')
                                ? 'bg-blue-50 text-blue-700 border border-blue-200'
                                : 'bg-slate-100 text-slate-600 border border-slate-200'
                            }`}
                          >
                            {formatPriority(log.priority)}
                          </span>
                        </td>

                        <td className="py-3.5 px-3">
                          <span className="text-slate-600 font-medium">{formatSentimentVi(log.sentiment)}</span>
                        </td>

                        <td className="py-3.5 px-4 font-mono text-[11px] text-slate-500">
                          {formatSlaBadge(log.sla_deadline, log.priority, log.created_at)}
                        </td>

                        <td className="py-3.5 px-3">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              log.status === 'PROCESSED'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {log.status}
                          </span>
                        </td>

                        <td className="py-3.5 px-4 text-right space-x-1" onClick={(e) => e.stopPropagation()}>
                          {log.status === 'PENDING' && (
                            <button
                              onClick={() => handleUpdateTriageStatus(log.id, 'PROCESSED')}
                              className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 font-semibold text-[11px] transition"
                            >
                              Đã Duyệt
                            </button>
                          )}
                          <button
                            onClick={() => setSelectedMail(log)}
                            className="px-2.5 py-1 rounded-lg bg-slate-50 text-slate-600 hover:bg-slate-100 border border-slate-200 font-medium text-[11px] transition"
                          >
                            Xem
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: TICKETS */}
      {activeTab === 'tickets' && (
        <div className="space-y-4">
          {/* Filters Bar */}
          <div className="bg-white p-4 rounded-2xl border border-rose-150 shadow-xs flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[240px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={ticketSearch}
                onChange={(e) => setTicketSearch(e.target.value)}
                placeholder="Tìm kiếm mã vé, tiêu đề, kỹ thuật viên..."
                className="w-full pl-9 pr-4 py-2 rounded-xl bg-slate-50 border border-rose-100 text-xs sm:text-sm text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-rose-300"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={ticketStatus}
                onChange={(e) => setTicketStatus(e.target.value)}
                className="px-3 py-2 rounded-xl bg-slate-50 border border-rose-100 text-xs font-semibold text-slate-700 focus:outline-none"
              >
                <option value="All">Trạng thái: Tất cả</option>
                <option value="OPEN">OPEN (Đang mở)</option>
                <option value="IN_PROGRESS">IN_PROGRESS (Đang xử lý)</option>
                <option value="RESOLVED">RESOLVED (Đã hoàn thành)</option>
              </select>

              <select
                value={ticketPriority}
                onChange={(e) => setTicketPriority(e.target.value)}
                className="px-3 py-2 rounded-xl bg-slate-50 border border-rose-100 text-xs font-semibold text-slate-700 focus:outline-none"
              >
                <option value="All">Mức ưu tiên: Tất cả</option>
                <option value="P1">P1 - Critical</option>
                <option value="P2">P2 - High</option>
                <option value="P3">P3 - Medium</option>
                <option value="P4">P4 - Low</option>
              </select>
            </div>
          </div>

          {/* Table */}
          <div className="bg-white rounded-3xl border border-rose-150 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-rose-50/50 border-b border-rose-100 text-slate-600 font-bold uppercase tracking-wider text-[11px]">
                    <th className="py-3.5 px-4">Mã Vé</th>
                    <th className="py-3.5 px-4">Tiêu Đề Sự Cố</th>
                    <th className="py-3.5 px-3">Mức Độ</th>
                    <th className="py-3.5 px-4">KTV Được Gán</th>
                    <th className="py-3.5 px-4">Hạn Hoàn Tất SLA</th>
                    <th className="py-3.5 px-3">Trạng Thái</th>
                    <th className="py-3.5 px-4 text-right">Thao Tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-rose-50">
                  {filteredTickets.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-12 text-center text-slate-400">
                        {loading ? (
                          <div className="flex items-center justify-center gap-2">
                            <RefreshCw className="w-4 h-4 animate-spin text-rose-500" />
                            <span>Đang tải dữ liệu...</span>
                          </div>
                        ) : (
                          'Chưa có vé hỗ trợ nào trong danh sách.'
                        )}
                      </td>
                    </tr>
                  ) : (
                    filteredTickets.map((t) => (
                      <tr
                        key={t.id}
                        className="hover:bg-rose-50/30 transition cursor-pointer"
                        onClick={() => setSelectedTicket(t)}
                      >
                        <td className="py-3.5 px-4 font-mono font-bold text-rose-600">
                          {t.ticket_code}
                        </td>

                        <td className="py-3.5 px-4 max-w-xs">
                          <p className="font-semibold text-slate-800 truncate">{t.title}</p>
                          <p className="font-mono text-slate-400 text-[11px] truncate">{t.sender_email}</p>
                        </td>

                        <td className="py-3.5 px-3">
                          <span
                            className={`px-2 py-0.5 rounded-md font-bold text-[10px] ${
                              t.priority.includes('P1')
                                ? 'bg-rose-50 text-rose-600 border border-rose-200'
                                : t.priority.includes('P2')
                                ? 'bg-amber-50 text-amber-700 border border-amber-200'
                                : t.priority.includes('P3')
                                ? 'bg-blue-50 text-blue-700 border border-blue-200'
                                : 'bg-slate-100 text-slate-600 border border-slate-200'
                            }`}
                          >
                            {t.priority}
                          </span>
                        </td>

                        <td className="py-3.5 px-4">
                          <p className="font-semibold text-slate-800">{t.assigned_to}</p>
                          <p className="font-mono text-[11px] text-slate-400">{t.agent_email || 'support@enterprise.com'}</p>
                        </td>

                        <td className="py-3.5 px-4 font-mono text-[11px] text-slate-500">
                          {formatSlaBadge(t.first_response_sla || t.sla_due_at)}
                        </td>

                        <td className="py-3.5 px-3">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              t.status === 'RESOLVED'
                                ? 'bg-emerald-100 text-emerald-800'
                                : t.status === 'IN_PROGRESS'
                                ? 'bg-sky-100 text-sky-800'
                                : 'bg-purple-100 text-purple-800'
                            }`}
                          >
                            {t.status}
                          </span>
                        </td>

                        <td className="py-3.5 px-4 text-right space-x-1" onClick={(e) => e.stopPropagation()}>
                          {t.status === 'OPEN' && (
                            <button
                              onClick={() => handleResolveTicket(t.ticket_code)}
                              className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 font-semibold text-[11px] transition"
                            >
                              Đóng Vé
                            </button>
                          )}
                          <button
                            onClick={() => setSelectedTicket(t)}
                            className="px-2.5 py-1 rounded-lg bg-slate-50 text-slate-600 hover:bg-slate-100 border border-slate-200 font-medium text-[11px] transition"
                          >
                            Chi Tiết
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: SUPPORT AGENTS */}
      {activeTab === 'agents' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {agents.map((agent) => (
              <div
                key={agent.id}
                className="bg-white p-5 rounded-2xl border border-rose-150 shadow-xs space-y-3"
              >
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-rose-400 to-pink-400 text-white flex items-center justify-center font-bold text-sm shadow-xs">
                      {agent.name.split(' ').map((n) => n[0]).slice(-2).join('')}
                    </div>
                    <div>
                      <h3 className="font-bold text-slate-800 text-sm">{agent.name}</h3>
                      <p className="font-mono text-[11px] text-slate-400">{agent.email}</p>
                    </div>
                  </div>
                  <span className="text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5 rounded-full">
                    {agent.status}
                  </span>
                </div>

                <div className="pt-2 border-t border-rose-50 space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-500">Phòng ban:</span>
                    <span className="font-semibold text-slate-700">{agent.category}</span>
                  </div>
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-500">Số vé đang phụ trách:</span>
                    <span className="font-bold text-rose-600">{agent.active_tickets_count} vé</span>
                  </div>

                  <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden mt-2">
                    <div
                      className="bg-gradient-to-r from-rose-400 to-pink-500 h-2 rounded-full transition-all duration-300"
                      style={{ width: `${Math.min(agent.active_tickets_count * 25, 100)}%` }}
                    ></div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: QUARANTINE VAULT */}
      {activeTab === 'quarantine' && (
        <div className="space-y-4">
          <div className="bg-slate-900 text-white p-5 rounded-3xl border border-rose-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-rose-400 font-bold text-xs uppercase tracking-wider">
                <ShieldAlert className="w-4 h-4" />
                <span>Kho Cách Ly An Ninh Email Doanh Nghiệp (Quarantine Vault)</span>
              </div>
              <p className="text-slate-400 text-xs mt-1">
                Ngăn chặn và cô lập tự động các email Phishing đánh cắp OTP hoặc mã độc .exe đe dọa an toàn mạng.
              </p>
            </div>
          </div>

          <div className="bg-white rounded-3xl border border-rose-150 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-rose-50/50 border-b border-rose-100 text-slate-600 font-bold uppercase tracking-wider text-[11px]">
                    <th className="py-3.5 px-4">Thời Điểm</th>
                    <th className="py-3.5 px-4">Người Gửi Bị Chặn</th>
                    <th className="py-3.5 px-4">Tiêu Đề Thư Rác</th>
                    <th className="py-3.5 px-4">Sự Kiện An Ninh</th>
                    <th className="py-3.5 px-4">Trạng Thái Lưu Trữ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-rose-50">
                  {quarantineLogs.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-12 text-center text-slate-400">
                        <p className="mb-2">Kho lưu trữ cách ly an ninh hiện không có bản ghi thư rác nào.</p>
                        <button
                          onClick={() => {
                            setCustSubject('CẢNH BÁO: Tài khoản ngân hàng của bạn bị khóa, nhấp vào link để mở khóa');
                            setCustBody('Kính gửi quý khách,\n\nTài khoản của bạn có giao dịch bất thường. Vui lòng mở tệp đính kèm payroll_bonus.exe hoặc truy cập http://vietcombank-fake-login.com để xác minh OTP ngay lập tức.\n\nTrân trọng,\nPhòng Bảo Mật');
                            setCustAttachmentName('payroll_bonus.exe');
                            setCustAttachmentSize(1200000);
                            setCustAttachmentContent('MZ\\x90\\x00\\x03\\x00\\x00\\x00\\x04\\x00\\x00\\x00\\xff\\xff\\x00\\x00... [TROJAN_PAYLOAD_SIMULATED_MALWARE_SIGNATURE_EXE]');
                            setShowCustomerModal(true);
                          }}
                          className="inline-flex items-center gap-1 text-xs text-rose-600 hover:text-rose-700 font-bold underline"
                        >
                          Bấm vào đây để nạp email độc hại mẫu vào trình gửi
                        </button>
                      </td>
                    </tr>
                  ) : (
                    quarantineLogs.map((q) => {
                      const sender = q.sender_email || q.payload?.sender_email || 'unknown@phishing.com';
                      const subj = q.subject || q.payload?.subject || 'Không có tiêu đề';
                      const reason = q.reason || q.event_type || 'QUARANTINE';
                      return (
                        <tr key={q.id} className="hover:bg-rose-50/20">
                          <td className="py-3 px-4 font-mono text-[11px] text-slate-500">
                            {new Date(q.created_at).toLocaleString('vi-VN')}
                          </td>
                          <td className="py-3 px-4">
                            <p className="font-bold text-rose-700">{sender}</p>
                            <p className="font-mono text-[10px] text-slate-400">{q.source || 'email_quarantine_vault'}</p>
                          </td>
                          <td className="py-3 px-4 font-medium text-slate-800">
                            {subj}
                          </td>
                          <td className="py-3 px-4">
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-rose-50 text-rose-700 border border-rose-200">
                              {reason}
                            </span>
                          </td>
                          <td className="py-3 px-4 font-medium text-slate-500">
                            <span className="text-emerald-600 font-semibold">&bull; Đã Cô Lập An Toàn</span>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* DETAIL MODAL: EMAIL TRIAGE */}
      {selectedMail && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-xl w-full p-6 border border-rose-200 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-rose-100 pb-3">
              <div>
                <span className="text-xs font-mono font-semibold text-rose-600 bg-rose-50 px-2 py-0.5 rounded-full border border-rose-200">
                  Bản Ghi Tiếp Nhận #{selectedMail.id}
                </span>
                <h3 className="text-base font-bold text-slate-800 mt-1">{selectedMail.subject}</h3>
              </div>
              <button
                onClick={() => setSelectedMail(null)}
                className="p-1 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="bg-rose-50/40 p-3 rounded-xl border border-rose-100">
                <span className="text-slate-400">Người gửi:</span>
                <p className="font-bold text-slate-800">{selectedMail.sender_name || 'Khách Hàng'}</p>
                <p className="font-mono text-slate-500">{selectedMail.sender_email}</p>
              </div>

              <div className="bg-rose-50/40 p-3 rounded-xl border border-rose-100">
                <span className="text-slate-400">Phòng ban &amp; Mức độ:</span>
                <p className="font-bold text-slate-800">{selectedMail.category}</p>
                <p className="text-rose-600 font-semibold">{formatPriority(selectedMail.priority)}</p>
              </div>

              <div className="bg-rose-50/40 p-3 rounded-xl border border-rose-100 col-span-2">
                <span className="text-slate-400">Cam kết hạn SLA:</span>
                <p className="font-mono font-bold text-emerald-700">
                  {selectedMail.sla_deadline ? new Date(selectedMail.sla_deadline).toLocaleString('vi-VN') : '---'}
                </p>
                <p className="text-slate-500 mt-1">Lý do khẩn cấp: {selectedMail.urgency_reason}</p>
              </div>
            </div>

            <div>
              <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">Nội dung thư:</h4>
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-xs text-slate-700 whitespace-pre-wrap leading-relaxed max-h-40 overflow-y-auto">
                {selectedMail.body_snippet}
              </div>
            </div>

            <div className="pt-2 flex justify-end gap-2">
              {selectedMail.status === 'PENDING' && (
                <button
                  onClick={() => handleUpdateTriageStatus(selectedMail.id, 'PROCESSED')}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold shadow-xs"
                >
                  Duyệt Bản Ghi
                </button>
              )}
              <button
                onClick={() => setSelectedMail(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DETAIL MODAL: TICKET */}
      {selectedTicket && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-xl w-full p-6 border border-rose-200 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-rose-100 pb-3">
              <div>
                <span className="text-xs font-mono font-semibold text-rose-600 bg-rose-50 px-2 py-0.5 rounded-full border border-rose-200">
                  {selectedTicket.ticket_code} &bull; {selectedTicket.priority}
                </span>
                <h3 className="text-base font-bold text-slate-800 mt-1">{selectedTicket.title}</h3>
              </div>
              <button
                onClick={() => setSelectedTicket(null)}
                className="p-1 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="bg-rose-50/40 p-3 rounded-xl border border-rose-100">
                <span className="text-slate-400">Khách hàng liên hệ:</span>
                <p className="font-mono font-bold text-slate-800">{selectedTicket.sender_email}</p>
                <p className="text-slate-500">Phòng ban: {selectedTicket.category}</p>
              </div>

              <div className="bg-rose-50/40 p-3 rounded-xl border border-rose-100">
                <span className="text-slate-400">Kỹ thuật viên &amp; Hòm thư DN:</span>
                <p className="font-bold text-slate-800">{selectedTicket.assigned_to}</p>
                <p className="font-mono text-slate-600 font-semibold">{selectedTicket.agent_email || 'tranngo170770@gmail.com'}</p>
              </div>

              <div className="bg-rose-50/40 p-3 rounded-xl border border-rose-100 col-span-2">
                <span className="text-slate-400">Thời hạn SLA cam kết:</span>
                <p className="font-mono font-bold text-emerald-700">
                  {selectedTicket.first_response_sla ? new Date(selectedTicket.first_response_sla).toLocaleString('vi-VN') : '---'}
                </p>
                <p className="text-slate-500 mt-1">Trạng thái hiện tại: <strong>{selectedTicket.status}</strong></p>
              </div>
            </div>

            <div>
              <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">Mô tả sự cố:</h4>
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-xs text-slate-700 whitespace-pre-wrap leading-relaxed max-h-40 overflow-y-auto">
                {selectedTicket.description}
              </div>
            </div>

            <div className="pt-2 flex justify-end gap-2">
              {selectedTicket.status === 'OPEN' && (
                <button
                  onClick={() => handleResolveTicket(selectedTicket.ticket_code)}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shadow-xs"
                >
                  Hoàn Thành &amp; Đóng Vé
                </button>
              )}
              <button
                onClick={() => setSelectedTicket(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Customer Email Simulation Modal */}
      {showCustomerModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-rose-200 space-y-4 animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between border-b border-rose-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center font-bold shadow-xs">
                  <Send className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-extrabold text-slate-800 text-base">Cổng Gửi Thư Khách Hàng (Customer Portal)</h3>
                  <p className="text-xs text-slate-400">Khách hàng gửi yêu cầu hỗ trợ đến Doanh nghiệp</p>
                </div>
              </div>
              <button
                onClick={() => setShowCustomerModal(false)}
                className="text-slate-400 hover:text-slate-600 p-1.5 rounded-xl hover:bg-slate-100 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Enterprise Mail Routing Badge */}
            <div className="bg-rose-50/70 border border-rose-200/80 rounded-2xl p-3 text-xs text-slate-700 space-y-2">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="font-bold text-rose-800 flex items-center gap-1">
                    <Building className="w-3.5 h-3.5 text-rose-600" />
                    Hòm thư nhận (Doanh nghiệp):
                  </span>
                  <span className="font-mono bg-white px-2 py-0.5 rounded-md border border-rose-200 text-rose-950 font-bold">
                    tranngo170770@gmail.com
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="font-bold text-slate-600 flex items-center gap-1">
                    <Send className="w-3.5 h-3.5 text-slate-500" />
                    Máy chủ SMTP phản hồi:
                  </span>
                  <span className="font-mono bg-white px-2 py-0.5 rounded-md border border-slate-200 text-slate-800 font-semibold">
                    kieutrangg06123@gmail.com
                  </span>
                </div>
              </div>
            </div>

            {/* Quick Test Scenario Pills */}
            <div className="space-y-1.5">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">
                ⚡ Chọn Nhanh Kịch Bản Thực Tế Để AI Tự Động Phân Loại &amp; Xử Lý:
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => {
                    setCustName('Lê Thị Kiều Trang');
                    setCustEmail('trangltk.24it@vku.udn.vn');
                    setCustSubject('[SỰ CỐ KHẨN CẤP] Cổng đăng ký học phần DACS4 VKU bị lỗi 504');
                    setCustBody('Kính gửi ban kỹ thuật, toàn bộ sinh viên không thể truy cập đăng ký môn học, máy chủ báo lỗi 504 Gateway Timeout. Đề nghị can thiệp ngay lập tức!');
                    handleClearFile();
                  }}
                  className="p-2 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-900 font-bold text-left transition flex flex-col gap-0.5"
                >
                  <span>🔴 1. Kỹ Thuật (P1 Khẩn Cấp)</span>
                  <span className="text-[10px] font-normal text-rose-600">Sập cổng 504 ➔ Cấp vé &amp; Giao KTV</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setCustName('Trần Văn Giám Đốc');
                    setCustEmail('trangltk.24it@vku.udn.vn');
                    setCustSubject('[HỎI GIÁ & DEMO] Yêu cầu tư vấn triển khai gói Email Automation Enterprise');
                    setCustBody('Kính gửi phòng kinh doanh, tôi là Trần Văn Giám Đốc từ Tập đoàn Công nghệ ABC (SĐT: +84 905 123 456). Chúng tôi cần báo giá gói phần mềm ngân sách 250 triệu VNĐ.');
                    handleClearFile();
                  }}
                  className="p-2 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 font-bold text-left transition flex flex-col gap-0.5"
                >
                  <span>🟡 2. Bán Hàng (Lead VIP 95đ)</span>
                  <span className="text-[10px] font-normal text-amber-600">Deal 250tr ➔ Bóc tách SĐT &amp; Điểm 95</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setCustName('Công ty CP Phần Mềm VKU');
                    setCustEmail('trangltk.24it@vku.udn.vn');
                    setCustSubject('[GỬI HÓA ĐƠN VAT] Quyết toán chi phí phần mềm HD-2026-001');
                    setCustBody('Kính gửi bộ phận kế toán, Công ty CP Phần Mềm VKU gửi hóa đơn số HD-2026-001: Tiền hàng 10.000.000 đ, thuế VAT 1.000.000 đ, tổng thanh toán là 11.000.000 đ.');
                    setCustAttachmentName('hoa_don_vat_001.pdf');
                    setCustAttachmentSize(145000);
                    setCustAttachmentContent('CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM\nHÓA ĐƠN ĐIỆN TỬ GTGT (VAT)\nSố HĐ: HD-2026-001\nĐơn vị bán: Công ty CP Phần Mềm VKU\nĐơn vị mua: Công ty TNHH Giải Pháp Số\nTiền hàng chưa thuế: 10.000.000 VNĐ\nThuế suất GTGT 10%: 1.000.000 VNĐ\nTổng cộng tiền thanh toán: 11.000.000 VNĐ\nTrạng thái: Khớp số học 100%');
                  }}
                  className="p-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-900 font-bold text-left transition flex flex-col gap-0.5"
                >
                  <span>🟢 3. Hóa Đơn Hợp Lệ</span>
                  <span className="text-[10px] font-normal text-emerald-600">10tr + 1tr = 11tr ➔ VALIDATED</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setCustName('Công ty Thiết Bị An Phát');
                    setCustEmail('trangltk.24it@vku.udn.vn');
                    setCustSubject('[GỬI HÓA ĐƠN VAT] Đối soát chi phí bảo trì hệ thống HD-AUDIT-002');
                    setCustBody('Kính gửi bộ phận kế toán, đơn vị gửi hóa đơn đối soát HD-AUDIT-002: Tiền hàng 10.000.000 đ, thuế VAT 1.000.000 đ, tổng thanh toán là 15.000.000 đ (Đề nghị kiểm toán xác minh số dư lệch 4 triệu).');
                    setCustAttachmentName('hoa_don_doi_soat.pdf');
                    setCustAttachmentSize(189000);
                    setCustAttachmentContent('CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM\nHÓA ĐƠN ĐIỆN TỬ GTGT (VAT)\nSố HĐ: HD-AUDIT-002\nĐơn vị bán: Công ty Thiết Bị An Phát\nĐơn vị mua: Công ty TNHH Giải Pháp Số\nTiền hàng chưa thuế: 10.000.000 VNĐ\nThuế suất GTGT 10%: 1.000.000 VNĐ\nTổng cộng tiền thanh toán ghi: 15.000.000 VNĐ\n(Lệch 4.000.000 VNĐ cần cảnh báo Kế toán trưởng)');
                  }}
                  className="p-2 rounded-xl bg-purple-50 hover:bg-purple-100 border border-purple-200 text-purple-900 font-bold text-left transition flex flex-col gap-0.5"
                >
                  <span>⚠️ 4. Hóa Đơn Lệch Tiền</span>
                  <span className="text-[10px] font-normal text-purple-600">Lệch 4tr ➔ Cảnh báo gian lận KTT</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setCustName('Nguyễn Thị Thảo');
                    setCustEmail('trangltk.24it@vku.udn.vn');
                    setCustSubject('[HỎI THỦ TỤC] Hướng dẫn làm lại thẻ từ và đăng ký gửi xe máy');
                    setCustBody('Kính gửi phòng Hành chính - Tổng hợp, tôi là nhân viên mới muốn xin hướng dẫn thủ tục làm lại thẻ từ ra vào tòa nhà và đăng ký biển số xe tại tầng hầm. Trân trọng cảm ơn!');
                    handleClearFile();
                  }}
                  className="p-2 rounded-xl bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-900 font-bold text-left transition flex flex-col gap-0.5"
                >
                  <span>📋 5. Hành Chính / CSKH (General)</span>
                  <span className="text-[10px] font-normal text-blue-600">Hỏi thủ tục ➔ Sinh vé &amp; Dự thảo duyệt</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setCustName('Hệ Thống An Ninh Ngân Hàng');
                    setCustEmail('security@vietcombannk-update.com');
                    setCustSubject('[CẢNH BÁO BẢO MẬT] Tài khoản bị khóa, yêu cầu xác thực OTP ngay');
                    setCustBody('Kính gửi khách hàng, tài khoản ngân hàng của bạn bị tạm ngưng. Vui lòng cung cấp mã OTP để mở khóa ngay.');
                    handleClearFile();
                  }}
                  className="p-2 rounded-xl bg-red-50 hover:bg-red-100 border border-red-200 text-red-900 font-bold text-left transition flex flex-col gap-0.5"
                >
                  <span>🛑 6. Phishing Lừa Đảo OTP</span>
                  <span className="text-[10px] font-normal text-red-600">Tự động cô lập Kho An Ninh</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setCustName('Kẻ Tấn Công');
                    setCustEmail('phishing_bot@trojan-domain.ru');
                    setCustSubject('[THÔNG BÁO] Chi trả bảng lương và tiền thưởng dự án DACS4 HK1');
                    setCustBody('Chi tiết bảng lương nhân viên và mức thưởng vui lòng mở tệp đính kèm.');
                    setCustAttachmentName('bang_luong_thuong_quy.xlsx.exe');
                    setCustAttachmentSize(524288);
                    setCustAttachmentContent('MZ\\x90\\x00\\x03\\x00\\x00\\x00\\x04\\x00\\x00\\x00\\xff\\xff\\x00\\x00 (PE Windows Executable Binary Trojan)');
                  }}
                  className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 font-bold text-left transition flex flex-col gap-0.5"
                >
                  <span>☣️ 7. Mã Độc Tệp Đính Kèm</span>
                  <span className="text-[10px] font-normal text-slate-600">Tệp .exe ➔ Tự động cách ly</span>
                </button>
              </div>
            </div>

            <form onSubmit={handleSendCustomerEmail} className="space-y-3 text-xs">
              <div className="p-2.5 rounded-2xl border border-indigo-100 bg-indigo-50/60 space-y-1.5">
                <span className="font-bold text-slate-700 block text-[11px]">
                  Chọn AI Engine xử lý toàn bộ quy trình (Ticket, RAG Draft, CRM, Hóa đơn, Email thật):
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setAiEngineMode('gemini_n8n')}
                    className={`p-2 rounded-xl border text-left transition cursor-pointer ${
                      aiEngineMode === 'gemini_n8n'
                        ? 'bg-white border-rose-400 ring-2 ring-rose-200 text-rose-800 font-bold shadow-xs'
                        : 'bg-white/70 border-slate-200 text-slate-600 hover:border-rose-200'
                    }`}
                  >
                    <div className="text-xs">✨ Gemini Cloud (n8n 9 Luồng)</div>
                    <div className="text-[10px] font-normal opacity-80">
                      Mặc định: {n8nHostLabel} + Gemini API
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setAiEngineMode('qwen_self_hosted')}
                    className={`p-2 rounded-xl border text-left transition cursor-pointer ${
                      aiEngineMode === 'qwen_self_hosted'
                        ? 'bg-white border-indigo-500 ring-2 ring-indigo-200 text-indigo-800 font-bold shadow-xs'
                        : 'bg-white/70 border-slate-200 text-slate-600 hover:border-indigo-200'
                    }`}
                  >
                    <div className="text-xs">🧠 Qwen2.5 Self-Hosted (HF ZeroGPU / Ollama)</div>
                    <div className="text-[10px] font-normal opacity-80">Chạy toàn luồng bằng AI nguồn mở tự host</div>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Họ và tên người gửi:</label>
                  <input
                    type="text"
                    required
                    value={custName}
                    onChange={(e) => setCustName(e.target.value)}
                    placeholder="Ví dụ: Lê Thị Kiều Trang"
                    className="w-full px-3 py-2 rounded-xl border border-rose-200 focus:outline-hidden focus:ring-2 focus:ring-rose-400 text-xs text-slate-800"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Email người gửi (Customer):</label>
                  <input
                    type="email"
                    required
                    value={custEmail}
                    onChange={(e) => setCustEmail(e.target.value)}
                    placeholder="trangltk.24it@vku.udn.vn"
                    className="w-full px-3 py-2 rounded-xl border border-rose-200 focus:outline-hidden focus:ring-2 focus:ring-rose-400 text-xs text-slate-800 font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">Hòm thư tiếp nhận Doanh nghiệp (To):</label>
                <div className="p-2 rounded-xl bg-rose-50 border border-rose-200 text-slate-800 font-mono text-xs flex items-center justify-between">
                  <span>tranngo170770@gmail.com</span>
                  <span className="text-[10px] text-rose-700 bg-rose-100 px-2 py-0.5 rounded-full font-bold">Inbound Gateway</span>
                </div>
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">Tiêu đề email (Subject):</label>
                <input
                  type="text"
                  required
                  value={custSubject}
                  onChange={(e) => setCustSubject(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-rose-200 focus:outline-hidden focus:ring-2 focus:ring-rose-400 text-xs font-semibold text-slate-800"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-bold text-slate-700 block">
                    Tệp đính kèm (Mở thư mục máy tính để chọn tệp thật):
                  </label>
                  {custAttachmentName && (
                    <button
                      type="button"
                      onClick={handleClearFile}
                      className="text-[11px] text-rose-500 hover:text-rose-700 font-semibold"
                    >
                      Xóa tệp
                    </button>
                  )}
                </div>
                
                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handleFileSelect}
                  accept=".pdf,.png,.jpg,.jpeg,.txt,.csv,.json,.doc,.docx,.xlsx,.exe"
                  className="hidden"
                />

                {custAttachmentName ? (
                  <div className="flex items-center justify-between p-2.5 rounded-xl border border-rose-300 bg-rose-50/60 text-xs">
                    <div className="flex items-center gap-2 overflow-hidden">
                      <Paperclip className="w-4 h-4 text-rose-600 shrink-0" />
                      <span className="font-semibold text-slate-800 truncate">{custAttachmentName}</span>
                      <span className="text-[10px] text-slate-400 font-mono">({formatFileSize(custAttachmentSize)})</span>
                      <span className="text-[10px] bg-emerald-100 text-emerald-800 font-bold px-1.5 py-0.5 rounded-md">
                        ✓ AI Đã Bóc Tách Nội Dung Tệp
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleClearFile}
                      className="text-slate-400 hover:text-rose-600 p-1 rounded-lg"
                      title="Gỡ bỏ tệp"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full flex items-center justify-center gap-2 p-3 rounded-xl border-2 border-dashed border-rose-200 hover:border-rose-400 bg-rose-50/30 hover:bg-rose-50/60 text-slate-600 text-xs font-semibold transition cursor-pointer"
                  >
                    <Paperclip className="w-4 h-4 text-rose-500" />
                    <span>Bấm vào đây để mở thư mục chọn tệp (.pdf, .png, .jpg, .txt, .exe)</span>
                  </button>
                )}
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">Nội dung thư phản ánh (Email Body):</label>
                <textarea
                  required
                  rows={4}
                  value={custBody}
                  onChange={(e) => setCustBody(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-rose-200 focus:outline-hidden focus:ring-2 focus:ring-rose-400 text-xs text-slate-800 leading-relaxed"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-rose-100">
                <button
                  type="button"
                  onClick={() => setShowCustomerModal(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingCustEmail}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-gradient-to-r from-rose-500 to-pink-500 hover:from-rose-600 hover:to-pink-600 text-white text-xs font-bold shadow-md shadow-rose-200 transition disabled:opacity-60 cursor-pointer"
                >
                  <Send className={`w-3.5 h-3.5 ${isSubmittingCustEmail ? 'animate-pulse' : ''}`} />
                  <span>{isSubmittingCustEmail ? 'AI Đang Xử Lý & Gửi...' : 'Gửi Thư Đến Doanh Nghiệp (tranngo170770@gmail.com)'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* AI Local (Ollama) Testing Modal */}
      {showLocalAiModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-2xl w-full p-6 shadow-2xl border border-indigo-100 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-indigo-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-indigo-100 text-indigo-600 flex items-center justify-center">
                  <Cpu className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-extrabold text-slate-900 text-base">
                    AI Local Engine (Ollama Offline LLM)
                  </h3>
                  <p className="text-xs text-slate-500">
                    Chạy mô hình AI cục bộ trên máy trạm / VPS, kết hợp tri thức RAG nội bộ
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowLocalAiModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {localAiStatus && (
              <div
                className={`p-3 rounded-2xl border text-xs flex flex-wrap items-center justify-between gap-2 ${
                  localAiStatus.local_ollama_available
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-amber-50 border-amber-200 text-amber-800'
                }`}
              >
                <div className="flex items-center gap-2 font-semibold">
                  <span
                    className={`w-2.5 h-2.5 rounded-full ${
                      localAiStatus.local_ollama_available ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'
                    }`}
                  />
                  <span>
                    {localAiStatus.local_ollama_available
                      ? `Ollama Local Đang Hoạt Động (${localAiStatus.default_local_model})`
                      : `Đang chạy trên Cloud Host (${n8nHostLabel} sử dụng Gemini API)`}
                  </span>
                </div>
                <span className="font-mono text-[11px] opacity-80">
                  {localAiStatus.local_endpoint || localAiStatus.cloud_fallback}
                </span>
              </div>
            )}

            <div className="space-y-3 text-xs">
              <div>
                <label className="font-bold text-slate-700 block mb-1">Tiêu đề Email kiểm thử:</label>
                <input
                  type="text"
                  value={localAiSubject}
                  onChange={(e) => setLocalAiSubject(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-hidden focus:ring-2 focus:ring-indigo-400 text-xs text-slate-800"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">Nội dung Email:</label>
                <textarea
                  rows={3}
                  value={localAiBody}
                  onChange={(e) => setLocalAiBody(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-hidden focus:ring-2 focus:ring-indigo-400 text-xs text-slate-800"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={localAiLoading}
                  onClick={async () => {
                    setLocalAiLoading(true);
                    setLocalAiResult(null);
                    try {
                      const res = await fetch(`${API_BASE_URL}/api/v1/ai/process-inbound`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                          sender_name: custName || 'Lê Thị Kiều Trang',
                          sender_email: custEmail || 'trangltk.24it@vku.udn.vn',
                          subject: localAiSubject,
                          body: localAiBody,
                        }),
                      });
                      const data = await res.json();
                      setLocalAiResult(data);
                      if (data?.success) {
                        reloadAll();
                      }
                    } catch (err: any) {
                      setLocalAiResult({ success: false, message: err?.message || 'Lỗi kết nối API' });
                    } finally {
                      setLocalAiLoading(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold transition disabled:opacity-60 cursor-pointer"
                >
                  <Sparkles className={`w-4 h-4 ${localAiLoading ? 'animate-spin' : ''}`} />
                  <span>{localAiLoading ? 'Qwen2.5 Đang Xử Lý Toàn Hệ Thống...' : 'Chạy Toàn Quy Trình Bằng Qwen2.5 / AI Local'}</span>
                </button>
              </div>
            </div>

            {localAiResult && (
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-2.5 text-xs">
                {localAiResult.success ? (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
                      <span className="font-bold text-indigo-700">
                        ✅ Kết quả từ Model: {localAiResult.model}
                      </span>
                      <span className="font-mono text-[11px] bg-indigo-100 text-indigo-700 px-2 py-0.5 rounded">
                        {(localAiResult.duration_ms / 1000).toFixed(2)}s
                      </span>
                    </div>

                    {localAiResult.action === 'QUARANTINED' ? (
                      <div className="bg-rose-50 border border-rose-200 text-rose-800 p-3 rounded-xl font-semibold">
                        🛡️ Đã cô lập vào Kho Cách Ly An Ninh (Quarantine Vault): {localAiResult.reason}
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-2 text-[11px]">
                        <span className="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 font-bold">
                          ✓ Đã ghi Triage &amp; Audit Log
                        </span>
                        {localAiResult.ticket?.ticket_code && (
                          <span className="px-2.5 py-1 rounded-lg bg-sky-100 text-sky-800 font-bold">
                            🎫 Ticket: {localAiResult.ticket.ticket_code}
                          </span>
                        )}
                        {localAiResult.draft?.id && (
                          <a
                            href="/approval"
                            className="px-2.5 py-1 rounded-lg bg-indigo-100 text-indigo-800 font-bold hover:underline"
                          >
                            ✍️ Nháp RAG #{localAiResult.draft.id} (Mở /approval)
                          </a>
                        )}
                        {localAiResult.deal?.deal_name && (
                          <a
                            href="/crm"
                            className="px-2.5 py-1 rounded-lg bg-amber-100 text-amber-800 font-bold hover:underline"
                          >
                            💼 Deal CRM: {localAiResult.deal.deal_name}
                          </a>
                        )}
                        {localAiResult.invoice?.invoice_number && (
                          <a
                            href="/invoices"
                            className="px-2.5 py-1 rounded-lg bg-purple-100 text-purple-800 font-bold hover:underline"
                          >
                            🧾 Hóa đơn: {localAiResult.invoice.invoice_number}
                          </a>
                        )}
                      </div>
                    )}

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      <div className="bg-white p-2 rounded-xl border border-slate-200">
                        <span className="text-[10px] text-slate-400 block">Phòng ban</span>
                        <strong className="text-slate-800">{localAiResult.category_detected || localAiResult.analysis?.category || 'N/A'}</strong>
                      </div>
                      <div className="bg-white p-2 rounded-xl border border-slate-200">
                        <span className="text-[10px] text-slate-400 block">Mức độ ưu tiên</span>
                        <strong className="text-rose-600">{localAiResult.priority_detected || localAiResult.analysis?.priority || 'N/A'}</strong>
                      </div>
                      <div className="bg-white p-2 rounded-xl border border-slate-200">
                        <span className="text-[10px] text-slate-400 block">Cảm xúc / Spam</span>
                        <strong className="text-slate-800">
                          {formatSentimentVi(localAiResult.analysis?.sentiment)} ({localAiResult.analysis?.is_spam ? 'Spam' : 'Sạch'})
                        </strong>
                      </div>
                    </div>
                    {localAiResult.analysis?.suggested_reply && (
                      <div className="bg-white p-3 rounded-xl border border-slate-200">
                        <span className="text-[10px] font-bold text-slate-500 block mb-1">
                          Dự thảo phản hồi AI (đã lưu RAG /approval):
                        </span>
                        <p className="text-slate-700 whitespace-pre-line leading-relaxed">
                          {localAiResult.analysis.suggested_reply}
                        </p>
                      </div>
                    )}
                  </>
                ) : (
                  <p className="text-amber-800 font-medium">{localAiResult.message}</p>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
