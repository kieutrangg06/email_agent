'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { API_BASE_URL } from '../../lib/api';
import {
  CheckCircle2,
  XCircle,
  RefreshCw,
  Edit3,
  Clock,
  AlertTriangle,
  Mail,
  Sparkles,
  Send,
  X,
  FileText,
  UserCheck,
  ChevronDown,
  ChevronUp,
  Inbox,
  ShieldCheck,
  Bot,
  Check,
  Zap,
  Layers,
  History,
} from 'lucide-react';

interface InboundMessage {
  email_id: string | number;
  sent_at: string;
  sender: string;
  subject: string;
  body: string;
}

interface Draft {
  id: number;
  ticket_id?: number;
  ticket_code: string;
  recipient_email: string;
  sender_name?: string;
  original_subject?: string;
  original_body?: string;
  subject?: string;
  proposed_subject: string;
  html_content?: string;
  proposed_body: string;
  confidence_score: number;
  status: string;
  priority?: string;
  ticket_subject?: string;
  sla_due_at?: string;
  first_response_sla?: string;
  knowledge_context?: any[];
  thread_id?: string;
  version?: number;
  superseded_by?: number;
  unreplied_emails_count?: number;
  aggregated_inbound_messages?: InboundMessage[];
  created_at?: string;
  reviewed_at?: string;
  sent_at?: string;
  reviewed_by?: string;
}

interface ApprovalSettings {
  mode: 'HUMAN' | 'AI_FULL';
  debounce_seconds: number;
  confidence_threshold: number;
}

export default function ApprovalPage() {
  const [allDrafts, setAllDrafts] = useState<Draft[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'PENDING_APPROVAL' | 'ALL' | 'SENT' | 'REJECTED' | 'SUPERSEDED'>('PENDING_APPROVAL');
  const [reviewerEmail, setReviewerEmail] = useState('tranngo170770@gmail.com');
  const [actionLoading, setActionLoading] = useState<number | null>(null);
  const [actionMsg, setActionMsg] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);

  // Dual-mode state
  const [aiEngineMode, setAiEngineMode] = useState<'gemini_n8n' | 'qwen_self_hosted'>('gemini_n8n');
  const [rewritingId, setRewritingId] = useState<number | null>(null);
  const [approvalSettings, setApprovalSettings] = useState<ApprovalSettings>({
    mode: 'HUMAN',
    debounce_seconds: 30,
    confidence_threshold: 75,
  });
  const [modeUpdating, setModeUpdating] = useState(false);

  // Editing state
  const [editingDraftId, setEditingDraftId] = useState<number | null>(null);
  const [editSubject, setEditSubject] = useState('');
  const [editBody, setEditBody] = useState('');

  // Expand email details
  const [expandedDrafts, setExpandedDrafts] = useState<Record<number, boolean>>({});

  const fetchSettings = () => {
    fetch(`${API_BASE_URL}/api/v1/drafts/settings/mode`)
      .then((res) => res.json())
      .then((data) => {
        if (data && data.mode) {
          setApprovalSettings({
            mode: data.mode,
            debounce_seconds: data.debounce_seconds || 30,
            confidence_threshold: data.confidence_threshold || 75,
          });
        }
      })
      .catch((err) => console.warn('Could not fetch approval mode:', err));
  };

  const fetchDrafts = () => {
    setLoading(true);
    fetch(`${API_BASE_URL}/api/v1/drafts`)
      .then((res) => {
        if (!res.ok) throw new Error('API request failed');
        return res.json();
      })
      .then((data) => {
        if (Array.isArray(data)) {
          setAllDrafts(data);
        }
        setLoading(false);
      })
      .catch((err) => {
        console.warn('Failed to load drafts:', err);
        setLoading(false);
      });
  };

  useEffect(() => {
    fetchSettings();
    fetchDrafts();
  }, []);

  // Toggle Mode
  const handleToggleMode = async (targetMode: 'HUMAN' | 'AI_FULL') => {
    if (approvalSettings.mode === targetMode) return;
    setModeUpdating(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/drafts/settings/mode`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: targetMode }),
      });
      if (res.ok) {
        const updated = await res.json();
        setApprovalSettings(updated);
        setActionMsg({
          type: 'success',
          text: targetMode === 'AI_FULL'
            ? '⚡ Đã chuyển sang chế độ AI Tự Động: AI sẽ tự động soạn và gửi email qua SMTP ngay khi nhận thư (độ tin cậy ≥ 75%).'
            : '👤 Đã chuyển sang chế độ Duyệt Thủ Công: Mọi thư do AI soạn thảo đều dừng ở hàng chờ duyệt để chuyên viên kiểm tra.',
        });
      }
    } catch (err: any) {
      setActionMsg({ type: 'error', text: `Lỗi đổi chế độ: ${err.message}` });
    } finally {
      setModeUpdating(false);
    }
  };

  // Filter drafts based on active tab
  const displayedDrafts = useMemo(() => {
    if (statusFilter === 'ALL') return allDrafts;
    if (statusFilter === 'SENT') {
      return allDrafts.filter((d) => d.status === 'SENT' || d.status === 'APPROVED_SENT' || d.status === 'AUTO_SENT');
    }
    return allDrafts.filter((d) => d.status === statusFilter);
  }, [allDrafts, statusFilter]);

  // Overall KPI stats
  const stats = useMemo(() => {
    const total = allDrafts.length;
    const pending = allDrafts.filter((d) => d.status === 'PENDING_APPROVAL').length;
    const sent = allDrafts.filter((d) => d.status === 'SENT' || d.status === 'APPROVED_SENT' || d.status === 'AUTO_SENT').length;
    const rejected = allDrafts.filter((d) => d.status === 'REJECTED').length;
    const superseded = allDrafts.filter((d) => d.status === 'SUPERSEDED').length;
    const avgScore = total > 0
      ? (allDrafts.reduce((acc, d) => {
          const raw = Number(d.confidence_score) || 92;
          const normalized = raw <= 1.0 ? raw * 100 : raw;
          return acc + normalized;
        }, 0) / total).toFixed(1)
      : '93.5';
    return { total, pending, sent, rejected, superseded, avgScore };
  }, [allDrafts]);

  // Real-time notification listener via Server-Sent Events (SSE)
  useEffect(() => {
    let eventSource: EventSource | null = null;
    try {
      eventSource = new EventSource(`${API_BASE_URL}/api/v1/events`);
      eventSource.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data);
          if (payload.type === 'APPROVAL_MODE_CHANGED') {
            setApprovalSettings((prev) => ({ ...prev, mode: payload.mode }));
          }
          if (
            payload.event === 'AI_REPLY_DRAFT_GENERATED' ||
            payload.event === 'DRAFT_STATUS_UPDATED' ||
            payload.type === 'DRAFT_SUPERSEDED' ||
            payload.type === 'DRAFT_CREATED' ||
            payload.type === 'DRAFT_AUTO_SENT'
          ) {
            setActionMsg({
              type: 'info',
              text: `🔔 Nhận thông báo thời gian thực: ${
                payload.type === 'DRAFT_SUPERSEDED'
                  ? 'Khách vừa gửi thêm thư trong cuộc hội thoại! Bản nháp đã được gộp và cập nhật v2.'
                  : payload.type === 'DRAFT_AUTO_SENT'
                  ? 'AI vừa tự động chuyển phát email qua SMTP!'
                  : 'Bản thảo đã được cập nhật trạng thái mới'
              }`,
            });
            fetchDrafts();
          }
        } catch {
          // ignore parsing error
        }
      };
      eventSource.onerror = () => {
        eventSource?.close();
      };
    } catch {
      // SSE not available
    }

    return () => {
      eventSource?.close();
    };
  }, []);

  const toggleExpand = (id: number) => {
    setExpandedDrafts((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const startEdit = (draft: Draft) => {
    setEditingDraftId(draft.id);
    setEditSubject(draft.subject || draft.proposed_subject || '');
    setEditBody(draft.html_content || draft.proposed_body || '');
  };

  const cancelEdit = () => {
    setEditingDraftId(null);
    setEditSubject('');
    setEditBody('');
  };

  // Duyệt & Gửi
  const handleApproveAndSend = async (draft: Draft) => {
    if (draft.status === 'SUPERSEDED') {
      setActionMsg({
        type: 'error',
        text: `⚠️ Bản thảo #${draft.id} đã lỗi thời do khách hàng đã gửi thêm email mới. Nút gửi đã khóa để bảo vệ hệ thống.`,
      });
      return;
    }

    setActionLoading(draft.id);
    const finalSubject = editingDraftId === draft.id ? editSubject : (draft.subject || draft.proposed_subject);
    const finalBody = editingDraftId === draft.id ? editBody : (draft.html_content || draft.proposed_body);

    setActionMsg({
      type: 'info',
      text:
        aiEngineMode === 'qwen_self_hosted'
          ? 'Đang gửi email phản hồi trực tiếp qua Backend (AI Local mode)...'
          : 'Đang gửi email phản hồi tới khách hàng qua Gemini (n8n)...',
    });

    try {
      const patchRes = await fetch(`${API_BASE_URL}/api/v1/drafts/${draft.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: 'SENT',
          reviewed_by: reviewerEmail,
          proposed_subject: finalSubject,
          proposed_body: finalBody,
          subject: finalSubject,
          html_content: finalBody,
          trigger_n8n: aiEngineMode === 'gemini_n8n',
          send_direct: aiEngineMode === 'qwen_self_hosted',
          ai_engine: aiEngineMode,
        }),
      });

      const data = await patchRes.json();

      if (patchRes.ok && data.success !== false) {
        setActionMsg({
          type: 'success',
          text: `Bản thảo #${draft.id} (${draft.ticket_code || 'Cuộc hội thoại'}) đã được DUYỆT & GỬI thành công! Email đã gửi tới khách hàng và vé đã chuyển sang RESOLVED.`,
        });
        setEditingDraftId(null);
        fetchDrafts();
      } else {
        throw new Error(data.message || 'Cập nhật trạng thái backend thất bại');
      }
    } catch (err: any) {
      setActionMsg({
        type: 'error',
        text: `❌ Lỗi khi duyệt bản thảo: ${err.message}`,
      });
    } finally {
      setActionLoading(null);
    }
  };

  const handleReject = async (draft: Draft) => {
    setActionLoading(draft.id);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/drafts/${draft.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: 'REJECTED',
          reviewed_by: reviewerEmail,
        }),
      });

      if (res.ok) {
        setActionMsg({
          type: 'info',
          text: `🚫 Bản thảo #${draft.id} (${draft.ticket_code || ''}) đã bị TỪ CHỐI (REJECTED). Không gửi email ra bên ngoài.`,
        });
        fetchDrafts();
      }
    } catch (err: any) {
      setActionMsg({ type: 'error', text: `Lỗi: ${err.message}` });
    } finally {
      setActionLoading(null);
    }
  };

  const handleRewriteWithAi = async (draft: Draft) => {
    setRewritingId(draft.id);
    setActionMsg({
      type: 'info',
      text:
        aiEngineMode === 'qwen_self_hosted'
          ? `Đang dùng AI Local (Ollama) viết lại bản thảo #${draft.id}...`
          : `Đang dùng Gemini viết lại bản thảo #${draft.id}...`,
    });
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/drafts/${draft.id}/rewrite`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ai_engine: aiEngineMode }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setActionMsg({
          type: 'success',
          text: `Đã soạn lại bản thảo #${draft.id} bằng ${aiEngineMode === 'qwen_self_hosted' ? 'AI Local' : 'Gemini'}!`,
        });
        fetchDrafts();
      } else {
        throw new Error(data.message || 'Không thể soạn lại bản thảo');
      }
    } catch (err: any) {
      setActionMsg({ type: 'error', text: `Lỗi AI soạn lại: ${err.message}` });
    } finally {
      setRewritingId(null);
    }
  };

  const handleResend = async (draft: Draft) => {
    setActionLoading(draft.id);
    setActionMsg({
      type: 'info',
      text: `Đang gửi lại email phản hồi tới ${draft.recipient_email || 'khách hàng'}...`,
    });
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/drafts/${draft.id}/resend`, {
        method: 'POST',
      });
      if (res.ok) {
        setActionMsg({
          type: 'success',
          text: `✅ Đã gửi lại email thành công tới ${draft.recipient_email}! Vui lòng kiểm tra hộp thư đến.`,
        });
      } else {
        throw new Error('Gửi lại email thất bại');
      }
    } catch (err: any) {
      setActionMsg({
        type: 'error',
        text: `❌ Lỗi khi gửi lại email: ${err.message}`,
      });
    } finally {
      setActionLoading(null);
    }
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Toast Notification Banner */}
      {actionMsg && (
        <div className="fixed bottom-6 right-6 z-50 max-w-md animate-bounce-short">
          <div
            className={`p-4 rounded-2xl shadow-xl border flex items-start gap-3 backdrop-blur-md ${
              actionMsg.type === 'success'
                ? 'bg-emerald-50/95 border-emerald-200 text-emerald-900'
                : actionMsg.type === 'error'
                ? 'bg-rose-50/95 border-rose-200 text-rose-900'
                : 'bg-sky-50/95 border-sky-200 text-sky-900'
            }`}
          >
            {actionMsg.type === 'success' && <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0 mt-0.5" />}
            {actionMsg.type === 'error' && <AlertTriangle className="w-5 h-5 text-rose-500 shrink-0 mt-0.5" />}
            {actionMsg.type === 'info' && <Sparkles className="w-5 h-5 text-sky-500 shrink-0 mt-0.5" />}
            <div className="space-y-0.5 flex-1">
              <p className="font-bold text-sm">
                {actionMsg.type === 'success' ? 'Thao tác thành công' : actionMsg.type === 'error' ? 'Lỗi hệ thống' : 'Thông báo vận hành'}
              </p>
              <p className="text-xs leading-relaxed opacity-90">{actionMsg.text}</p>
            </div>
            <button
              onClick={() => setActionMsg(null)}
              className="text-slate-400 hover:text-slate-600 ml-auto shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Page Header Card */}
      <div className="bg-white/80 backdrop-blur-md p-6 rounded-3xl border border-rose-150 shadow-sm shadow-rose-100/40 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-800 tracking-tight">
              Phê Duyệt Thư Phản Hồi
            </h1>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-600 border border-rose-200">
              Dual-Mode &amp; Threading
            </span>
          </div>
          <p className="text-slate-500 text-xs sm:text-sm mt-1">
            Kiểm duyệt và tinh chỉnh bản thảo trả lời do AI đề xuất trước khi gửi thư chính thức tới khách hàng.
          </p>
        </div>

        {/* Header Right Actions: Dual-Mode Toggle & Refresh */}
        <div className="flex items-center gap-2.5 flex-wrap">
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setAiEngineMode('gemini_n8n')}
              className={`px-2.5 py-1.5 rounded-lg transition cursor-pointer ${
                aiEngineMode === 'gemini_n8n'
                  ? 'bg-white text-rose-600 shadow-xs'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
              title="Duyệt gửi qua n8n Flow 05 và soạn lại bằng Gemini"
            >
              ✨ Gemini (n8n)
            </button>
            <button
              type="button"
              onClick={() => setAiEngineMode('qwen_self_hosted')}
              className={`px-2.5 py-1.5 rounded-lg transition cursor-pointer ${
                aiEngineMode === 'qwen_self_hosted'
                  ? 'bg-white text-indigo-600 shadow-xs'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
              title="Gửi trực tiếp từ Backend và soạn lại bằng AI Local (Ollama)"
            >
              🧠 AI Local
            </button>
          </div>

          {/* Dual-Mode Segmented Control */}
          <div className="bg-rose-50/80 p-1 rounded-xl border border-rose-200/80 flex items-center gap-1 shadow-xs">
            <button
              onClick={() => handleToggleMode('HUMAN')}
              disabled={modeUpdating}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 ${
                approvalSettings.mode === 'HUMAN'
                  ? 'bg-white text-rose-700 shadow-xs border border-rose-200'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
              title="AI soạn thảo dừng ở hàng chờ duyệt để chuyên viên kiểm tra trước khi gửi"
            >
              <UserCheck className="w-3.5 h-3.5 text-rose-500" />
              <span>Duyệt Thủ Công (Human)</span>
            </button>

            <button
              onClick={() => handleToggleMode('AI_FULL')}
              disabled={modeUpdating}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 ${
                approvalSettings.mode === 'AI_FULL'
                  ? 'bg-gradient-to-r from-rose-500 to-pink-500 text-white shadow-xs'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
              title="AI tự động gửi email qua SMTP ngay khi nhận thư (độ tin cậy ≥ 75%)"
            >
              <Zap className="w-3.5 h-3.5" />
              <span>Tự Động Gửi (AI)</span>
            </button>
          </div>

          <button
            onClick={fetchDrafts}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-rose-50 border border-rose-200 text-slate-700 text-xs sm:text-sm font-medium transition shadow-xs"
            title="Làm mới dữ liệu từ Database"
          >
            <RefreshCw className={`w-4 h-4 text-rose-500 ${loading ? 'animate-spin' : ''}`} />
            <span>Làm Mới</span>
          </button>
        </div>
      </div>

      {/* Mode Status Pill Note */}
      {approvalSettings.mode === 'AI_FULL' && (
        <div className="bg-cyan-50/80 border border-cyan-200 px-4 py-2 rounded-xl text-xs text-cyan-800 flex items-center gap-2">
          <Zap className="w-4 h-4 text-cyan-600 shrink-0" />
          <span>
            <strong>Chế độ AI Tự Động đang bật:</strong> Mọi email gửi đến hệ thống có độ tin cậy ≥ 75% sẽ được AI tự động soạn và chuyển phát ngay qua SMTP mà không cần bấm duyệt.
          </span>
        </div>
      )}

      {/* KPI Stats Ribbon (5 Thẻ Ban Đầu Chuẩn Mực) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
        <div className="bg-white p-4 rounded-2xl border border-rose-150 shadow-xs flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center font-bold">
            <Mail className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] font-medium text-slate-400">Tổng Bản Thảo</p>
            <p className="text-xl font-extrabold text-slate-800">{stats.total}</p>
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-rose-150 shadow-xs flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center font-bold">
            <Clock className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] font-medium text-slate-400">Đang Chờ Duyệt</p>
            <p className="text-xl font-extrabold text-amber-600">{stats.pending}</p>
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-rose-150 shadow-xs flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold">
            <CheckCircle2 className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] font-medium text-slate-400">Đã Duyệt &amp; Gửi</p>
            <p className="text-xl font-extrabold text-emerald-700">{stats.sent}</p>
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-rose-150 shadow-xs flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-rose-100/80 text-rose-700 flex items-center justify-center font-bold">
            <XCircle className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] font-medium text-slate-400">Bị Từ Chối</p>
            <p className="text-xl font-extrabold text-rose-600">{stats.rejected}</p>
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-rose-150 shadow-xs flex items-center gap-3 col-span-2 sm:col-span-1">
          <div className="w-10 h-10 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center font-bold">
            <Sparkles className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] font-medium text-slate-400">Độ Tin Cậy AI</p>
            <p className="text-xl font-extrabold text-purple-700">{stats.avgScore}%</p>
          </div>
        </div>
      </div>

      {/* Navigation Filter Tabs */}
      <div className="flex border-b border-rose-200/80 gap-2 overflow-x-auto pb-1">
        {[
          { key: 'PENDING_APPROVAL', label: `Chờ Duyệt (${stats.pending})`, icon: Clock },
          { key: 'ALL', label: `Tất Cả (${stats.total})`, icon: Inbox },
          { key: 'SENT', label: `Đã Gửi (${stats.sent})`, icon: CheckCircle2 },
          { key: 'SUPERSEDED', label: `Đã Thay Thế (${stats.superseded})`, icon: History },
          { key: 'REJECTED', label: `Từ Chối (${stats.rejected})`, icon: XCircle },
        ].map((tab) => {
          const isActive = statusFilter === tab.key;
          const Icon = tab.icon;

          return (
            <button
              key={tab.key}
              onClick={() => setStatusFilter(tab.key as any)}
              className={`pb-3 px-4 text-xs sm:text-sm font-bold transition flex items-center gap-2 border-b-2 whitespace-nowrap ${
                isActive
                  ? 'border-rose-500 text-rose-600'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Drafts List Container */}
      {loading ? (
        <div className="py-20 text-center bg-white rounded-3xl border border-rose-150 shadow-xs">
          <div className="flex items-center justify-center gap-2 text-rose-500">
            <RefreshCw className="w-5 h-5 animate-spin" />
            <span className="text-sm font-medium">Đang tải danh sách bản thảo từ PostgreSQL...</span>
          </div>
        </div>
      ) : displayedDrafts.length === 0 ? (
        <div className="py-20 text-center bg-white rounded-3xl border border-rose-150 shadow-xs p-8">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-rose-50 text-rose-500 flex items-center justify-center mb-3">
            <Inbox className="w-7 h-7" />
          </div>
          <p className="text-slate-700 text-base font-bold">
            {statusFilter === 'PENDING_APPROVAL' && 'Không có bản thảo nào đang chờ duyệt'}
            {statusFilter === 'SENT' && 'Chưa có bản thảo nào đã gửi'}
            {statusFilter === 'REJECTED' && 'Chưa có bản thảo nào bị từ chối'}
            {statusFilter === 'SUPERSEDED' && 'Không có bản thảo nào bị thay thế'}
            {statusFilter === 'ALL' && 'Không có bản thảo nào trong hệ thống'}
          </p>
          <p className="text-slate-400 text-xs sm:text-sm mt-1 max-w-md mx-auto">
            {statusFilter === 'PENDING_APPROVAL'
              ? 'Khi có vé sự cố mới được tiếp nhận, bản thảo phản hồi do AI gợi ý sẽ tự động xuất hiện tại đây để chuyên viên rà soát.'
              : statusFilter === 'SENT'
              ? 'Các email đã được duyệt và chuyển phát thành công qua SMTP sẽ được lưu trữ tại đây.'
              : statusFilter === 'REJECTED'
              ? 'Các bản thảo bị từ chối không gửi ra bên ngoài sẽ hiển thị tại đây.'
              : statusFilter === 'SUPERSEDED'
              ? 'Các bản thảo đã bị thay thế bởi email mới hơn trong cùng một cuộc trò chuyện để tránh gửi nhầm bản cũ.'
              : 'Toàn bộ danh sách bản thảo trong cơ sở dữ liệu.'}
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {displayedDrafts.map((draft) => {
            const isEditing = editingDraftId === draft.id;
            const isExpanded = expandedDrafts[draft.id] || false;
            const subjectToShow = isEditing ? editSubject : (draft.subject || draft.proposed_subject);
            const bodyToShow = isEditing ? editBody : (draft.html_content || draft.proposed_body);
            const isSuperseded = draft.status === 'SUPERSEDED';
            const isAutoSent = draft.status === 'AUTO_SENT';
            const unrepliedCount = Number(draft.unreplied_emails_count) || 1;
            const inboundList = Array.isArray(draft.aggregated_inbound_messages) ? draft.aggregated_inbound_messages : [];

            return (
              <div
                key={draft.id}
                className={`bg-white rounded-3xl border border-rose-150 shadow-sm shadow-rose-100/20 overflow-hidden transition hover:shadow-md hover:border-rose-200 ${
                  isSuperseded ? 'opacity-75 bg-slate-50/50' : ''
                }`}
              >
                {/* Card Header (Giữ nguyên cấu trúc ban đầu) */}
                <div className="p-5 bg-rose-50/40 border-b border-rose-100 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <span className="font-mono text-xs font-bold px-2.5 py-1 bg-white text-rose-700 border border-rose-200 rounded-lg shadow-xs">
                      {draft.ticket_code || `DRAFT-#${draft.id}`}
                    </span>

                    {/* Version Badge */}
                    <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                      Version {draft.version || 1}
                    </span>

                    {/* Multi-email Aggregated Badge nếu có gộp thư */}
                    {unrepliedCount > 1 && (
                      <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 flex items-center gap-1">
                        <Layers className="w-3 h-3" />
                        <span>Đã gộp {unrepliedCount} thư</span>
                      </span>
                    )}

                    {draft.priority && (
                      <span
                        className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
                          draft.priority.includes('P1')
                            ? 'bg-rose-50 text-rose-700 border border-rose-200'
                            : draft.priority.includes('P2')
                            ? 'bg-amber-50 text-amber-700 border border-amber-200'
                            : 'bg-sky-50 text-sky-700 border border-sky-200'
                        }`}
                      >
                        {draft.priority}
                      </span>
                    )}

                    <span
                      className={`text-[11px] px-2.5 py-0.5 rounded-full font-bold ${
                        draft.status === 'PENDING_APPROVAL'
                          ? 'bg-amber-50 text-amber-700 border border-amber-200 animate-pulse'
                          : draft.status === 'AUTO_SENT'
                          ? 'bg-cyan-50 text-cyan-700 border border-cyan-200'
                          : draft.status === 'SENT' || draft.status === 'APPROVED_SENT'
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : draft.status === 'SUPERSEDED'
                          ? 'bg-slate-200 text-slate-700 border border-slate-300'
                          : 'bg-rose-50 text-rose-700 border border-rose-200'
                      }`}
                    >
                      {draft.status === 'PENDING_APPROVAL'
                        ? 'CHỜ DUYỆT'
                        : draft.status === 'AUTO_SENT'
                        ? 'AI ĐÃ GỬI'
                        : draft.status === 'SENT' || draft.status === 'APPROVED_SENT'
                        ? 'ĐÃ GỬI'
                        : draft.status === 'SUPERSEDED'
                        ? 'ĐÃ THAY THẾ'
                        : 'TỪ CHỐI'}
                    </span>
                  </div>

                  <div className="flex items-center gap-4 text-xs text-slate-500 flex-wrap">
                    <div className="flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-purple-600" />
                      <span>
                        Độ tin cậy AI:{' '}
                        <strong className="text-purple-700 font-bold font-mono">
                          {(() => {
                            const raw = Number(draft.confidence_score);
                            if (isNaN(raw) || raw === 0) return '92.0%';
                            const normalized = raw <= 1.0 ? raw * 100 : raw;
                            return `${normalized.toFixed(1)}%`;
                          })()}
                        </strong>
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <Mail className="w-3.5 h-3.5 text-rose-500" />
                      <span>
                        Người nhận (Khách hàng):{' '}
                        <strong className="text-slate-800 font-mono font-bold">{draft.recipient_email}</strong>
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span className="text-slate-400">Hòm thư tiếp nhận DN:</span>
                      <strong className="text-rose-700 font-mono bg-rose-50 px-2 py-0.5 rounded border border-rose-200">tranngo170770@gmail.com</strong>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <Send className="w-3.5 h-3.5 text-indigo-500" />
                      <span className="text-slate-400">SMTP Phản hồi:</span>
                      <strong className="text-indigo-700 font-mono bg-indigo-50 px-2 py-0.5 rounded border border-indigo-200">kieutrangg06123@gmail.com</strong>
                    </div>

                    {(draft.sla_due_at || draft.first_response_sla) && (
                      <div className="flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 text-amber-500" />
                        <span className="text-slate-400">Cam kết hạn SLA:</span>
                        <strong className="text-amber-800 font-mono bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                          {new Date(draft.sla_due_at || draft.first_response_sla!).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })} {new Date(draft.sla_due_at || draft.first_response_sla!).toLocaleDateString('vi-VN')}
                        </strong>
                      </div>
                    )}
                  </div>
                </div>

                {/* Card Body */}
                <div className="p-6 space-y-5">
                  {/* Customer Inquiry Snapshot */}
                  {(draft.original_subject || draft.original_body || inboundList.length > 0) && (
                    <div className="bg-slate-50/80 rounded-2xl p-4 border border-slate-200/80 text-xs space-y-2">
                      <div className="flex items-center justify-between text-slate-600">
                        <span className="font-bold text-slate-800 flex items-center gap-1.5">
                          <Mail className="w-3.5 h-3.5 text-rose-500" />
                          Email gốc từ khách hàng ({draft.sender_name || draft.recipient_email})
                          {inboundList.length > 1 && ` [${inboundList.length} thư trong hội thoại]`}:
                        </span>
                        <button
                          onClick={() => toggleExpand(draft.id)}
                          className="text-rose-600 hover:text-rose-700 font-bold flex items-center gap-1 text-xs"
                        >
                          {isExpanded ? (
                            <>
                              <span>Thu gọn</span>
                              <ChevronUp className="w-3.5 h-3.5" />
                            </>
                          ) : (
                            <>
                              <span>Xem nội dung gốc</span>
                              <ChevronDown className="w-3.5 h-3.5" />
                            </>
                          )}
                        </button>
                      </div>

                      <div className="text-slate-700 font-medium">
                        <strong className="text-slate-900">Tiêu đề:</strong> {draft.original_subject || draft.subject}
                      </div>

                      {isExpanded && (
                        <div className="space-y-2 mt-2">
                          {inboundList.length > 1 ? (
                            inboundList.map((msg, i) => (
                              <div key={i} className="p-3 bg-white rounded-xl border border-slate-200 space-y-1">
                                <div className="flex items-center justify-between text-[11px] text-slate-400">
                                  <strong className="text-indigo-700">Thư #{i + 1} ({msg.sender || draft.recipient_email})</strong>
                                  <span>{msg.sent_at ? new Date(msg.sent_at).toLocaleTimeString('vi-VN') : ''}</span>
                                </div>
                                <p className="text-slate-700 font-medium">{msg.subject}</p>
                                <p className="text-slate-600 whitespace-pre-wrap leading-relaxed">{msg.body}</p>
                              </div>
                            ))
                          ) : (
                            <div className="text-slate-600 p-3 bg-white rounded-xl border border-slate-200 whitespace-pre-wrap leading-relaxed shadow-inner">
                              {draft.original_body || 'Không có nội dung chi tiết.'}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Draft Content / Edit Form */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-slate-600 tracking-wide uppercase flex items-center gap-1.5">
                        <FileText className="w-3.5 h-3.5 text-rose-500" />
                        Tiêu đề thư phản hồi
                      </label>
                      {!isEditing && draft.status === 'PENDING_APPROVAL' && (
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            disabled={rewritingId === draft.id}
                            onClick={() => handleRewriteWithAi(draft)}
                            className="text-xs text-indigo-600 hover:text-indigo-700 flex items-center gap-1 font-bold disabled:opacity-50 cursor-pointer"
                            title={`Nhờ ${aiEngineMode === 'qwen_self_hosted' ? 'AI Local' : 'Gemini'} viết lại nội dung`}
                          >
                            <Bot className="w-3.5 h-3.5" />
                            <span>
                              {rewritingId === draft.id
                                ? 'Đang soạn lại...'
                                : aiEngineMode === 'qwen_self_hosted'
                                ? 'AI Local Soạn Lại'
                                : 'Gemini Soạn Lại'}
                            </span>
                          </button>
                          <button
                            onClick={() => startEdit(draft)}
                            className="text-xs text-rose-600 hover:text-rose-700 flex items-center gap-1 font-bold cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>Chỉnh sửa nội dung</span>
                          </button>
                        </div>
                      )}
                    </div>

                    {isEditing ? (
                      <input
                        type="text"
                        value={editSubject}
                        onChange={(e) => setEditSubject(e.target.value)}
                        className="w-full bg-white border border-rose-300 rounded-xl px-4 py-2.5 text-sm text-slate-800 font-medium focus:outline-none focus:ring-2 focus:ring-rose-200"
                      />
                    ) : (
                      <div className="text-sm font-bold text-slate-800 bg-slate-50/70 p-3.5 rounded-xl border border-slate-200/80">
                        {subjectToShow}
                      </div>
                    )}

                    <div className="flex items-center justify-between pt-2">
                      <label className="text-xs font-bold text-slate-600 tracking-wide uppercase flex items-center gap-1.5">
                        <Bot className="w-3.5 h-3.5 text-rose-500" />
                        Nội dung thư phản hồi (AI RAG Template HTML)
                      </label>
                    </div>

                    {/* RENDER HTML ĐẸP MẮT (CHỐNG LỖI RAW HTML) */}
                    {isEditing ? (
                      <textarea
                        rows={10}
                        value={editBody}
                        onChange={(e) => setEditBody(e.target.value)}
                        className="w-full bg-white border border-rose-300 rounded-xl p-4 font-mono text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-rose-200 leading-relaxed"
                      />
                    ) : (
                      <div
                        className="bg-slate-50/60 p-5 rounded-2xl border border-slate-200 text-xs sm:text-sm text-slate-700 leading-relaxed max-h-96 overflow-y-auto"
                        dangerouslySetInnerHTML={{ __html: bodyToShow }}
                      />
                    )}
                  </div>

                  {/* Edit Actions */}
                  {isEditing && (
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        onClick={() => setEditingDraftId(null)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Lưu tạm trên màn hình</span>
                      </button>
                      <button
                        onClick={cancelEdit}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-rose-50 border border-rose-200 text-rose-600 text-xs font-semibold transition"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Hủy bỏ</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Card Footer / Dispatch Buttons */}
                <div className="p-5 bg-rose-50/30 border-t border-rose-100 flex flex-wrap items-center justify-between gap-4">
                  <div className="text-xs text-slate-500 font-medium">
                    Tạo lúc: {draft.created_at ? new Date(draft.created_at).toLocaleString('vi-VN') : 'Vừa xong'}
                    {draft.reviewed_by && (
                      <span className="text-slate-700 font-semibold ml-2">
                        • Duyệt bởi: {draft.reviewed_by}
                      </span>
                    )}
                    {isSuperseded && draft.superseded_by && (
                      <span className="text-amber-700 font-semibold ml-2">
                        • Thay thế bởi bản nháp #{draft.superseded_by}
                      </span>
                    )}
                  </div>

                  {draft.status === 'PENDING_APPROVAL' && (
                    <div className="flex items-center gap-3">
                      <button
                        disabled={actionLoading === draft.id}
                        onClick={() => handleReject(draft)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 bg-white hover:bg-rose-50 border border-rose-200 text-rose-600 text-xs font-bold rounded-xl transition shadow-xs disabled:opacity-50"
                      >
                        <XCircle className="w-4 h-4 text-rose-500" />
                        <span>Từ chối</span>
                      </button>
                      <button
                        disabled={actionLoading === draft.id}
                        onClick={() => handleApproveAndSend(draft)}
                        className="inline-flex items-center gap-2 px-5 py-2.5 bg-gradient-to-r from-rose-500 to-pink-500 hover:from-rose-600 hover:to-pink-600 text-white text-xs sm:text-sm font-bold rounded-xl shadow-md shadow-rose-200 transition disabled:opacity-50"
                      >
                        {actionLoading === draft.id ? (
                          <>
                            <RefreshCw className="w-4 h-4 animate-spin text-white" />
                            <span>Đang phân phối...</span>
                          </>
                        ) : (
                          <>
                            <Send className="w-4 h-4 text-white" />
                            <span>Duyệt &amp; Gửi Email</span>
                          </>
                        )}
                      </button>
                    </div>
                  )}

                  {isSuperseded && (
                    <span className="text-xs font-bold text-slate-500 bg-slate-100 px-3 py-1.5 rounded-xl border border-slate-200">
                      Đã khóa gửi vì bản thảo đã có phiên bản mới hơn
                    </span>
                  )}

                  {(draft.status === 'SENT' || draft.status === 'APPROVED_SENT') && (
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-bold rounded-xl shadow-xs">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                        <span>Đã gửi qua SMTP</span>
                      </span>
                      <button
                        disabled={actionLoading === draft.id}
                        onClick={() => handleResend(draft)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-emerald-50 border border-emerald-300 text-emerald-700 text-xs font-semibold rounded-xl transition shadow-xs disabled:opacity-50"
                        title="Gửi lại email phản hồi tới khách hàng"
                      >
                        {actionLoading === draft.id ? (
                          <RefreshCw className="w-3.5 h-3.5 animate-spin text-emerald-600" />
                        ) : (
                          <Send className="w-3.5 h-3.5 text-emerald-600" />
                        )}
                        <span>Gửi lại Email</span>
                      </button>
                    </div>
                  )}

                  {isAutoSent && (
                    <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-cyan-50 text-cyan-700 border border-cyan-200 text-xs font-bold rounded-xl shadow-xs">
                      <Bot className="w-4 h-4 text-cyan-600" />
                      <span>AI đã tự động gửi qua SMTP</span>
                    </span>
                  )}

                  {draft.status === 'REJECTED' && (
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-rose-50 text-rose-700 border border-rose-200 text-xs font-bold rounded-xl shadow-xs">
                        <XCircle className="w-4 h-4 text-rose-600" />
                        <span>Đã từ chối (Không gửi)</span>
                      </span>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
