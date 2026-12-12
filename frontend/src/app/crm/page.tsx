'use client';

import React, { useState, useEffect } from 'react';
import { API_BASE_URL } from '../../lib/api';
import { Users, DollarSign, TrendingUp, RefreshCw, Clock, CheckCircle2, AlertTriangle, X, Edit3 } from 'lucide-react';

interface Customer {
  id: number;
  full_name: string;
  first_name?: string;
  last_name?: string;
  gender?: string;
  dob?: string | null;
  email: string;
  phone: string;
  company_name: string;
  lead_score: number;
  is_unsubscribed: boolean;
  created_at?: string;
}

interface Deal {
  id: number;
  customer_id: number;
  customer_name?: string;
  customer_email?: string;
  customer_phone?: string;
  lead_score?: number;
  deal_name: string;
  expected_budget: number;
  stage: string;
  campaign_tag: string;
  assigned_sales_rep: string;
  followup_count: number;
  last_contacted_at: string;
  created_at: string;
}

export default function CrmPage() {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [deals, setDeals] = useState<Deal[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterStage, setFilterStage] = useState('ALL');
  const [activeTab, setActiveTab] = useState<'deals' | 'customers'>('deals');
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Follow-up State
  const [isTriggeringFollowup, setIsTriggeringFollowup] = useState(false);
  const [aiEngineMode, setAiEngineMode] = useState<'gemini_n8n' | 'qwen_self_hosted'>('gemini_n8n');
  const targetFollowupEmail = 'trangltk.24it@vku.udn.vn';

  // Edit Customer Modal (Dynamic Fields: first_name, last_name, gender, dob, is_unsubscribed)
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [editFirstName, setEditFirstName] = useState('');
  const [editLastName, setEditLastName] = useState('');
  const [editGender, setEditGender] = useState('Anh/Chị');
  const [editDob, setEditDob] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editCompany, setEditCompany] = useState('');
  const [editUnsub, setEditUnsub] = useState(false);
  const [savingCustomer, setSavingCustomer] = useState(false);

  const openEditCustomer = (c: Customer) => {
    setEditingCustomer(c);
    setEditFirstName(c.first_name || '');
    setEditLastName(c.last_name || '');
    setEditGender(c.gender || 'Anh/Chị');
    setEditDob(c.dob ? String(c.dob).slice(0, 10) : '');
    setEditPhone(c.phone || '');
    setEditCompany(c.company_name || '');
    setEditUnsub(Boolean(c.is_unsubscribed));
  };

  const handleSaveCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCustomer) return;
    setSavingCustomer(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/crm/customers/${editingCustomer.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          first_name: editFirstName,
          last_name: editLastName,
          full_name: `${editLastName} ${editFirstName}`.trim() || editingCustomer.full_name,
          gender: editGender,
          dob: editDob || null,
          phone: editPhone,
          company_name: editCompany,
          is_unsubscribed: editUnsub,
        }),
      });
      if (res.ok) {
        setEditingCustomer(null);
        showToast('Đã cập nhật hồ sơ Dynamic Fields của khách hàng vào PostgreSQL!');
        await fetchData();
      } else {
        showToast('Không thể cập nhật thông tin khách hàng.');
      }
    } finally {
      setSavingCustomer(false);
    }
  };

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 4500);
  };

  // Kích hoạt gửi email chăm sóc tự động (Follow-up Cadence)
  const handleTriggerFollowup = async () => {
    setIsTriggeringFollowup(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/crm/trigger-followup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: targetFollowupEmail, ai_engine: aiEngineMode }),
      });
      const data = await res.json();
      if (data.success) {
        const viaLabel =
          data.engine === 'qwen_self_hosted'
            ? `AI Local (${data.model || 'Qwen2.5'})`
            : 'Template DB đã duyệt + Guardrails (n8n Trigger ➔ Backend)';
        showToast(`⏰ Đã kích hoạt chăm sóc báo giá qua ${viaLabel} thành công!`);
        await fetchData();
        setTimeout(() => { fetchData(); }, 2500);
      } else {
        showToast('Không thể kích hoạt chuỗi follow-up');
      }
    } catch {
      showToast('Lỗi khi kích hoạt follow-up');
    } finally {
      setIsTriggeringFollowup(false);
    }
  };

  const fetchData = async () => {
    setLoading(true);
    try {
      const [cRes, dRes] = await Promise.all([
        fetch(`${API_BASE_URL}/api/v1/crm/customers`).then((r) => (r.ok ? r.json() : [])),
        fetch(`${API_BASE_URL}/api/v1/crm/deals`).then((r) => (r.ok ? r.json() : [])),
      ]);
      setCustomers(Array.isArray(cRes) ? cRes : []);
      setDeals(Array.isArray(dRes) ? dRes : []);
    } catch {
      setCustomers([]);
      setDeals([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const STAGE_FILTERS = [
    { key: 'ALL', label: 'Tất Cả Giai Đoạn' },
    { key: 'NEW_INQUIRY', label: 'Mới Tiếp Nhận' },
    { key: 'QUOTED', label: 'Báo Giá / Đề Xuất' },
    { key: 'COLD_LEAD', label: 'Cần Chăm Sóc Lại' },
    { key: 'WON', label: 'Chốt Thành Công' },
  ];

  const filteredDeals = deals.filter((d) => {
    if (filterStage === 'ALL') return true;
    if (filterStage === 'QUOTED') return d.stage === 'QUOTED' || d.stage === 'PROPOSAL';
    return d.stage === filterStage;
  });

  const formatStageBadge = (stage: string) => {
    if (stage === 'NEW_INQUIRY') {
      return <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-blue-100 text-blue-700">Mới Tiếp Nhận</span>;
    }
    if (stage === 'QUOTED' || stage === 'PROPOSAL') {
      return <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-700">Đã Báo Giá / Đề Xuất</span>;
    }
    if (stage === 'COLD_LEAD') {
      return <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-slate-200 text-slate-700">Cần Chăm Sóc Lại</span>;
    }
    if (stage === 'WON') {
      return <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-700">Chốt Thành Công</span>;
    }
    return <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-600">{stage}</span>;
  };

  const totalPipeline = deals.reduce((acc, d) => acc + Number(d.expected_budget || 0), 0);
  const vipCount = customers.filter((c) => c.lead_score >= 80).length;

  return (
    <div className="space-y-6">
      {/* Toast */}
      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-50 bg-slate-900 text-white text-sm px-4 py-3 rounded-xl shadow-xl border border-rose-500/30 flex items-center gap-2 animate-bounce">
          <span className="w-2 h-2 rounded-full bg-rose-400"></span>
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-6 rounded-2xl border border-rose-100 shadow-sm">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Quản Lý Đường Ống Bán Hàng &amp; Khách Hàng</h1>
          <p className="text-sm text-slate-500 mt-1">
            Theo dõi cơ hội kinh doanh, phân khúc tiềm năng và chăm sóc khách hàng tự động.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setAiEngineMode('gemini_n8n')}
              className={`px-2.5 py-1.5 rounded-lg transition cursor-pointer ${
                aiEngineMode === 'gemini_n8n'
                  ? 'bg-white text-rose-600 shadow-xs'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
              title="Chạy Luồng 8 qua n8n Trigger ➔ Backend (Template DB đã duyệt + Dynamic Fields + Guardrails)"
            >
              🛡️ DB Template (n8n)
            </button>
            <button
              type="button"
              onClick={() => setAiEngineMode('qwen_self_hosted')}
              className={`px-2.5 py-1.5 rounded-lg transition cursor-pointer ${
                aiEngineMode === 'qwen_self_hosted'
                  ? 'bg-white text-indigo-600 shadow-xs'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
              title="Chạy Luồng 8 trực tiếp bằng AI Local (Ollama / HF Qwen2.5)"
            >
              🧠 AI Local
            </button>
          </div>

          <button
            onClick={handleTriggerFollowup}
            disabled={isTriggeringFollowup}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white text-xs sm:text-sm font-bold transition shadow-md shadow-blue-200 disabled:opacity-50"
            title="Tự động gửi email chăm sóc báo giá tới khách hàng (trangltk.24it@vku.udn.vn)"
          >
            <Clock className="w-4 h-4" />
            <span>{isTriggeringFollowup ? 'Đang gửi...' : 'Tự Động Chăm Sóc Báo Giá'}</span>
          </button>

          <button
            onClick={fetchData}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-rose-50 border border-rose-200 text-slate-700 text-xs sm:text-sm font-medium transition shadow-xs"
            title="Tải lại dữ liệu"
          >
            <RefreshCw className="w-4 h-4 text-rose-500" />
            <span>Làm Mới</span>
          </button>
        </div>
      </div>

      {/* Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-rose-100/60 shadow-sm">
          <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Tổng Giá Trị Pipeline</div>
          <div className="text-2xl font-black text-slate-900 mt-2">
            {totalPipeline.toLocaleString('vi-VN')} <span className="text-sm font-normal text-slate-500">VNĐ</span>
          </div>
          <div className="text-xs text-emerald-600 font-semibold mt-1 flex items-center gap-1">
            <TrendingUp className="w-3.5 h-3.5" />
            <span>{deals.length} cơ hội kinh doanh</span>
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-rose-100/60 shadow-sm">
          <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Lead Tiềm Năng VIP (&ge; 80 pts)</div>
          <div className="text-2xl font-black text-amber-600 mt-2">{vipCount}</div>
          <div className="text-xs text-slate-400 mt-1">Được ưu tiên tư vấn khẩn cấp</div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-rose-100/60 shadow-sm">
          <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Tổng Số Khách Hàng</div>
          <div className="text-2xl font-black text-slate-900 mt-2">{customers.length}</div>
          <div className="text-xs text-slate-400 mt-1">Khách hàng trong cơ sở dữ liệu</div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-rose-100/60 shadow-sm">
          <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Đang Chăm Sóc (Quoted)</div>
          <div className="text-2xl font-black text-rose-600 mt-2">
            {deals.filter((d) => d.stage === 'QUOTED' || d.stage === 'PROPOSAL').length}
          </div>
          <div className="text-xs text-slate-400 mt-1">Đang trong chu kỳ liên hệ</div>
        </div>
      </div>

      {/* Tabs & Filters */}
      <div className="flex items-center justify-between border-b border-slate-200">
        <div className="flex items-center gap-4">
          <button
            onClick={() => setActiveTab('deals')}
            className={`pb-3 font-semibold text-sm transition border-b-2 flex items-center gap-1.5 ${
              activeTab === 'deals' ? 'border-rose-500 text-rose-600' : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <DollarSign className="w-4 h-4" />
            <span>Cơ Hội Bán Hàng (Deals Pipeline)</span>
          </button>
          <button
            onClick={() => setActiveTab('customers')}
            className={`pb-3 font-semibold text-sm transition border-b-2 flex items-center gap-1.5 ${
              activeTab === 'customers' ? 'border-rose-500 text-rose-600' : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Users className="w-4 h-4" />
            <span>Hồ Sơ Khách Hàng (Customer Scores)</span>
          </button>
        </div>

        {activeTab === 'deals' && (
          <div className="flex items-center gap-1.5 pb-2 overflow-x-auto">
            {STAGE_FILTERS.map((st) => (
              <button
                key={st.key}
                onClick={() => setFilterStage(st.key)}
                className={`px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition ${
                  filterStage === st.key ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Main Table Content */}
      <div className="bg-white rounded-2xl border border-rose-100/70 shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-12 text-center text-slate-400">Đang tải dữ liệu đường ống CRM...</div>
        ) : activeTab === 'deals' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50/80 text-slate-600 font-semibold border-b border-slate-200">
                <tr>
                  <th className="px-5 py-3.5">Cơ Hội (Deal)</th>
                  <th className="px-5 py-3.5">Khách Hàng / Công Ty</th>
                  <th className="px-5 py-3.5">Ngân Sách Dự Kiến</th>
                  <th className="px-5 py-3.5">Điểm Tiềm Năng</th>
                  <th className="px-5 py-3.5">Giai Đoạn</th>
                  <th className="px-5 py-3.5">Follow-up</th>
                  <th className="px-5 py-3.5">Phụ Trách</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredDeals.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-5 py-10 text-center text-slate-400">
                      Chưa có cơ hội bán hàng nào trong giai đoạn này.
                    </td>
                  </tr>
                ) : (
                  filteredDeals.map((deal) => {
                    const score = Number(deal.lead_score || 70);
                    return (
                      <tr key={deal.id} className="hover:bg-rose-50/20 transition">
                        <td className="px-5 py-4">
                          <div className="font-bold text-slate-900">{deal.deal_name}</div>
                          <div className="text-xs text-slate-400 font-mono mt-0.5">Mã #{deal.id} &bull; {deal.campaign_tag}</div>
                        </td>
                        <td className="px-5 py-4">
                          <div className="font-semibold text-slate-800">{deal.customer_name || 'Khách hàng'}</div>
                          <div className="text-xs text-slate-500">{deal.customer_email} &bull; {deal.customer_phone || 'N/A'}</div>
                        </td>
                        <td className="px-5 py-4 font-bold text-emerald-700">
                          {Number(deal.expected_budget || 0).toLocaleString('vi-VN')} VNĐ
                        </td>
                        <td className="px-5 py-4">
                          <div className="flex items-center gap-2">
                            <span
                              className={`px-2 py-0.5 rounded-full text-xs font-bold ${
                                score >= 80 ? 'bg-amber-100 text-amber-700' : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {score} PTS
                            </span>
                          </div>
                        </td>
                        <td className="px-5 py-4">
                          {formatStageBadge(deal.stage)}
                        </td>
                        <td className="px-5 py-4">
                          <div className="text-xs text-slate-600 flex items-center gap-1 font-medium">
                            <Clock className="w-3.5 h-3.5 text-slate-400" />
                            <span>Đã gửi {deal.followup_count} lần</span>
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            {new Date(deal.last_contacted_at).toLocaleDateString('vi-VN')}
                          </div>
                        </td>
                        <td className="px-5 py-4 text-xs font-medium text-slate-700">
                          {deal.assigned_sales_rep || 'Nguyễn Văn An'}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50/80 text-slate-600 font-semibold border-b border-slate-200">
                <tr>
                  <th className="px-5 py-3.5">Khách Hàng (First / Last Name)</th>
                  <th className="px-5 py-3.5">Giới Tính &amp; Ngày Sinh</th>
                  <th className="px-5 py-3.5">Doanh Nghiệp / Đơn Vị</th>
                  <th className="px-5 py-3.5">Email &amp; Số Điện Thoại</th>
                  <th className="px-5 py-3.5">Điểm Tiềm Năng</th>
                  <th className="px-5 py-3.5">Trạng Thái Email</th>
                  <th className="px-5 py-3.5 text-right">Sửa</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {customers.map((c) => (
                  <tr key={c.id} className="hover:bg-rose-50/20 transition">
                    <td className="px-5 py-4">
                      <div className="font-bold text-slate-900">{c.full_name}</div>
                      <div className="text-[11px] text-slate-400 font-mono">
                        last: {c.last_name || '-'} &bull; first: {c.first_name || '-'}
                      </div>
                    </td>
                    <td className="px-5 py-4 text-xs">
                      <span className="inline-block px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 font-semibold">
                        {c.gender || 'Anh/Chị'}
                      </span>
                      <div className="text-slate-500 mt-1 font-mono">
                        {c.dob ? new Date(c.dob).toLocaleDateString('vi-VN') : 'Chưa có DOB'}
                      </div>
                    </td>
                    <td className="px-5 py-4 text-slate-700 font-medium">{c.company_name}</td>
                    <td className="px-5 py-4 text-xs">
                      <div className="text-slate-800 font-medium">{c.email}</div>
                      <div className="text-slate-400">{c.phone || 'Chưa cập nhật SĐT'}</div>
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-3">
                        <div className="w-20 bg-slate-100 rounded-full h-2 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              c.lead_score >= 80 ? 'bg-amber-500' : c.lead_score >= 60 ? 'bg-blue-500' : 'bg-slate-400'
                            }`}
                            style={{ width: `${Math.min(c.lead_score, 100)}%` }}
                          />
                        </div>
                        <span className="font-bold text-xs text-slate-700">{c.lead_score}</span>
                      </div>
                    </td>
                    <td className="px-5 py-4">
                      {c.is_unsubscribed ? (
                        <span className="inline-flex items-center gap-1 text-xs text-rose-600 font-semibold">
                          <AlertTriangle className="w-3.5 h-3.5" /> Từ chối nhận tin
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs text-emerald-600 font-semibold">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Sẵn sàng nhận mail
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-4 text-right">
                      <button
                        onClick={() => openEditCustomer(c)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-blue-50 transition cursor-pointer"
                        title="Cập nhật Dynamic Fields (First Name, Last Name, Giới tính, Ngày sinh)"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Edit Customer Dynamic Fields Modal */}
      {editingCustomer && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50">
              <div>
                <h3 className="font-bold text-slate-900 text-base">Cập Nhật Hồ Sơ Dynamic Fields</h3>
                <p className="text-xs text-slate-500">{editingCustomer.email}</p>
              </div>
              <button onClick={() => setEditingCustomer(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveCustomer} className="p-6 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Họ (last_name)</label>
                  <input
                    type="text"
                    value={editLastName}
                    onChange={(e) => setEditLastName(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Tên (first_name)</label>
                  <input
                    type="text"
                    required
                    value={editFirstName}
                    onChange={(e) => setEditFirstName(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Danh xưng / Giới tính (gender)</label>
                  <select
                    value={editGender}
                    onChange={(e) => setEditGender(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                  >
                    <option value="Anh">Anh</option>
                    <option value="Chị">Chị</option>
                    <option value="Anh/Chị">Anh/Chị</option>
                    <option value="Quý khách">Quý khách</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Ngày sinh (dob)</label>
                  <input
                    type="date"
                    value={editDob}
                    onChange={(e) => setEditDob(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Số điện thoại</label>
                  <input
                    type="text"
                    value={editPhone}
                    onChange={(e) => setEditPhone(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Doanh nghiệp</label>
                  <input
                    type="text"
                    value={editCompany}
                    onChange={(e) => setEditCompany(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 p-3 rounded-xl bg-rose-50/60 border border-rose-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editUnsub}
                  onChange={(e) => setEditUnsub(e.target.checked)}
                />
                <span className="font-semibold text-rose-800">
                  Khách từ chối nhận Email Marketing (Post-Guardrail sẽ tự động chặn gửi)
                </span>
              </label>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingCustomer(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 font-semibold cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={savingCustomer}
                  className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold cursor-pointer disabled:opacity-50"
                >
                  {savingCustomer ? 'Đang lưu...' : 'Lưu Hồ Sơ'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
