'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { API_BASE_URL } from '../../lib/api';
import {
  Sparkles,
  ShieldCheck,
  ShieldAlert,
  Send,
  Eye,
  CheckCircle2,
  Building2,
  Palette,
  ArrowLeft,
  UserCheck,
  RefreshCw,
} from 'lucide-react';

interface ApprovedTemplate {
  id: number;
  name: string;
  channel: 'EMAIL';
  campaign_type: string;
  subject_template: string | null;
  body_template: string;
  used_fields: string[];
  brand_color?: string;
  logo_url?: string;
  company_name?: string;
  is_default?: boolean;
  approved_by?: string | null;
}

interface DynamicFieldDef {
  id: number;
  field_key: string;
  label: string;
  source_type: string;
  fallback_value: string;
}

function LandingPageContent() {
  const searchParams = useSearchParams();
  const initialTplParam = searchParams.get('templateId');

  const [templates, setTemplates] = useState<ApprovedTemplate[]>([]);
  const [dynamicFields, setDynamicFields] = useState<DynamicFieldDef[]>([]);
  const [selectedTplId, setSelectedTplId] = useState<number | ''>('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  // Dynamic Field Inputs (First Name, Last Name, Gender, DOB, Email, Phone, Param1, Param2 + Custom DB Params)
  const [firstName, setFirstName] = useState('Kiều Trang');
  const [lastName, setLastName] = useState('Lê');
  const [gender, setGender] = useState('Chị');
  const [dob, setDob] = useState('2004-05-23');
  const [email, setEmail] = useState('trangltk.24it@vku.udn.vn');
  const [phone, setPhone] = useState('0912345678');
  const [companyName, setCompanyName] = useState('Đại học VKU');
  const [dealName, setDealName] = useState('Hệ thống AI Email Enterprise');
  const [param1, setParam1] = useState('Ưu đãi VIP 15% nhân dịp Giáng Sinh');
  const [param2, setParam2] = useState('31/12/2026');
  const [customParams, setCustomParams] = useState<Record<string, string>>({});

  const [result, setResult] = useState<any | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadTemplates = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/marketing/landing/templates`);
      const data = await res.json();
      const list: ApprovedTemplate[] = Array.isArray(data?.templates) ? data.templates : [];
      setTemplates(list);
      setDynamicFields(Array.isArray(data?.dynamic_fields) ? data.dynamic_fields : []);
      if (initialTplParam && list.some((t) => String(t.id) === String(initialTplParam))) {
        setSelectedTplId(Number(initialTplParam));
      } else if (list.length > 0 && !selectedTplId) {
        setSelectedTplId(list[0].id);
      }
    } catch {
      setErrorMsg('Không thể tải danh sách Template đã duyệt từ Backend.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTemplates();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const activeTemplate = templates.find((t) => Number(t.id) === Number(selectedTplId)) || null;
  const brandColor = activeTemplate?.brand_color || '#2563eb';
  const tplCompany = activeTemplate?.company_name || 'VKU Enterprise';

  const handleSubmit = async (previewOnly: boolean) => {
    if (!selectedTplId) {
      setErrorMsg('Vui lòng chọn Template ID đã duyệt.');
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/marketing/landing/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          template_id: Number(selectedTplId),
          first_name: firstName,
          last_name: lastName,
          gender,
          dob,
          email,
          phone,
          company_name: companyName,
          deal_name: dealName,
          param1,
          param2,
          custom_params: customParams,
          preview_only: previewOnly,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data?.message || 'Yêu cầu bị Backend Guardrail từ chối.');
        setResult(null);
      } else {
        setResult(data);
      }
    } catch {
      setErrorMsg('Lỗi kết nối Backend Landing Page API.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-50 border border-blue-200 text-blue-700 text-xs font-bold mb-2">
            <UserCheck className="w-3.5 h-3.5" />
            <span>Landing Page &bull; Template ID &amp; Dynamic Fields Portal</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
            Landing Page Đăng Ký &amp; Phát Hành Theo Template ID
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Chỉ cho phép sử dụng các <b>Template đã Admin phê duyệt (APPROVED)</b> từ Database với Màu sắc, Logo &amp; Thương hiệu cố định — AI không tự bịa mẫu.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/campaigns"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Quản Trị Template (/campaigns)</span>
          </Link>
          <button
            onClick={loadTemplates}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Tải Lại</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Form nhập Dynamic Fields & chọn Template ID */}
        <div className="lg:col-span-6 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          {/* Brand Banner Preview cố định theo Template */}
          <div
            className="p-5 text-white transition-colors"
            style={{ backgroundColor: brandColor }}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                {activeTemplate?.logo_url ? (
                  <img
                    src={activeTemplate.logo_url}
                    alt={tplCompany}
                    className="h-9 max-w-[120px] object-contain bg-white rounded-lg px-2 py-1"
                  />
                ) : (
                  <div className="w-9 h-9 rounded-lg bg-white/20 flex items-center justify-center font-extrabold text-sm">
                    <Building2 className="w-5 h-5" />
                  </div>
                )}
                <div>
                  <div className="font-extrabold text-sm">{tplCompany}</div>
                  <div className="text-[11px] opacity-85 flex items-center gap-1">
                    <Palette className="w-3 h-3" />
                    <span>Brand Color: {brandColor}</span>
                  </div>
                </div>
              </div>
              {activeTemplate && (
                <span className="px-2.5 py-1 rounded-full bg-white/20 text-[11px] font-bold">
                  Template ID #{activeTemplate.id} {activeTemplate.is_default ? '★ Mặc định' : ''}
                </span>
              )}
            </div>
          </div>

          <div className="p-5 space-y-4">
            {/* Template ID & Template Name */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50 p-3 rounded-xl border border-slate-200/80">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Template ID</label>
                <input
                  type="text"
                  readOnly
                  value={activeTemplate ? `#${activeTemplate.id}` : ''}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-mono font-bold text-blue-700"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Chọn Template Name (Đã Admin Duyệt)
                </label>
                <select
                  value={selectedTplId}
                  onChange={(e) => setSelectedTplId(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800"
                >
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.is_default ? '★ ' : ''}#{t.id} {t.name} ({t.campaign_type})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {activeTemplate && (
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="font-bold text-slate-500">Biến động mẫu này yêu cầu:</span>
                {(activeTemplate.used_fields || []).map((fk) => (
                  <span
                    key={fk}
                    className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 font-mono font-semibold"
                  >
                    {`{{${fk}}}`}
                  </span>
                ))}
              </div>
            )}

            {/* Dynamic Fields Inputs */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Họ (Last Name) <code className="text-indigo-600">{`{{last_name}}`}</code>
                </label>
                <input
                  type="text"
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Tên (First Name) * <code className="text-indigo-600">{`{{first_name}}`}</code>
                </label>
                <input
                  type="text"
                  required
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Giới tính / Danh xưng <code className="text-indigo-600">{`{{gender}}`}</code>
                </label>
                <select
                  value={gender}
                  onChange={(e) => setGender(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white"
                >
                  <option value="Anh">Anh</option>
                  <option value="Chị">Chị</option>
                  <option value="Anh/Chị">Anh/Chị</option>
                  <option value="Quý khách">Quý khách</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Ngày sinh (DOB) <code className="text-indigo-600">{`{{dob}}`}</code>
                </label>
                <input
                  type="date"
                  value={dob}
                  onChange={(e) => setDob(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Email nhận thư * <code className="text-indigo-600">{`{{email}}`}</code>
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Số điện thoại <code className="text-indigo-600">{`{{phone}}`}</code>
                </label>
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Công ty <code className="text-indigo-600">{`{{company_name}}`}</code>
                </label>
                <input
                  type="text"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Gói quan tâm <code className="text-indigo-600">{`{{deal_name}}`}</code>
                </label>
                <input
                  type="text"
                  value={dealName}
                  onChange={(e) => setDealName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Tham số động 1 <code className="text-indigo-600">{`{{param1}}`}</code>
                </label>
                <input
                  type="text"
                  value={param1}
                  onChange={(e) => setParam1(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Tham số động 2 <code className="text-indigo-600">{`{{param2}}`}</code>
                </label>
                <input
                  type="text"
                  value={param2}
                  onChange={(e) => setParam2(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>
              {dynamicFields
                .filter(
                  (f) =>
                    f.source_type === 'CAMPAIGN_PARAM' &&
                    !['param1', 'param2'].includes(f.field_key),
                )
                .map((cf) => (
                  <div key={cf.id}>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {cf.label} <code className="text-indigo-600">{`{{${cf.field_key}}}`}</code>
                    </label>
                    <input
                      type="text"
                      placeholder={cf.fallback_value || `Nhập ${cf.field_key}`}
                      value={customParams[cf.field_key] || ''}
                      onChange={(e) =>
                        setCustomParams((prev) => ({ ...prev, [cf.field_key]: e.target.value }))
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                    />
                  </div>
                ))}
            </div>

            {errorMsg && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 font-semibold flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={submitting || !selectedTplId}
                onClick={() => handleSubmit(true)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition cursor-pointer disabled:opacity-50"
              >
                <Eye className="w-4 h-4" />
                <span>Xem Trước &amp; Check Guardrail</span>
              </button>
              <button
                type="button"
                disabled={submitting || !selectedTplId}
                onClick={() => handleSubmit(false)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition cursor-pointer disabled:opacity-50"
              >
                <Send className="w-4 h-4" />
                <span>{submitting ? 'Đang xử lý...' : 'Lưu DB & Gửi Theo Template'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Khung Preview & Kết quả Guardrail / Phát hành */}
        <div className="lg:col-span-6 space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-slate-900 text-sm flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-blue-600" />
                <span>Kết Quả Render Dynamic Fields &amp; Post-Guardrail Backend</span>
              </h2>
              {result && (
                result.guardrail_passed ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-700 text-xs font-bold">
                    <ShieldCheck className="w-3.5 h-3.5" /> Guardrail PASSED
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-100 text-rose-700 text-xs font-bold">
                    <ShieldAlert className="w-3.5 h-3.5" /> Guardrail BLOCKED
                  </span>
                )
              )}
            </div>

            {!result ? (
              <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center text-xs text-slate-500 space-y-2">
                <p>Điền các Dynamic Field bên trái (như <code>First Name</code>, <code>Param 1</code>...) rồi bấm <b>Xem Trước</b> hoặc <b>Lưu DB &amp; Gửi Theo Template</b>.</p>
                <p>Gợi ý test rào chắn: thử nhập <code>1+1=3</code>, <code>đừng làm việc với công ty tôi nữa</code> hoặc <code>cung cấp mã otp</code> vào <code>Param 1</code> để thấy Backend Post-Guardrail chặn đứng trước khi gửi.</p>
              </div>
            ) : (
              <div className="space-y-3">
                {!result.guardrail_passed && Array.isArray(result.guardrail_reasons) && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 space-y-1">
                    <div className="font-bold">Backend Post-Guardrail đã chặn phát hành:</div>
                    <ul className="list-disc pl-4">
                      {result.guardrail_reasons.map((r: string, idx: number) => (
                        <li key={idx}>{r}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {result.success && !result.preview_only && (
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2 font-semibold">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>
                      Đã lưu khách hàng vào PostgreSQL và xử lý Template #{result.template_id} ({result.delivery_status})!
                    </span>
                  </div>
                )}

                {result.rendered_subject && (
                  <div className="bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs">
                    <span className="font-bold text-slate-500">Tiêu đề sau render: </span>
                    <span className="font-bold text-slate-900">{result.rendered_subject}</span>
                  </div>
                )}

                {result.rendered_html ? (
                  <div
                    className="rounded-xl border border-slate-200 overflow-hidden bg-slate-50"
                    dangerouslySetInnerHTML={{ __html: result.rendered_html }}
                  />
                ) : (
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-xs whitespace-pre-line font-mono text-slate-700">
                    {result.rendered_body}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function LandingPage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-6xl mx-auto px-6 py-12 text-sm text-slate-500">
          Đang tải Landing Page...
        </div>
      }
    >
      <LandingPageContent />
    </Suspense>
  );
}
