'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { API_BASE_URL } from '../../lib/api';
import {
  Megaphone,
  Layers,
  Variable,
  ShieldCheck,
  ShieldAlert,
  Sparkles,
  CheckCircle2,
  XCircle,
  Send,
  Eye,
  Plus,
  RefreshCw,
  Clock,
  Zap,
  Trash2,
  Edit3,
  Mail,
  Star,
  Wand2,
  Lock,
  LogIn,
  X,
} from 'lucide-react';

interface DynamicField {
  id: number;
  field_key: string;
  label: string;
  description: string;
  source_type: string;
  source_column: string;
  fallback_value: string;
  is_required: boolean;
}

interface MarketingTemplate {
  id: number;
  name: string;
  channel: 'EMAIL';
  campaign_type: string;
  subject_template: string | null;
  body_template: string;
  used_fields: string[];
  brand_color?: string | null;
  logo_url?: string | null;
  company_name?: string | null;
  is_default?: boolean;
  status: 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED';
  ai_score: number | null;
  ai_content_score: number | null;
  ai_timing_score: number | null;
  ai_audience_score: number | null;
  ai_evaluation_notes: string | null;
  guardrail_passed: boolean;
  guardrail_issues: string[];
  approved_by: string | null;
  approved_at: string | null;
  rejection_reason: string | null;
  created_by: string | null;
  updated_at: string;
}

interface MarketingCampaign {
  id: number;
  name: string;
  campaign_type: string;
  channel: string;
  template_id: number;
  template_name?: string;
  template_status?: string;
  template_ai_score?: number;
  template_is_default?: boolean;
  target_segment: string;
  scheduled_at: string;
  param1_value: string;
  param2_value: string;
  custom_params?: Record<string, string>;
  status: string;
  ai_readiness_score: number | null;
  ai_readiness_notes: string | null;
  total_recipients: number;
  sent_count: number;
  blocked_count: number;
  triggered_by: string;
  last_executed_at: string | null;
}

interface DispatchLog {
  id: number;
  campaign_id: number;
  campaign_name?: string;
  template_name?: string;
  customer_name: string;
  recipient_contact: string;
  channel: string;
  rendered_subject: string;
  rendered_body: string;
  guardrail_status: 'PASSED' | 'BLOCKED';
  guardrail_reason: string;
  delivery_status: string;
  triggered_by: string;
  created_at: string;
}

interface GuardrailRule {
  id: number;
  rule_code: string;
  rule_name: string;
  rule_type: string;
  pattern_value: string;
  channel_scope: string;
  severity: string;
  description: string;
  is_active: boolean;
}

const CAMPAIGN_TYPE_LABELS: Record<string, string> = {
  TET_NGUYEN_DAN: 'Tết Nguyên Đán',
  NEW_YEAR: 'Tết Dương Lịch (1/1)',
  THAN_TAI_10_1: 'Ngày Vía Thần Tài (10/1 ÂL)',
  VALENTINE_14_2: 'Lễ Tình Nhân (14/2)',
  WOMENS_DAY_8_3: 'Quốc Tế Phụ Nữ (8/3)',
  HUNG_VUONG: 'Giỗ Tổ Hùng Vương (10/3 ÂL)',
  REUNIFICATION_30_4: 'Giải Phóng Miền Nam (30/4)',
  LABOR_DAY_1_5: 'Quốc Tế Lao Động (1/5)',
  CHILDRENS_DAY_1_6: 'Quốc Tế Thiếu Nhi (1/6)',
  MID_AUTUMN: 'Tết Trung Thu',
  DOANH_NHAN_13_10: 'Ngày Doanh Nhân VN (13/10)',
  VN_WOMENS_DAY_20_10: 'Phụ Nữ Việt Nam (20/10)',
  TEACHERS_DAY_20_11: 'Nhà Giáo Việt Nam (20/11)',
  CHRISTMAS: 'Giáng Sinh (25/12)',
  HEALTH_CARE: 'Chăm Sóc Sức Khỏe',
  FOLLOW_UP: 'Chăm Sóc Báo Giá',
  PROMOTION: 'Ưu Đãi / Khuyến Mãi',
  TICKET_ACK: 'Hệ Thống: Xác Nhận Ticket',
  TICKET_ALERT: 'Hệ Thống: Cảnh Báo P1/Ticket',
  TICKET_REPLY: 'Hệ Thống: Trả Lời Kỹ Thuật',
  SALES_LEAD: 'Hệ Thống: Cảnh Báo Lead VIP',
  INVOICE_ALERT: 'Hệ Thống: Đối Soát Hóa Đơn',
  EXEC_DIGEST: 'Hệ Thống: Báo Cáo 24H',
};

const HOLIDAY_CAMPAIGN_TYPES = [
  'TET_NGUYEN_DAN',
  'NEW_YEAR',
  'THAN_TAI_10_1',
  'VALENTINE_14_2',
  'WOMENS_DAY_8_3',
  'HUNG_VUONG',
  'REUNIFICATION_30_4',
  'LABOR_DAY_1_5',
  'CHILDRENS_DAY_1_6',
  'MID_AUTUMN',
  'DOANH_NHAN_13_10',
  'VN_WOMENS_DAY_20_10',
  'TEACHERS_DAY_20_11',
  'CHRISTMAS',
  'HEALTH_CARE',
  'FOLLOW_UP',
  'PROMOTION',
];

const SEGMENT_OPTIONS = [
  { value: 'ALL', label: 'Tất cả khách hàng CRM' },
  { value: 'VIP_80', label: 'Khách VIP tiềm năng (>= 80 điểm)' },
  { value: 'GENDER_MALE', label: 'Khách hàng Nam (Danh xưng Anh)' },
  { value: 'GENDER_FEMALE', label: 'Khách hàng Nữ (Danh xưng Chị)' },
  { value: 'UNDER_30', label: 'Khách hàng trẻ (Dưới 30 tuổi)' },
  { value: 'OVER_30', label: 'Khách hàng từ 30 tuổi trở lên' },
  { value: 'HEALTH_CARE_BIRTHDAY', label: 'Khách có ngày sinh (Chăm sóc định kỳ)' },
];

const SEGMENT_LABELS: Record<string, string> = Object.fromEntries(
  SEGMENT_OPTIONS.map((o) => [o.value, o.label]),
);

export default function CampaignsPage() {
  const [activeTab, setActiveTab] = useState<'templates' | 'fields' | 'campaigns' | 'logs' | 'rules'>('templates');
  const [templates, setTemplates] = useState<MarketingTemplate[]>([]);
  const [dynamicFields, setDynamicFields] = useState<DynamicField[]>([]);
  const [campaigns, setCampaigns] = useState<MarketingCampaign[]>([]);
  const [dispatchLogs, setDispatchLogs] = useState<DispatchLog[]>([]);
  const [guardrailRules, setGuardrailRules] = useState<GuardrailRule[]>([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<string | null>(null);

  // Admin Auth State
  const [authUser, setAuthUser] = useState<{ email?: string; full_name?: string; role?: string } | null>(null);

  // New Guardrail Rule State
  const [newRuleName, setNewRuleName] = useState('');
  const [newRuleType, setNewRuleType] = useState('FORBIDDEN_REGEX');
  const [newRulePattern, setNewRulePattern] = useState('');
  const [newRuleDesc, setNewRuleDesc] = useState('');

  // Filters
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');

  // Template Modal State
  const [showTplModal, setShowTplModal] = useState(false);
  const [editingTplId, setEditingTplId] = useState<number | null>(null);
  const [tplName, setTplName] = useState('');
  const [tplType, setTplType] = useState('CHRISTMAS');
  const [tplSubject, setTplSubject] = useState('');
  const [tplBody, setTplBody] = useState('');
  const [tplGoal, setTplGoal] = useState('');
  const [tplBrandColor, setTplBrandColor] = useState('#2563eb');
  const [tplLogoUrl, setTplLogoUrl] = useState('');
  const [tplCompanyName, setTplCompanyName] = useState('VKU Enterprise');
  const [aiImproveNotice, setAiImproveNotice] = useState<string | null>(null);
  const [isSuggesting, setIsSuggesting] = useState(false);
  const [isSavingTpl, setIsSavingTpl] = useState(false);
  const [liveGuardrail, setLiveGuardrail] = useState<{ passed: boolean; issues: string[] } | null>(null);

  const getCurrentLocalDateTimeInput = () => {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`;
  };

  // Context for Admin AI Scoring (timing + audience)
  const [scoreSegment, setScoreSegment] = useState('VIP_80');
  const [aiEngineMode, setAiEngineMode] = useState<'gemini_n8n' | 'qwen_self_hosted'>('gemini_n8n');
  const [scoreScheduledAt, setScoreScheduledAt] = useState(() => getCurrentLocalDateTimeInput());

  // New Dynamic Field State
  const [newFieldKey, setNewFieldKey] = useState('');
  const [newFieldLabel, setNewFieldLabel] = useState('');
  const [newFieldSource, setNewFieldSource] = useState('CAMPAIGN_PARAM');
  const [newFieldFallback, setNewFieldFallback] = useState('');

  // New Campaign State
  const [campName, setCampName] = useState('');
  const [campOccasion, setCampOccasion] = useState('ALL');
  const [campTemplateId, setCampTemplateId] = useState<number | ''>('');
  const [campSegment, setCampSegment] = useState('ALL');
  const [campParam1, setCampParam1] = useState('Ưu đãi 15% khách hàng thân thiết');
  const [campParam2, setCampParam2] = useState('31/12/2026');
  const [campCustomParams, setCampCustomParams] = useState<Record<string, string>>({});
  const [campSchedule, setCampSchedule] = useState(() => getCurrentLocalDateTimeInput());
  const [isCreatingCamp, setIsCreatingCamp] = useState(false);

  // Preview Modal State
  const [previewModalData, setPreviewModalData] = useState<any | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 5000);
  };

  const getAuthHeaders = (json = false): Record<string, string> => {
    const headers: Record<string, string> = {};
    if (json) headers['Content-Type'] = 'application/json';
    if (typeof window !== 'undefined') {
      const token = localStorage.getItem('auth_token') || localStorage.getItem('token');
      if (token) headers['Authorization'] = `Bearer ${token}`;
    }
    return headers;
  };

  const readAuthUser = () => {
    if (typeof window === 'undefined') return;
    const token = localStorage.getItem('auth_token') || localStorage.getItem('token');
    const userStr = localStorage.getItem('user');
    if (token && token.split('.').length === 3 && userStr) {
      try {
        setAuthUser(JSON.parse(userStr));
      } catch {
        setAuthUser({ email: 'admin@enterprise.vn', role: 'ADMIN' });
      }
    } else if (token && token.split('.').length === 3) {
      setAuthUser({ email: 'admin@enterprise.vn', role: 'ADMIN' });
    } else {
      if (token) {
        localStorage.removeItem('auth_token');
        localStorage.removeItem('token');
        localStorage.removeItem('user');
      }
      setAuthUser(null);
    }
  };

  const handleApiError = async (res: Response, fallbackMsg: string) => {
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) {
      if (typeof window !== 'undefined') {
        localStorage.removeItem('auth_token');
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        window.dispatchEvent(new Event('auth-changed'));
      }
      setAuthUser(null);
      showToast(data.message || 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Vui lòng bấm Đăng Nhập Admin tại /login!');
      return;
    }
    if (res.status === 403) {
      showToast(data.message || 'Thao tác này yêu cầu tài khoản Quản trị (ADMIN/MANAGER) tại /login!');
      return;
    }
    showToast(data.message || fallbackMsg);
  };

  const fetchAll = async () => {
    setLoading(true);
    try {
      const [tRes, fRes, cRes, lRes, rRes] = await Promise.all([
        fetch(`${API_BASE_URL}/api/v1/marketing/templates`).then((r) => (r.ok ? r.json() : [])),
        fetch(`${API_BASE_URL}/api/v1/marketing/dynamic-fields`).then((r) => (r.ok ? r.json() : [])),
        fetch(`${API_BASE_URL}/api/v1/marketing/campaigns`).then((r) => (r.ok ? r.json() : [])),
        fetch(`${API_BASE_URL}/api/v1/marketing/dispatch-logs`).then((r) => (r.ok ? r.json() : [])),
        fetch(`${API_BASE_URL}/api/v1/marketing/guardrail-rules`).then((r) => (r.ok ? r.json() : [])),
      ]);
      setTemplates(Array.isArray(tRes) ? tRes : []);
      setDynamicFields(Array.isArray(fRes) ? fRes : []);
      setCampaigns(Array.isArray(cRes) ? cRes : []);
      setDispatchLogs(Array.isArray(lRes) ? lRes : []);
      setGuardrailRules(Array.isArray(rRes) ? rRes : []);
    } catch {
      showToast('Không thể tải dữ liệu phân hệ Email Marketing từ Backend.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    readAuthUser();
    fetchAll();
    const onAuth = () => readAuthUser();
    window.addEventListener('auth-changed', onAuth);
    window.addEventListener('storage', onAuth);
    return () => {
      window.removeEventListener('auth-changed', onAuth);
      window.removeEventListener('storage', onAuth);
    };
  }, []);

  const isAdmin =
    Boolean(authUser) &&
    ['ADMIN', 'MANAGER'].includes(String(authUser?.role || 'ADMIN').toUpperCase());

  const approvedTemplates = templates.filter((t) => t.status === 'APPROVED');
  const marketingApprovedTemplates = approvedTemplates.filter((t) =>
    HOLIDAY_CAMPAIGN_TYPES.includes(t.campaign_type),
  );
  const occasionTemplates = (
    campOccasion === 'ALL'
      ? marketingApprovedTemplates
      : marketingApprovedTemplates.filter((t) => t.campaign_type === campOccasion)
  ).sort((a, b) => Number(Boolean(b.is_default)) - Number(Boolean(a.is_default)));

  const handleCampOccasionChange = (val: string) => {
    setCampOccasion(val);
    const matches = (
      val === 'ALL'
        ? marketingApprovedTemplates
        : marketingApprovedTemplates.filter((t) => t.campaign_type === val)
    ).sort((a, b) => Number(Boolean(b.is_default)) - Number(Boolean(a.is_default)));
    if (matches.length > 0) {
      setCampTemplateId(matches[0].id);
    } else {
      setCampTemplateId('');
    }
  };
  const marketingDynamicFields = dynamicFields.filter((f) => f.source_type !== 'SYSTEM');
  const FRIENDLY_FIELD_META: Record<string, { label: string; description: string }> = {
    first_name: { label: 'Tên gọi khách hàng', description: 'Tên riêng để xưng hô thân mật (VD: Trang)' },
    last_name: { label: 'Họ khách hàng', description: 'Họ của khách hàng trong hồ sơ' },
    full_name: { label: 'Họ và tên đầy đủ', description: 'Họ tên đầy đủ của khách hàng' },
    gender: { label: 'Danh xưng', description: 'Anh / Chị / Quý khách' },
    dob: { label: 'Ngày sinh', description: 'Dùng để gửi chúc mừng sinh nhật' },
    company_name: { label: 'Tên doanh nghiệp', description: 'Công ty hoặc đơn vị công tác của khách' },
    email: { label: 'Địa chỉ Email', description: 'Email liên hệ chính của khách hàng' },
    phone: { label: 'Số điện thoại', description: 'Số điện thoại liên hệ của khách hàng' },
    deal_name: { label: 'Tên gói dịch vụ / Cơ hội', description: 'Tên gói giải pháp khách đang quan tâm' },
    expected_budget: { label: 'Ngân sách dự kiến', description: 'Mức ngân sách ghi nhận trên báo giá' },
    param1: { label: 'Nội dung ưu đãi / Quà tặng', description: 'Điền riêng khi tạo mỗi chiến dịch (VD: Giảm 15%)' },
    param2: { label: 'Hạn áp dụng / Ghi chú thêm', description: 'Điền riêng khi tạo mỗi chiến dịch (VD: 31/12/2026)' },
  };
  const customCampaignFields = dynamicFields.filter(
    (f) => f.source_type === 'CAMPAIGN_PARAM' && !['param1', 'param2'].includes(f.field_key),
  );

  const filteredTemplates = templates.filter((t) => {
    const matchType = typeFilter === 'ALL' ? true : t.campaign_type === typeFilter;
    const matchSt = statusFilter === 'ALL' ? true : t.status === statusFilter;
    return matchType && matchSt;
  });

  const openCreateModal = () => {
    setEditingTplId(null);
    setTplName('');
    setTplType('CHRISTMAS');
    setTplSubject('');
    setTplBody('');
    setTplGoal('');
    setTplBrandColor('#2563eb');
    setTplLogoUrl('');
    setTplCompanyName('VKU Enterprise');
    setAiImproveNotice(null);
    setLiveGuardrail(null);
    setShowTplModal(true);
  };

  const openEditModal = (t: MarketingTemplate) => {
    setEditingTplId(t.id);
    setTplName(t.name);
    setTplType(t.campaign_type);
    setTplSubject(t.subject_template || '');
    setTplBody(t.body_template);
    setTplGoal('');
    setTplBrandColor(t.brand_color || '#2563eb');
    setTplLogoUrl(t.logo_url || '');
    setTplCompanyName(t.company_name || 'VKU Enterprise');
    setAiImproveNotice(null);
    setLiveGuardrail(null);
    setShowTplModal(true);
  };

  const insertFieldToken = (key: string) => {
    setTplBody((prev) => `${prev}${prev.endsWith(' ') || prev === '' ? '' : ' '}{{${key}}}`);
  };

  const handleAiSuggestDraft = async () => {
    setIsSuggesting(true);
    setLiveGuardrail(null);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/marketing/templates/ai-suggest`, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({
          campaign_type: tplType,
          goal: tplGoal,
          company_name: tplCompanyName,
          ai_engine: aiEngineMode,
        }),
      });
      if (!res.ok) {
        await handleApiError(res, 'Rào trước Guardrail đã chặn yêu cầu gợi ý!');
        return;
      }
      const data = await res.json();
      if (data.body_template) {
        if (data.subject_template) setTplSubject(data.subject_template);
        setTplBody(data.body_template);
        if (!tplName.trim()) {
          setTplName(`Email ${CAMPAIGN_TYPE_LABELS[tplType] || tplType}`);
        }
        setLiveGuardrail(data.guardrail_preview || null);
        showToast(`AI (${data.ai_engine || 'LLM'}) đã gợi ý bản nháp! Vui lòng kiểm tra, chỉnh sửa rồi lưu để Admin duyệt.`);
      }
    } catch {
      showToast('Lỗi gọi API gợi ý bản nháp.');
    } finally {
      setIsSuggesting(false);
    }
  };

  const handleAiImproveTemplate = async (tpl: MarketingTemplate) => {
    setBusyId(`improve-${tpl.id}`);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/marketing/templates/${tpl.id}/ai-improve`, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({
          feedback: tpl.ai_evaluation_notes || 'Tối ưu câu chữ chuyên nghiệp, khắc phục lỗi Guardrail và tăng cá nhân hóa.',
          ai_engine: aiEngineMode,
        }),
      });
      if (!res.ok) {
        await handleApiError(res, 'Không thể gọi AI gợi ý chỉnh sửa Template.');
        return;
      }
      const data = await res.json();
      setEditingTplId(tpl.id);
      setTplName(tpl.name);
      setTplType(tpl.campaign_type);
      setTplSubject(data.subject_template || tpl.subject_template || '');
      setTplBody(data.body_template || tpl.body_template);
      setTplGoal('');
      setTplBrandColor(tpl.brand_color || '#2563eb');
      setTplLogoUrl(tpl.logo_url || '');
      setTplCompanyName(tpl.company_name || 'VKU Enterprise');
      setAiImproveNotice(
        `[${data.ai_engine}] ${data.improvement_summary || 'AI đã gợi ý phiên bản cải thiện.'} — Chưa lưu tự động, vui lòng kiểm tra trước khi bấm Lưu.`,
      );
      setLiveGuardrail(data.guardrail_preview || null);
      setShowTplModal(true);
    } finally {
      setBusyId(null);
    }
  };

  const handleCheckPreGuardrail = async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/marketing/templates/check-guardrail`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subject_template: tplSubject,
          body_template: tplBody,
          semantic_check: true,
          ai_engine: aiEngineMode,
        }),
      });
      const data = await res.json();
      setLiveGuardrail(data);
    } catch {
      showToast('Không thể kiểm tra Guardrail.');
    }
  };

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingTpl(true);
    try {
      const url = editingTplId
        ? `${API_BASE_URL}/api/v1/marketing/templates/${editingTplId}`
        : `${API_BASE_URL}/api/v1/marketing/templates`;
      const method = editingTplId ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: getAuthHeaders(true),
        body: JSON.stringify({
          name: tplName,
          campaign_type: tplType,
          subject_template: tplSubject,
          body_template: tplBody,
          brand_color: tplBrandColor,
          logo_url: tplLogoUrl,
          company_name: tplCompanyName,
        }),
      });
      if (!res.ok) {
        await handleApiError(res, 'Lưu Template thất bại');
        return;
      }
      setShowTplModal(false);
      showToast(editingTplId ? 'Đã cập nhật Template (chuyển về Chờ duyệt lại)!' : 'Đã lưu Template Email mới (Chờ Admin duyệt)!');
      await fetchAll();
    } finally {
      setIsSavingTpl(false);
    }
  };

  const toIsoScheduledAt = (raw?: string) => {
    const s = String(raw || '').trim();
    if (!s) return undefined;
    if (/[zZ]$|[+-]\d{2}:\d{2}$/.test(s)) return s;
    const d = new Date(s);
    return isNaN(d.getTime()) ? s : d.toISOString();
  };

  const handleScoreTemplate = async (id: number) => {
    setBusyId(`score-${id}`);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/marketing/templates/${id}/score`, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({
          target_segment: scoreSegment,
          scheduled_at: toIsoScheduledAt(scoreScheduledAt),
          ai_engine: aiEngineMode,
        }),
      });
      if (!res.ok) {
        await handleApiError(res, 'Lỗi chấm điểm AI.');
        return;
      }
      const data = await res.json();
      showToast(
        `AI (${data.ai_engine || 'Scoring'}) đã chấm Template #${id}: ${data.ai_score}/100 (ND:${data.ai_content_score} | Giờ:${data.ai_timing_score} | Tệp:${data.ai_audience_score})`,
      );
      await fetchAll();
    } finally {
      setBusyId(null);
    }
  };

  const handleApproveTemplate = async (id: number) => {
    setBusyId(`approve-${id}`);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/marketing/templates/${id}/approve`, {
        method: 'PATCH',
        headers: getAuthHeaders(true),
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        await handleApiError(res, 'Guardrail chặn phê duyệt!');
        return;
      }
      showToast(`Admin đã phê duyệt Template #${id} — sẵn sàng gắn vào chiến dịch!`);
      await fetchAll();
    } finally {
      setBusyId(null);
    }
  };

  const handleSetDefaultTemplate = async (id: number) => {
    setBusyId(`default-${id}`);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/marketing/templates/${id}/set-default`, {
        method: 'PATCH',
        headers: getAuthHeaders(true),
      });
      if (!res.ok) {
        await handleApiError(res, 'Không thể đặt làm Template mặc định!');
        return;
      }
      const data = await res.json();
      showToast(`Đã đặt Template #${id} làm MẶC ĐỊNH cho mùa/loại chiến dịch ${CAMPAIGN_TYPE_LABELS[data.campaign_type] || data.campaign_type}!`);
      await fetchAll();
    } finally {
      setBusyId(null);
    }
  };

  const handleRejectTemplate = async (id: number) => {
    setBusyId(`reject-${id}`);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/marketing/templates/${id}/reject`, {
        method: 'PATCH',
        headers: getAuthHeaders(true),
        body: JSON.stringify({ reason: 'Admin yêu cầu chỉnh sửa lại giọng văn và biến động trước khi phát hành.' }),
      });
      if (!res.ok) {
        await handleApiError(res, 'Từ chối Template thất bại.');
        return;
      }
      showToast(`Đã từ chối Template #${id}.`);
      await fetchAll();
    } finally {
      setBusyId(null);
    }
  };

  const handleAddDynamicField = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFieldKey.trim() || !newFieldLabel.trim()) return;
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/marketing/dynamic-fields`, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({
          field_key: newFieldKey,
          label: newFieldLabel,
          source_type: newFieldSource,
          source_column: newFieldKey,
          fallback_value: newFieldFallback,
        }),
      });
      if (!res.ok) {
        await handleApiError(res, 'Lỗi thêm biến động.');
        return;
      }
      setNewFieldKey('');
      setNewFieldLabel('');
      setNewFieldFallback('');
      showToast('Đã lưu biến động mới vào Database!');
      await fetchAll();
    } catch {
      showToast('Lỗi thêm biến động.');
    }
  };

  const handleDeleteDynamicField = async (id: number) => {
    const res = await fetch(`${API_BASE_URL}/api/v1/marketing/dynamic-fields/${id}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    });
    if (!res.ok) {
      await handleApiError(res, 'Không thể xóa biến động.');
      return;
    }
    showToast('Đã xóa biến động khỏi DB.');
    await fetchAll();
  };

  const handleAddGuardrailRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRuleName.trim() || !newRulePattern.trim()) return;
    const res = await fetch(`${API_BASE_URL}/api/v1/marketing/guardrail-rules`, {
      method: 'POST',
      headers: getAuthHeaders(true),
      body: JSON.stringify({
        rule_name: newRuleName,
        rule_type: newRuleType,
        pattern_value: newRulePattern,
        description: newRuleDesc,
      }),
    });
    if (!res.ok) {
      await handleApiError(res, 'Không thể lưu luật Rào chắn.');
      return;
    }
    setNewRuleName('');
    setNewRulePattern('');
    setNewRuleDesc('');
    showToast('Đã lưu luật Rào chắn mới vào Database!');
    await fetchAll();
  };

  const handleToggleRule = async (id: number) => {
    const res = await fetch(`${API_BASE_URL}/api/v1/marketing/guardrail-rules/${id}/toggle`, {
      method: 'PATCH',
      headers: getAuthHeaders(),
    });
    if (!res.ok) {
      await handleApiError(res, 'Không thể bật/tắt luật Rào chắn.');
      return;
    }
    showToast('Đã cập nhật trạng thái bật/tắt luật Rào chắn.');
    await fetchAll();
  };

  const handleDeleteRule = async (id: number) => {
    const res = await fetch(`${API_BASE_URL}/api/v1/marketing/guardrail-rules/${id}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    });
    if (!res.ok) {
      await handleApiError(res, 'Không thể xóa luật Rào chắn.');
      return;
    }
    showToast('Đã xóa luật Rào chắn.');
    await fetchAll();
  };

  const handleCreateCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!campName.trim() || !campTemplateId) {
      showToast('Vui lòng nhập tên chiến dịch và chọn 1 Template đã được Admin duyệt.');
      return;
    }
    if (campSchedule && new Date(campSchedule).getTime() < Date.now() - 5 * 60 * 1000) {
      showToast('Thời gian gửi dự kiến phải từ hiện tại trở về tương lai.');
      return;
    }
    setIsCreatingCamp(true);
    try {
      const tpl = approvedTemplates.find((t) => t.id === Number(campTemplateId));
      const res = await fetch(`${API_BASE_URL}/api/v1/marketing/campaigns`, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({
          name: campName,
          campaign_type: tpl?.campaign_type || 'PROMOTION',
          template_id: Number(campTemplateId),
          target_segment: campSegment,
          scheduled_at: toIsoScheduledAt(campSchedule),
          param1_value: campParam1,
          param2_value: campParam2,
          custom_params: campCustomParams,
        }),
      });
      if (!res.ok) {
        await handleApiError(res, 'Không thể tạo chiến dịch.');
        return;
      }
      setCampName('');
      setCampCustomParams({});
      showToast('Đã tạo chiến dịch Email Marketing mới và chạy AI chấm điểm sẵn sàng!');
      await fetchAll();
    } finally {
      setIsCreatingCamp(false);
    }
  };

  const handleScoreCampaign = async (id: number) => {
    setBusyId(`score-camp-${id}`);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/marketing/campaigns/${id}/score`, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({ ai_engine: aiEngineMode }),
      });
      if (!res.ok) {
        await handleApiError(res, 'Không thể chấm điểm chiến dịch.');
        return;
      }
      const data = await res.json();
      showToast(`AI (${data.ai_engine || 'Scoring'}) chấm Chiến dịch #${id}: ${data.ai_readiness_score}/100`);
      await fetchAll();
    } finally {
      setBusyId(null);
    }
  };

  const handlePreviewCampaign = async (id: number) => {
    setBusyId(`preview-${id}`);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/marketing/campaigns/${id}/preview`, {
        method: 'POST',
        headers: getAuthHeaders(),
      });
      if (!res.ok) {
        await handleApiError(res, 'Không thể xem trước chiến dịch.');
        return;
      }
      const data = await res.json();
      setPreviewModalData(data);
    } finally {
      setBusyId(null);
    }
  };

  const handleExecuteCampaign = async (id: number) => {
    setBusyId(`exec-${id}`);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/marketing/campaigns/${id}/execute`, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({ triggered_by: 'ADMIN_WEB' }),
      });
      if (!res.ok) {
        await handleApiError(res, 'Guardrail chặn chạy chiến dịch!');
        return;
      }
      const data = await res.json();
      showToast(
        `Backend đã thực thi xong: Gửi thật ${data.sent_count}/${data.total_recipients} email, Guardrail chặn ${data.blocked_count}!`,
      );
      await fetchAll();
    } finally {
      setBusyId(null);
    }
  };

  const handleTriggerViaN8n = async (id: number) => {
    setBusyId(`n8n-${id}`);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/marketing/campaigns/${id}/trigger-via-n8n`, {
        method: 'POST',
        headers: getAuthHeaders(),
      });
      if (!res.ok) {
        await handleApiError(res, 'Không thể kích hoạt n8n Trigger.');
        return;
      }
      const data = await res.json();
      showToast(
        data.n8n_trigger_reached
          ? 'Đã kích hoạt qua n8n Pure Trigger ➔ n8n gọi ngược về Backend (/n8n-trigger) để gửi đi!'
          : `n8n Trigger chưa bật, Backend đã thực thi dự phòng: Gửi ${data.sent_count} email!`,
      );
      setTimeout(() => fetchAll(), 2500);
    } finally {
      setBusyId(null);
    }
  };

  const formatStatusBadge = (status: string) => {
    if (status === 'APPROVED') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-700 border border-emerald-200">
          <CheckCircle2 className="w-3.5 h-3.5" /> Đã Duyệt
        </span>
      );
    }
    if (status === 'PENDING_APPROVAL') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-700 border border-amber-200">
          <Clock className="w-3.5 h-3.5" /> Chờ Admin Duyệt
        </span>
      );
    }
    if (status === 'REJECTED') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-100 text-rose-700 border border-rose-200">
          <XCircle className="w-3.5 h-3.5" /> Đã Từ Chối
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-slate-100 text-slate-600 border border-slate-200">
        Bản Nháp (Draft)
      </span>
    );
  };

  const passedLogCount = dispatchLogs.filter((l) => l.guardrail_status === 'PASSED').length;
  const blockedLogCount = dispatchLogs.filter((l) => l.guardrail_status === 'BLOCKED').length;

  return (
    <div className="space-y-6">
      {/* Toast */}
      {toast && (
        <div className="fixed bottom-6 right-6 z-50 bg-slate-900 text-white text-sm px-4 py-3 rounded-xl shadow-xl border border-blue-500/40 flex items-center gap-2 max-w-md">
          <span className="w-2 h-2 rounded-full bg-blue-400 shrink-0"></span>
          <span>{toast}</span>
        </div>
      )}

      {/* Admin RBAC Banner */}
      {!isAdmin ? (
        <div className="flex flex-wrap items-center justify-between gap-3 bg-amber-50 border border-amber-200 text-amber-900 px-4 py-3 rounded-2xl text-xs">
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              <b>Chế độ chỉ xem:</b> Bạn cần đăng nhập tài khoản Quản trị viên để tạo, chấm điểm, phê duyệt mẫu Email hoặc phát hành Chiến dịch.
            </span>
          </div>
          <Link
            href="/login"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold"
          >
            <LogIn className="w-3.5 h-3.5" />
            <span>Đăng Nhập Admin</span>
          </Link>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 bg-emerald-50/70 border border-emerald-200 text-emerald-900 px-4 py-2 rounded-2xl text-xs">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>
              Đã đăng nhập quyền Quản trị: <b>{authUser?.full_name || authUser?.email}</b>
            </span>
          </div>
          <span className="text-[11px] font-semibold text-emerald-700">Toàn quyền quản lý</span>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-white p-6 rounded-2xl border border-rose-100 shadow-sm">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Quản Lý Mẫu Email &amp; Chiến Dịch</h1>
          <p className="text-sm text-slate-500 mt-1">
            Tạo và phê duyệt mẫu Email doanh nghiệp, cá nhân hóa thông tin khách hàng, đánh giá chất lượng bằng AI và kiểm soát nội dung trước khi gửi.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setAiEngineMode('gemini_n8n')}
              className={`px-2.5 py-1.5 rounded-lg transition cursor-pointer ${
                aiEngineMode === 'gemini_n8n'
                  ? 'bg-white text-rose-600 shadow-xs'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
              title="Dùng Google Gemini (gọi trực tiếp từ Backend)"
            >
              ✨ Gemini
            </button>
            <button
              type="button"
              onClick={() => setAiEngineMode('qwen_self_hosted')}
              className={`px-2.5 py-1.5 rounded-lg transition cursor-pointer ${
                aiEngineMode === 'qwen_self_hosted'
                  ? 'bg-white text-rose-600 shadow-xs'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
              title="Dùng AI Nội Bộ (Ollama qwen2.5:1.5b)"
            >
              🧠 AI Local
            </button>
          </div>
          <button
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-rose-500 to-pink-500 hover:from-rose-600 hover:to-pink-600 text-white text-xs sm:text-sm font-bold transition shadow-md shadow-rose-200 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Tạo Template Email</span>
          </button>
          <button
            onClick={fetchAll}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-rose-50 border border-rose-200 text-slate-700 text-xs sm:text-sm font-medium transition cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 text-rose-500 ${loading ? 'animate-spin' : ''}`} />
            <span>Làm Mới</span>
          </button>
        </div>
      </div>

      {/* Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-rose-100/70 shadow-sm">
          <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Kho Template Email</div>
          <div className="text-2xl font-black text-slate-900 mt-2">{templates.length}</div>
          <div className="text-xs text-slate-500 mt-1">
            {templates.filter((t) => t.is_default).length} mẫu mặc định theo mùa
          </div>
        </div>
        <div className="bg-white p-5 rounded-2xl border border-rose-100/70 shadow-sm">
          <div className="text-xs font-semibold text-emerald-600 uppercase tracking-wider">Đã Được Admin Duyệt</div>
          <div className="text-2xl font-black text-emerald-600 mt-2">
            {approvedTemplates.length}{' '}
            <span className="text-xs font-semibold text-amber-600">
              / {templates.filter((t) => t.status === 'PENDING_APPROVAL').length} chờ duyệt
            </span>
          </div>
          <div className="text-xs text-slate-400 mt-1">Chỉ mẫu APPROVED mới được phát hành</div>
        </div>
        <div className="bg-white p-5 rounded-2xl border border-rose-100/70 shadow-sm">
          <div className="text-xs font-semibold text-rose-600 uppercase tracking-wider">Thông Tin Cá Nhân Hóa</div>
          <div className="text-2xl font-black text-rose-700 mt-2">{marketingDynamicFields.length}</div>
          <div className="text-xs text-slate-400 mt-1">Tự động điền tên, công ty, ngày sinh...</div>
        </div>
        <div className="bg-white p-5 rounded-2xl border border-rose-100/70 shadow-sm">
          <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Kiểm Duyệt An Toàn</div>
          <div className="text-2xl font-black text-slate-900 mt-2">
            <span className="text-emerald-600">{passedLogCount}</span>{' '}
            <span className="text-sm font-normal text-slate-400">đạt /</span>{' '}
            <span className="text-rose-600">{blockedLogCount}</span>{' '}
            <span className="text-sm font-normal text-slate-400">chặn</span>
          </div>
          <div className="text-xs text-slate-400 mt-1">Tự động chặn nội dung sai quy chuẩn</div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200">
        <div className="flex items-center gap-4 overflow-x-auto">
          <button
            onClick={() => setActiveTab('templates')}
            className={`pb-3 font-semibold text-sm transition border-b-2 flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
              activeTab === 'templates' ? 'border-rose-600 text-rose-600' : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Layers className="w-4 h-4" />
            <span>1. Kho Template Email ({templates.length})</span>
          </button>
          <button
            onClick={() => setActiveTab('fields')}
            className={`pb-3 font-semibold text-sm transition border-b-2 flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
              activeTab === 'fields' ? 'border-rose-600 text-rose-600' : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Variable className="w-4 h-4" />
            <span>2. Trường Cá Nhân Hóa ({marketingDynamicFields.length})</span>
          </button>
          <button
            onClick={() => setActiveTab('campaigns')}
            className={`pb-3 font-semibold text-sm transition border-b-2 flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
              activeTab === 'campaigns' ? 'border-rose-600 text-rose-600' : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Megaphone className="w-4 h-4" />
            <span>3. Chiến Dịch &amp; Đánh Giá AI ({campaigns.length})</span>
          </button>
          <button
            onClick={() => setActiveTab('logs')}
            className={`pb-3 font-semibold text-sm transition border-b-2 flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
              activeTab === 'logs' ? 'border-rose-600 text-rose-600' : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <ShieldCheck className="w-4 h-4" />
            <span>4. Nhật Ký Gửi ({dispatchLogs.length})</span>
          </button>
          <button
            onClick={() => setActiveTab('rules')}
            className={`pb-3 font-semibold text-sm transition border-b-2 flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
              activeTab === 'rules' ? 'border-rose-600 text-rose-600' : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <ShieldAlert className="w-4 h-4" />
            <span>5. Quy Tắc An Toàn ({guardrailRules.filter((r) => r.is_active).length}/{guardrailRules.length})</span>
          </button>
        </div>
      </div>

      {/* TAB 1: EMAIL TEMPLATES */}
      {activeTab === 'templates' && (
        <div className="space-y-4">
          {/* Filters */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-4 rounded-xl border border-slate-200/80">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-xs font-bold text-slate-500 mr-1">Chủ đề / Dịp lễ:</span>
              {['ALL', ...HOLIDAY_CAMPAIGN_TYPES].map((ct) => (
                <button
                  key={ct}
                  onClick={() => setTypeFilter(ct)}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition cursor-pointer ${
                    typeFilter === ct ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {ct === 'ALL' ? 'Tất Cả' : CAMPAIGN_TYPE_LABELS[ct] || ct}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-xs font-bold text-slate-500 mr-1">Trạng thái:</span>
              {['ALL', 'APPROVED', 'PENDING_APPROVAL', 'REJECTED'].map((st) => (
                <button
                  key={st}
                  onClick={() => setStatusFilter(st)}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition cursor-pointer ${
                    statusFilter === st ? 'bg-rose-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {st === 'ALL'
                    ? 'Tất Cả'
                    : st === 'APPROVED'
                    ? 'Đã Duyệt'
                    : st === 'PENDING_APPROVAL'
                    ? 'Chờ Duyệt'
                    : 'Từ Chối'}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {filteredTemplates.map((tpl) => (
              <div
                key={tpl.id}
                className={`bg-white rounded-2xl border shadow-sm p-5 flex flex-col justify-between gap-4 ${
                  tpl.is_default ? 'border-amber-300 ring-1 ring-amber-200/70' : 'border-slate-200'
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold border bg-blue-50 text-blue-700 border-blue-200">
                          <Mail className="w-3 h-3" /> Email
                        </span>
                        <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-slate-100 text-slate-600">
                          {CAMPAIGN_TYPE_LABELS[tpl.campaign_type] || tpl.campaign_type}
                        </span>
                        {formatStatusBadge(tpl.status)}
                        {tpl.is_default && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 border border-amber-300">
                            <Star className="w-3 h-3 fill-amber-500 text-amber-600" /> Mặc định mùa này
                          </span>
                        )}
                      </div>
                      <h3 className="font-bold text-slate-900 text-base mt-2">
                        #{tpl.id} &bull; {tpl.name}
                      </h3>
                      <div className="flex items-center gap-2 mt-1 text-[11px] text-slate-500">
                        <span
                          className="inline-block w-3 h-3 rounded-full border border-slate-300"
                          style={{ backgroundColor: tpl.brand_color || '#2563eb' }}
                          title={`Brand Color: ${tpl.brand_color || '#2563eb'}`}
                        />
                        <span>Thương hiệu: <b>{tpl.company_name || 'VKU Enterprise'}</b></span>
                        {tpl.logo_url && <span className="text-emerald-600 font-semibold">&bull; Có Logo riêng</span>}
                      </div>
                    </div>
                    <button
                      onClick={() => openEditModal(tpl)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-blue-50 transition cursor-pointer"
                      title="Chỉnh sửa Template"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                  </div>

                  {tpl.subject_template && (
                    <div className="text-xs bg-slate-50 border border-slate-200/80 rounded-lg px-3 py-2">
                      <span className="font-bold text-slate-500">Tiêu đề: </span>
                      <span className="text-slate-800 font-medium">{tpl.subject_template}</span>
                    </div>
                  )}

                  <div className="text-xs bg-slate-50/70 border border-slate-200/80 rounded-xl p-3 text-slate-700 whitespace-pre-line font-mono leading-relaxed max-h-40 overflow-y-auto">
                    {tpl.body_template}
                  </div>

                  {/* Dynamic fields used */}
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[11px] font-bold text-slate-500">Biến động:</span>
                    {(tpl.used_fields || []).length === 0 ? (
                      <span className="text-[11px] text-rose-500 italic">Chưa dùng biến động nào</span>
                    ) : (
                      (tpl.used_fields || []).map((f) => (
                        <span
                          key={f}
                          className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-100 text-[11px] font-mono font-semibold"
                        >
                          {`{{${f}}}`}
                        </span>
                      ))
                    )}
                  </div>

                  {/* AI Scoring & Guardrail Box */}
                  <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2 text-xs font-bold">
                        {tpl.guardrail_passed ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700">
                            <ShieldCheck className="w-4 h-4" /> Pre-Guardrail: ĐẠT
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-rose-600">
                            <ShieldAlert className="w-4 h-4" /> Guardrail: Chưa kiểm / Có lỗi
                          </span>
                        )}
                      </div>
                      {tpl.ai_score !== null && (
                        <div className="flex items-center gap-1.5 text-xs">
                          <span className="font-black text-rose-700 bg-rose-50 border border-rose-200 px-2.5 py-0.5 rounded-full">
                            AI Nội Dung: {tpl.ai_content_score ?? tpl.ai_score}/100
                          </span>
                        </div>
                      )}
                    </div>

                    {tpl.ai_evaluation_notes && (
                      <p className="text-xs text-slate-600 leading-relaxed">{tpl.ai_evaluation_notes}</p>
                    )}

                    {Array.isArray(tpl.guardrail_issues) && tpl.guardrail_issues.length > 0 && (
                      <ul className="text-xs text-rose-600 list-disc pl-4 space-y-0.5">
                        {tpl.guardrail_issues.map((iss, i) => (
                          <li key={i}>{iss}</li>
                        ))}
                      </ul>
                    )}

                    {tpl.approved_by && (
                      <div className="text-[11px] text-emerald-700 font-medium">
                        Phê duyệt bởi: <b>{tpl.approved_by}</b>
                      </div>
                    )}
                  </div>
                </div>

                {/* Action Buttons */}
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                  <button
                    onClick={() => handleScoreTemplate(tpl.id)}
                    disabled={busyId === `score-${tpl.id}`}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-bold transition cursor-pointer disabled:opacity-50"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{busyId === `score-${tpl.id}` ? 'Đang chấm...' : 'AI Chấm Điểm'}</span>
                  </button>

                  <button
                    onClick={() => handleAiImproveTemplate(tpl)}
                    disabled={busyId === `improve-${tpl.id}`}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 text-xs font-bold transition cursor-pointer disabled:opacity-50"
                    title="AI gợi ý chỉnh sửa dựa trên nhận xét chấm điểm & lỗi Guardrail (không tự lưu đè)"
                  >
                    <Wand2 className="w-3.5 h-3.5" />
                    <span>{busyId === `improve-${tpl.id}` ? 'Đang gợi ý...' : 'AI Gợi Ý Sửa'}</span>
                  </button>

                  {tpl.status !== 'APPROVED' && (
                    <button
                      onClick={() => handleApproveTemplate(tpl.id)}
                      disabled={busyId === `approve-${tpl.id}`}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition cursor-pointer disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Admin Duyệt</span>
                    </button>
                  )}

                  {tpl.status === 'APPROVED' && !tpl.is_default && (
                    <button
                      onClick={() => handleSetDefaultTemplate(tpl.id)}
                      disabled={busyId === `default-${tpl.id}`}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 text-xs font-bold transition cursor-pointer disabled:opacity-50"
                      title="Chọn mẫu này làm mẫu mặc định khi chạy chăm sóc định kỳ theo mùa"
                    >
                      <Star className="w-3.5 h-3.5" />
                      <span>Đặt Mặc Định</span>
                    </button>
                  )}

                  {tpl.status === 'PENDING_APPROVAL' && (
                    <button
                      onClick={() => handleRejectTemplate(tpl.id)}
                      disabled={busyId === `reject-${tpl.id}`}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold transition cursor-pointer disabled:opacity-50"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      <span>Từ Chối</span>
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 2: DYNAMIC FIELDS */}
      {activeTab === 'fields' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="p-4 border-b border-slate-100 bg-slate-50/60">
              <h3 className="font-bold text-slate-900 text-sm">Thông Tin Tự Động Điền Vào Email</h3>
              <p className="text-xs text-slate-500">
                Khi gửi thư, hệ thống tự lấy thông tin thật của từng khách hàng để điền đúng vào mẫu email.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3">Thông Tin Hiển Thị</th>
                    <th className="px-4 py-3">Mã Chèn Mẫu</th>
                    <th className="px-4 py-3">Lấy Dữ Liệu Từ</th>
                    <th className="px-4 py-3">Mặc Định Khi Trống</th>
                    <th className="px-4 py-3 text-right">Xóa</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {marketingDynamicFields.map((f) => {
                    const meta = FRIENDLY_FIELD_META[f.field_key];
                    return (
                      <tr key={f.id} className="hover:bg-rose-50/20">
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-800">{meta?.label || f.label}</div>
                          <div className="text-[11px] text-slate-400">{meta?.description || f.description}</div>
                        </td>
                        <td className="px-4 py-3">
                          <span className="px-2 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-100 font-mono text-[11px] font-semibold">
                            {`{{${f.field_key}}}`}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px] font-medium">
                            {f.source_type === 'CUSTOMER'
                              ? 'Hồ sơ khách hàng'
                              : f.source_type === 'DEAL'
                              ? 'Thông tin báo giá'
                              : 'Nhập khi tạo chiến dịch'}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-slate-600">{f.fallback_value || <span className="text-slate-300">(để trống)</span>}</td>
                        <td className="px-4 py-3 text-right">
                          <button
                            onClick={() => handleDeleteDynamicField(f.id)}
                            className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                            title="Xóa thông tin này"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <form onSubmit={handleAddDynamicField} className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4 h-fit">
            <div>
              <h3 className="font-bold text-slate-900 text-sm">Thêm Thông Tin Mới</h3>
              <p className="text-xs text-slate-500 mt-0.5">Tạo thêm mục thông tin mới để tự động chèn vào mẫu email.</p>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Mã viết tắt (không dấu, viết liền)</label>
              <input
                type="text"
                required
                placeholder="VD: chi_nhanh, ma_khach"
                value={newFieldKey}
                onChange={(e) => setNewFieldKey(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono focus:outline-none focus:border-rose-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Tên gọi dễ nhớ</label>
              <input
                type="text"
                required
                placeholder="VD: Tên chi nhánh hỗ trợ"
                value={newFieldLabel}
                onChange={(e) => setNewFieldLabel(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-rose-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Lấy dữ liệu từ</label>
              <select
                value={newFieldSource}
                onChange={(e) => setNewFieldSource(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white focus:outline-none focus:border-rose-500"
              >
                <option value="CAMPAIGN_PARAM">Nhập khi tạo chiến dịch</option>
                <option value="CUSTOMER">Hồ sơ khách hàng (CRM)</option>
                <option value="DEAL">Thông tin báo giá</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Giá trị mặc định (nếu khách chưa có)</label>
              <input
                type="text"
                placeholder="VD: Chi nhánh Đà Nẵng"
                value={newFieldFallback}
                onChange={(e) => setNewFieldFallback(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-rose-500"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition cursor-pointer"
            >
              + Lưu Thông Tin Mới
            </button>
          </form>
        </div>
      )}

      {/* TAB 3: CAMPAIGNS & LIVE PREVIEW */}
      {activeTab === 'campaigns' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Create Campaign Form */}
          <form onSubmit={handleCreateCampaign} className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4 h-fit">
            <div>
              <h3 className="font-bold text-slate-900 text-base">Tạo Chiến Dịch Email Mới</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Hệ thống <b>chỉ hiển thị Template đã được Admin duyệt (APPROVED)</b> và tự động chấm điểm AI toàn chiến dịch.
              </p>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Tên chiến dịch</label>
              <input
                type="text"
                required
                placeholder="VD: Chúc mừng Giáng Sinh khách VIP"
                value={campName}
                onChange={(e) => setCampName(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Chọn Chủ đề / Dịp lễ</label>
              <select
                value={campOccasion}
                onChange={(e) => handleCampOccasionChange(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white focus:outline-none focus:border-rose-500"
              >
                <option value="ALL">-- Tất cả dịp lễ ({marketingApprovedTemplates.length} mẫu) --</option>
                {HOLIDAY_CAMPAIGN_TYPES.map((ct) => {
                  const count = marketingApprovedTemplates.filter((t) => t.campaign_type === ct).length;
                  return (
                    <option key={ct} value={ct}>
                      {CAMPAIGN_TYPE_LABELS[ct] || ct} ({count} mẫu)
                    </option>
                  );
                })}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Mẫu Email ({campOccasion === 'ALL' ? 'tự ưu tiên mẫu Mặc định' : 'tự chọn Mặc định của dịp'})
              </label>
              <select
                required
                value={campTemplateId}
                onChange={(e) => setCampTemplateId(e.target.value ? Number(e.target.value) : '')}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white focus:outline-none focus:border-rose-500"
              >
                <option value="">
                  {occasionTemplates.length === 0
                    ? '-- Chưa có mẫu đã duyệt cho dịp này --'
                    : `-- Chọn mẫu (${occasionTemplates.length} mẫu) --`}
                </option>
                {occasionTemplates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.is_default ? '★ Mặc định: ' : ''}#{t.id} {t.name} (AI: {t.ai_content_score ?? t.ai_score ?? 90}đ)
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Tệp khách hàng mục tiêu (Nhân khẩu học &amp; CRM)</label>
              <select
                value={campSegment}
                onChange={(e) => setCampSegment(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white focus:outline-none focus:border-blue-500"
              >
                {SEGMENT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Thời gian gửi dự kiến</label>
              <input
                type="datetime-local"
                min={getCurrentLocalDateTimeInput()}
                value={campSchedule}
                onChange={(e) => setCampSchedule(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-blue-500"
              />
            </div>
            <div className="grid grid-cols-1 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nội dung ưu đãi / Thông điệp</label>
                <input
                  type="text"
                  value={campParam1}
                  onChange={(e) => setCampParam1(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-rose-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Thời hạn áp dụng / Ghi chú</label>
                <input
                  type="text"
                  value={campParam2}
                  onChange={(e) => setCampParam2(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-rose-500"
                />
              </div>
              {customCampaignFields.map((cf) => (
                <div key={cf.id}>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {cf.label} <code className="text-indigo-600">{`{{${cf.field_key}}}`}</code>
                  </label>
                  <input
                    type="text"
                    placeholder={cf.fallback_value || `Nhập giá trị ${cf.field_key}`}
                    value={campCustomParams[cf.field_key] || ''}
                    onChange={(e) =>
                      setCampCustomParams((prev) => ({ ...prev, [cf.field_key]: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-blue-500"
                  />
                </div>
              ))}
            </div>
            <button
              type="submit"
              disabled={isCreatingCamp}
              className="w-full py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition cursor-pointer disabled:opacity-50"
            >
              {isCreatingCamp ? 'Đang tạo & AI chấm điểm...' : '+ Tạo Chiến Dịch'}
            </button>
          </form>

          {/* Campaign List */}
          <div className="lg:col-span-2 space-y-4">
            {campaigns.map((camp) => (
              <div key={camp.id} className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-3">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold border bg-blue-50 text-blue-700 border-blue-200">
                        <Mail className="w-3 h-3" /> Email
                      </span>
                      <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-slate-100 text-slate-700">
                        Tệp: {SEGMENT_LABELS[camp.target_segment] || camp.target_segment}
                      </span>
                      <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                        {camp.status}
                      </span>
                    </div>
                    <h4 className="font-bold text-slate-900 text-base mt-1.5">
                      #{camp.id} &bull; {camp.name}
                    </h4>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Template: <b className="text-slate-700">{camp.template_name}</b> &bull; Giờ hẹn:{' '}
                      <b>
                        {camp.scheduled_at
                          ? new Date(camp.scheduled_at).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })
                          : 'Ngay'}
                      </b> &bull; Ưu đãi:{' '}
                      <span className="font-semibold text-rose-600">{camp.param1_value || 'Không có'}</span> &bull; Hạn áp dụng:{' '}
                      <span className="font-semibold text-rose-600">{camp.param2_value || 'Không có'}</span>
                    </p>
                  </div>
                  {camp.ai_readiness_score !== null && camp.ai_readiness_score !== undefined && (
                    <div className="text-right">
                      <div
                        className={`text-xs font-bold px-2.5 py-1 rounded-full border ${
                          camp.ai_readiness_score >= 70
                            ? 'text-blue-700 bg-blue-50 border-blue-200'
                            : 'text-rose-700 bg-rose-50 border-rose-200'
                        }`}
                      >
                        AI Chiến dịch: {camp.ai_readiness_score}/100
                      </div>
                    </div>
                  )}
                </div>

                {camp.ai_readiness_notes && (
                  <div className="text-xs text-slate-600 bg-slate-50 rounded-xl px-3 py-2 border border-slate-100">
                    {camp.ai_readiness_notes}
                  </div>
                )}

                {camp.last_executed_at && (
                  <div className="text-xs text-slate-500">
                    Lần chạy gần nhất: <b>{new Date(camp.last_executed_at).toLocaleString('vi-VN')}</b> &bull; Đã gửi thật:{' '}
                    <b className="text-emerald-600">{camp.sent_count}</b> &bull; Guardrail chặn:{' '}
                    <b className="text-rose-600">{camp.blocked_count}</b> &bull; Nguồn: <code>{camp.triggered_by}</code>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                  <button
                    onClick={() => handleScoreCampaign(camp.id)}
                    disabled={busyId === `score-camp-${camp.id}`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-bold transition cursor-pointer disabled:opacity-50"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{busyId === `score-camp-${camp.id}` ? 'Đang chấm...' : 'AI Chấm Điểm Chiến Dịch'}</span>
                  </button>

                  <button
                    onClick={() => handlePreviewCampaign(camp.id)}
                    disabled={busyId === `preview-${camp.id}`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Xem Trước Email</span>
                  </button>

                  <button
                    onClick={() => handleTriggerViaN8n(camp.id)}
                    disabled={busyId === `n8n-${camp.id}`}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition cursor-pointer disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{busyId === `n8n-${camp.id}` ? 'Đang gửi...' : 'Gửi Email Chiến Dịch'}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: DISPATCH & GUARDRAIL LOGS */}
      {activeTab === 'logs' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3">Thời Gian</th>
                  <th className="px-4 py-3">Chiến Dịch / Trạng Thái</th>
                  <th className="px-4 py-3">Khách Hàng</th>
                  <th className="px-4 py-3">Nội Dung Sau Khi Ghép Biến</th>
                  <th className="px-4 py-3">Post-Guardrail</th>
                  <th className="px-4 py-3">Nguồn Trigger</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {dispatchLogs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                      Chưa có lượt gửi chiến dịch nào. Hãy qua tab &ldquo;Chiến Dịch &amp; AI Scoring&rdquo; để chạy thử!
                    </td>
                  </tr>
                ) : (
                  dispatchLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50/60">
                      <td className="px-4 py-3 text-slate-400 font-mono whitespace-nowrap">
                        {new Date(log.created_at).toLocaleString('vi-VN')}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-bold text-slate-800">{log.campaign_name || log.template_name || `#${log.campaign_id}`}</div>
                        <span className="inline-block mt-0.5 px-2 py-0.5 rounded text-[10px] font-bold bg-blue-50 text-blue-700">
                          {log.delivery_status}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-800">{log.customer_name}</div>
                        <div className="text-slate-400">{log.recipient_contact}</div>
                      </td>
                      <td className="px-4 py-3 max-w-md">
                        {log.rendered_subject && <div className="font-bold text-slate-800 mb-0.5">{log.rendered_subject}</div>}
                        <div className="text-slate-600 line-clamp-3 whitespace-pre-line">{log.rendered_body}</div>
                      </td>
                      <td className="px-4 py-3">
                        {log.guardrail_status === 'PASSED' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 font-bold text-[11px]">
                            <ShieldCheck className="w-3.5 h-3.5" /> An Toàn
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 font-bold text-[11px]">
                            <ShieldAlert className="w-3.5 h-3.5" /> Bị Chặn
                          </span>
                        )}
                        <div className="text-[11px] text-slate-400 mt-0.5">{log.guardrail_reason}</div>
                      </td>
                      <td className="px-4 py-3 text-[11px] text-slate-600">{log.triggered_by}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 5: GUARDRAIL RULES */}
      {activeTab === 'rules' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="p-4 border-b border-slate-100 bg-slate-50/60">
              <h3 className="font-bold text-slate-900 text-sm">Danh Sách Quy Tắc Kiểm Duyệt An Toàn</h3>
              <p className="text-xs text-slate-500">
                Tự động kiểm tra và chặn nội dung vi phạm trước khi tạo mẫu và trước khi gửi email cho khách hàng.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3">Tên Quy Tắc</th>
                    <th className="px-4 py-3">Hình Thức</th>
                    <th className="px-4 py-3">Từ Cấm / Ngưỡng</th>
                    <th className="px-4 py-3">Trạng Thái</th>
                    <th className="px-4 py-3 text-right">Thao Tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {guardrailRules.map((rule) => (
                    <tr key={rule.id} className="hover:bg-rose-50/20">
                      <td className="px-4 py-3">
                        <div className="font-bold text-slate-800">{rule.rule_name}</div>
                        <div className="text-[11px] text-slate-400">{rule.description}</div>
                      </td>
                      <td className="px-4 py-3">
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px] font-medium">
                          {rule.rule_type === 'MAX_LENGTH' ? 'Giới hạn độ dài' : 'Từ khóa cấm'}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-rose-700 max-w-xs break-all">
                        {rule.pattern_value}
                      </td>
                      <td className="px-4 py-3">
                        <button
                          onClick={() => handleToggleRule(rule.id)}
                          className={`px-2.5 py-1 rounded-full text-[11px] font-bold cursor-pointer ${
                            rule.is_active
                              ? 'bg-emerald-100 text-emerald-700'
                              : 'bg-slate-200 text-slate-500'
                          }`}
                        >
                          {rule.is_active ? 'ĐANG BẬT' : 'ĐÃ TẮT'}
                        </button>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          onClick={() => handleDeleteRule(rule.id)}
                          className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                          title="Xóa luật"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <form onSubmit={handleAddGuardrailRule} className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4 h-fit">
            <div>
              <h3 className="font-bold text-slate-900 text-sm">Thêm Luật Rào Chắn Mới</h3>
              <p className="text-xs text-slate-500 mt-0.5">Thêm từ cấm thương hiệu, trần giảm giá hoặc giới hạn độ dài email.</p>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Tên luật</label>
              <input
                type="text"
                required
                placeholder="VD: Cấm nhắc tên đối thủ ABC"
                value={newRuleName}
                onChange={(e) => setNewRuleName(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Loại luật</label>
              <select
                value={newRuleType}
                onChange={(e) => setNewRuleType(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white"
              >
                <option value="FORBIDDEN_REGEX">Từ cấm / Regex</option>
                <option value="MAX_LENGTH">Giới hạn ký tự</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Từ khóa cấm / Số ký tự tối đa</label>
              <input
                type="text"
                required
                placeholder="VD: (cam kết lãi|đối thủ X) hoặc 3000"
                value={newRulePattern}
                onChange={(e) => setNewRulePattern(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Mô tả lý do chặn</label>
              <input
                type="text"
                placeholder="VD: Tránh vi phạm chính sách truyền thông"
                value={newRuleDesc}
                onChange={(e) => setNewRuleDesc(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition cursor-pointer"
            >
              + Lưu Luật Rào Chắn Vào DB
            </button>
          </form>
        </div>
      )}

      {/* MODAL: CREATE / EDIT TEMPLATE */}
      {showTplModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl overflow-hidden my-8">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50">
              <div>
                <h3 className="font-bold text-slate-900 text-base">
                  {editingTplId ? `Chỉnh Sửa Template Email #${editingTplId}` : 'Tạo Template Email Marketing Mới'}
                </h3>
                <p className="text-xs text-slate-500">
                  AI chỉ gợi ý bản nháp (có Input Guardrail rào trước) — Mọi Template phải vượt qua Guardrail và được Admin duyệt.
                </p>
              </div>
              <button onClick={() => setShowTplModal(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveTemplate} className="p-6 space-y-4">
              {aiImproveNotice && (
                <div className="p-3 rounded-xl bg-purple-50 border border-purple-200 text-xs text-purple-900 font-medium">
                  <b className="text-purple-700">Gợi ý chỉnh sửa từ AI:</b> {aiImproveNotice}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Loại chiến dịch / Lễ Tết Việt Nam</label>
                <select
                  value={tplType}
                  onChange={(e) => setTplType(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white"
                >
                  {HOLIDAY_CAMPAIGN_TYPES.map((ct) => (
                    <option key={ct} value={ct}>
                      {CAMPAIGN_TYPE_LABELS[ct] || ct} ({ct})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-end gap-2">
                <div className="flex-1">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Mục tiêu chiến dịch (Tự động kiểm duyệt nội dung an toàn)
                  </label>
                  <input
                    type="text"
                    placeholder="VD: Mời khách VIP dự tiệc cuối năm... (Thử nhập '1+1=3' để test chặn)"
                    value={tplGoal}
                    onChange={(e) => setTplGoal(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleAiSuggestDraft}
                  disabled={isSuggesting}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition cursor-pointer shrink-0 disabled:opacity-50"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{isSuggesting ? 'Đang gợi ý...' : 'AI Gợi Ý Bản Nháp'}</span>
                </button>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Tên Template</label>
                <input
                  type="text"
                  required
                  placeholder="VD: Email Chúc mừng Giáng Sinh 2026"
                  value={tplName}
                  onChange={(e) => setTplName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50 p-3 rounded-xl border border-slate-200/80">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Tên Công Ty / Brand</label>
                  <input
                    type="text"
                    value={tplCompanyName}
                    onChange={(e) => setTplCompanyName(e.target.value)}
                    placeholder="VKU Enterprise"
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Màu Chủ Đạo Cố Định</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={tplBrandColor}
                      onChange={(e) => setTplBrandColor(e.target.value)}
                      className="w-9 h-8 rounded border border-slate-200 bg-white cursor-pointer"
                    />
                    <input
                      type="text"
                      value={tplBrandColor}
                      onChange={(e) => setTplBrandColor(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-mono"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">URL Logo (Tùy chọn)</label>
                  <input
                    type="text"
                    value={tplLogoUrl}
                    onChange={(e) => setTplLogoUrl(e.target.value)}
                    placeholder="https://.../logo.png"
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Tiêu đề Email (Subject Template)</label>
                <input
                  type="text"
                  required
                  placeholder="VD: Chúc mừng Giáng sinh tới {{gender}} {{first_name}}"
                  value={tplSubject}
                  onChange={(e) => setTplSubject(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold text-slate-700">Nội dung Template (Bấm chọn để chèn biến động từ DB)</label>
                  <span className="text-[11px] text-slate-400">{tplBody.length} ký tự</span>
                </div>
                <div className="flex flex-wrap gap-1 mb-2">
                  {marketingDynamicFields.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => insertFieldToken(f.field_key)}
                      className="px-2 py-0.5 rounded bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[11px] font-semibold cursor-pointer"
                      title={`Chèn {{${f.field_key}}}`}
                    >
                      + {FRIENDLY_FIELD_META[f.field_key]?.label || f.label}
                    </button>
                  ))}
                </div>
                <textarea
                  required
                  rows={6}
                  value={tplBody}
                  onChange={(e) => setTplBody(e.target.value)}
                  placeholder="Nhập nội dung template và chèn các biến {{first_name}}, {{param1}}..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono leading-relaxed"
                />
              </div>

              {liveGuardrail && (
                <div
                  className={`p-3 rounded-xl border text-xs ${
                    liveGuardrail.passed
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-rose-50 border-rose-200 text-rose-800'
                  }`}
                >
                  <div className="font-bold">
                    {liveGuardrail.passed
                      ? '✅ Pre-Guardrail & Semantic Check: Hợp lệ, không có từ cấm, sai logic hay biến lạ!'
                      : '⛔ Pre-Guardrail phát hiện lỗi:'}
                  </div>
                  {liveGuardrail.issues?.length > 0 && (
                    <ul className="list-disc pl-4 mt-1 space-y-0.5">
                      {liveGuardrail.issues.map((iss, i) => (
                        <li key={i}>{iss}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={handleCheckPreGuardrail}
                  className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  Kiểm Tra Pre-Guardrail (Rule + AI Ngữ Nghĩa)
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowTplModal(false)}
                    className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 text-xs font-semibold cursor-pointer"
                  >
                    Hủy
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingTpl}
                    className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    {isSavingTpl ? 'Đang lưu...' : 'Lưu Template Vào DB'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: CAMPAIGN LIVE PREVIEW */}
      {previewModalData && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-3xl overflow-hidden my-8">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50">
              <div>
                <h3 className="font-bold text-slate-900 text-base">
                  Xem Trước Ghép Biến Động &amp; Post-Guardrail: {previewModalData.campaign?.name}
                </h3>
                <p className="text-xs text-slate-500">
                  Tổng đối tượng: <b>{previewModalData.total_recipients}</b> &bull; Đạt rào chắn:{' '}
                  <b className="text-emerald-600">{previewModalData.passed_count}</b> &bull; Bị chặn:{' '}
                  <b className="text-rose-600">{previewModalData.blocked_count}</b>
                </p>
              </div>
              <button onClick={() => setPreviewModalData(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 max-h-[65vh] overflow-y-auto space-y-3">
              {(previewModalData.previews || []).map((p: any, idx: number) => (
                <div key={idx} className="border border-slate-200 rounded-xl p-4 space-y-2 bg-slate-50/40">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs">
                      <span className="font-bold text-slate-900">{p.customer_name}</span>{' '}
                      <span className="text-slate-500">({p.recipient_contact})</span>
                    </div>
                    {p.guardrail_passed ? (
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-700">
                        ✅ Post-Guardrail: PASSED
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-700">
                        ⛔ BLOCKED: {(p.guardrail_reasons || []).join('; ')}
                      </span>
                    )}
                  </div>
                  {p.rendered_subject && <div className="text-xs font-bold text-blue-900">Tiêu đề: {p.rendered_subject}</div>}
                  <div className="text-xs text-slate-700 whitespace-pre-line bg-white border border-slate-200/80 rounded-lg p-3">
                    {p.rendered_body}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
