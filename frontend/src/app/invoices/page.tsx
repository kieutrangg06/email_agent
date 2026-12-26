'use client';

import React, { useState, useEffect } from 'react';
import { API_BASE_URL } from '../../lib/api';
import { FileText, ShieldCheck, AlertCircle, RefreshCw, CheckCircle2, XCircle, Search, Plus, X, Send } from 'lucide-react';

interface Invoice {
  id: number;
  invoice_number: string;
  seller_tax_id: string;
  seller_name: string;
  buyer_name: string;
  buyer_email: string;
  issue_date: string;
  subtotal: number;
  vat_amount: number;
  total_amount: number;
  calculated_total: number;
  discrepancy: number;
  is_math_valid: boolean;
  math_status: string;
  vat_rate_pct?: number;
  guardrail_passed?: boolean;
  guardrail_issues?: string[];
  approval_status?: 'PENDING_REVIEW' | 'APPROVED_FOR_PAYMENT' | 'REJECTED';
  approved_by?: string | null;
  rejection_reason?: string | null;
  file_storage_path: string;
  created_at: string;
}

export default function InvoicesPage() {
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterStatus, setFilterStatus] = useState<'ALL' | 'VALIDATED' | 'DISCREPANCY_FLAGGED'>('ALL');
  const [search, setSearch] = useState('');
  const [aiEngineMode, setAiEngineMode] = useState<'gemini_n8n' | 'qwen_self_hosted'>('gemini_n8n');
  const [showAuditModal, setShowAuditModal] = useState(false);
  const [auditSubject, setAuditSubject] = useState('Gửi hóa đơn VAT thanh toán hợp đồng HD-2026-009');
  const [auditSellerName, setAuditSellerName] = useState('Công ty CP Phần Mềm VKU');
  const [auditTaxId, setAuditTaxId] = useState('0401987654');
  const [auditBody, setAuditBody] = useState(
    'Kính gửi Kế toán, đơn vị chúng tôi gửi hóa đơn HD-2026-009 (MST: 0401987654). Tiền hàng: 10.000.000 đ. VAT (10%): 1.000.000 đ. Tổng thanh toán: 11.000.000 đ.',
  );
  const [auditing, setAuditing] = useState(false);
  const [auditNotice, setAuditNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const fetchData = async () => {
    setLoading(true);
    try {
      const invRes = await fetch(`${API_BASE_URL}/api/v1/finance/invoices`).then((r) => (r.ok ? r.json() : []));
      setInvoices(Array.isArray(invRes) ? invRes : []);
    } catch {
      setInvoices([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const handleRunInvoiceAudit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuditing(true);
    setAuditNotice(null);
    try {
      if (aiEngineMode === 'qwen_self_hosted') {
        const res = await fetch(`${API_BASE_URL}/api/v1/ai/process-inbound`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sender_name: auditSellerName,
            sender_email: 'trangltk.24it@vku.udn.vn',
            subject: auditSubject,
            body: auditBody,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.message || 'AI Local đối soát thất bại');
        setAuditNotice({
          type: 'success',
          text: `Đã đối soát xong bằng AI Local (qwen2.5:1.5b)! Kết quả đã cập nhật vào bảng.`,
        });
      } else {
        const res = await fetch(`${API_BASE_URL}/api/v1/finance/n8n-trigger`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            seller_name: auditSellerName,
            seller_tax_id: auditTaxId,
            sender_email: 'trangltk.24it@vku.udn.vn',
            subject: auditSubject,
            body: auditBody,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.message || 'Gemini (n8n) đối soát thất bại');
        setAuditNotice({
          type: 'success',
          text: `Đã đối soát xong bằng Gemini (n8n)! Kết quả đã cập nhật vào bảng.`,
        });
      }
      setShowAuditModal(false);
      await fetchData();
    } catch (err: any) {
      setAuditNotice({ type: 'error', text: err.message || 'Lỗi khi đối soát hóa đơn' });
    } finally {
      setAuditing(false);
    }
  };


  const filteredInvoices = invoices.filter((inv) => {
    const matchStatus = filterStatus === 'ALL' ? true : inv.math_status === filterStatus;
    const matchSearch =
      search === '' ||
      inv.invoice_number.toLowerCase().includes(search.toLowerCase()) ||
      inv.seller_name.toLowerCase().includes(search.toLowerCase()) ||
      inv.buyer_name.toLowerCase().includes(search.toLowerCase());
    return matchStatus && matchSearch;
  });

  const validCount = invoices.filter((i) => i.math_status === 'VALIDATED').length;
  const flagCount = invoices.filter((i) => i.math_status === 'DISCREPANCY_FLAGGED').length;
  const totalVerifiedAmount = invoices
    .filter((i) => i.math_status === 'VALIDATED')
    .reduce((sum, i) => sum + Number(i.total_amount || 0), 0);

  return (
    <div className="space-y-6">

      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-6 rounded-2xl border border-rose-100 shadow-sm">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Kết Quả Đối Soát Hóa Đơn Tự Động</h1>
          <p className="text-sm text-slate-500 mt-1">
            Kế toán theo dõi kết quả đối soát hóa đơn tự động: kiểm tra Tiền hàng + VAT = Tổng thanh toán.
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
              title="Đối soát hóa đơn qua Gemini (n8n)"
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
              title="Đối soát hóa đơn bằng AI Local (Ollama)"
            >
              🧠 AI Local
            </button>
          </div>
          <button
            onClick={() => setShowAuditModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-r from-rose-500 to-pink-500 hover:from-rose-600 hover:to-pink-600 text-white text-xs sm:text-sm font-bold transition shadow-md shadow-rose-200 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Đối Soát Hóa Đơn</span>
          </button>
          <button
            onClick={fetchData}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-rose-50 border border-rose-200 text-slate-700 text-xs sm:text-sm font-medium transition shadow-xs cursor-pointer"
            title="Tải lại dữ liệu"
          >
            <RefreshCw className="w-4 h-4 text-rose-500" />
            <span>Làm Mới</span>
          </button>
        </div>
      </div>

      {auditNotice && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs font-medium flex items-center justify-between ${
            auditNotice.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <span>{auditNotice.text}</span>
          <button onClick={() => setAuditNotice(null)} className="p-1 hover:opacity-70 cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-rose-100/60 shadow-sm">
          <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Tổng Số Chứng Từ OCR</div>
          <div className="text-2xl font-black text-slate-900 mt-2">{invoices.length}</div>
          <div className="text-xs text-slate-400 mt-1">Đã đọc tự động bằng AI</div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-rose-100/60 shadow-sm">
          <div className="text-xs font-semibold text-emerald-600 uppercase tracking-wider">Chứng Từ Khớp 100%</div>
          <div className="text-2xl font-black text-emerald-600 mt-2">{validCount}</div>
          <div className="text-xs text-emerald-600/80 mt-1 font-semibold flex items-center gap-1">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Đã ghi sổ kế toán nội bộ</span>
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-rose-100/60 shadow-sm">
          <div className="text-xs font-semibold text-rose-600 uppercase tracking-wider">Sai Lệch Số Học / Báo Động</div>
          <div className="text-2xl font-black text-rose-600 mt-2">{flagCount}</div>
          <div className="text-xs text-rose-600/80 mt-1 font-semibold flex items-center gap-1">
            <AlertCircle className="w-3.5 h-3.5" />
            <span>Đã gửi cảnh báo Kế toán trưởng</span>
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-rose-100/60 shadow-sm">
          <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Tổng Tiền Quyết Toán Hợp Lệ</div>
          <div className="text-2xl font-black text-slate-900 mt-2">
            {totalVerifiedAmount.toLocaleString('vi-VN')} <span className="text-sm font-normal text-slate-500">VNĐ</span>
          </div>
          <div className="text-xs text-slate-400 mt-1">Chứng từ sẵn sàng thanh toán</div>
        </div>
      </div>

      {/* Header & Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-3">
        <div className="font-semibold text-sm pb-2 border-b-2 border-rose-600 text-rose-600 flex items-center gap-1.5 w-fit">
          <FileText className="w-4 h-4" />
          <span>Danh Sách Hóa Đơn ({invoices.length})</span>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Tìm số HĐ, đơn vị..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 text-xs focus:outline-none focus:border-rose-400"
            />
          </div>
          {(['ALL', 'VALIDATED', 'DISCREPANCY_FLAGGED'] as const).map((st) => (
            <button
              key={st}
              onClick={() => setFilterStatus(st)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                filterStatus === st ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {st === 'ALL' ? 'Tất cả' : st === 'VALIDATED' ? 'Hợp lệ' : 'Sai lệch'}
            </button>
          ))}
        </div>
      </div>

      {/* Main Table Content */}
      <div className="bg-white rounded-2xl border border-rose-100/70 shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-12 text-center text-slate-400">Đang tải dữ liệu hóa đơn kế toán...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50/80 text-slate-600 font-semibold border-b border-slate-200">
                <tr>
                  <th className="px-5 py-3.5">Số Hóa Đơn</th>
                  <th className="px-5 py-3.5">Đơn Vị Phát Hành (MST)</th>
                  <th className="px-5 py-3.5">Khách Hàng Nhận</th>
                  <th className="px-5 py-3.5">Tiền Hàng / VAT</th>
                  <th className="px-5 py-3.5">Tổng Thanh Toán</th>
                  <th className="px-5 py-3.5">Kiểm Tra Hợp Lệ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredInvoices.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-5 py-10 text-center text-slate-400">
                      Không tìm thấy chứng từ hóa đơn nào.
                    </td>
                  </tr>
                ) : (
                  filteredInvoices.map((inv) => {
                    const isOk = inv.math_status === 'VALIDATED' && inv.guardrail_passed !== false;
                    return (
                      <tr key={inv.id} className="hover:bg-rose-50/20 transition">
                        <td className="px-5 py-4">
                          <div className="font-bold text-slate-900 font-mono">{inv.invoice_number}</div>
                          <div className="text-xs text-slate-400">
                            {new Date(inv.issue_date).toLocaleDateString('vi-VN')}
                          </div>
                        </td>
                        <td className="px-5 py-4">
                          <div className="font-semibold text-slate-800">{inv.seller_name}</div>
                          <div className="text-xs font-mono text-slate-500">MST: {inv.seller_tax_id}</div>
                        </td>
                        <td className="px-5 py-4">
                          <div className="text-slate-800 font-medium">{inv.buyer_name}</div>
                          <div className="text-xs text-slate-400">{inv.buyer_email || 'N/A'}</div>
                        </td>
                        <td className="px-5 py-4 text-xs font-mono">
                          <div>Hàng: {Number(inv.subtotal).toLocaleString('vi-VN')} đ</div>
                          <div className="text-slate-400">
                            VAT ({inv.vat_rate_pct ?? 10}%): {Number(inv.vat_amount).toLocaleString('vi-VN')} đ
                          </div>
                        </td>
                        <td className="px-5 py-4">
                          <div className="font-bold text-slate-900 font-mono">
                            {Number(inv.total_amount).toLocaleString('vi-VN')} VNĐ
                          </div>
                          {inv.discrepancy > 1 && (
                            <div className="text-xs text-rose-600 font-bold mt-0.5">
                              Lệch: {Number(inv.discrepancy).toLocaleString('vi-VN')} đ
                            </div>
                          )}
                        </td>
                        <td className="px-5 py-4">
                          {isOk ? (
                            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                              <CheckCircle2 className="w-3.5 h-3.5" /> Hợp Lệ (Khớp 100%)
                            </span>
                          ) : (
                            <div className="space-y-1">
                              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-rose-100 text-rose-800 border border-rose-200">
                                <XCircle className="w-3.5 h-3.5" /> Cảnh Báo Sai Lệch
                              </span>
                              {inv.guardrail_issues && inv.guardrail_issues.length > 0 && (
                                <div className="text-[11px] text-rose-600 max-w-xs leading-snug">
                                  {inv.guardrail_issues[0]}
                                </div>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showAuditModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-rose-100 shadow-2xl max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-bold text-slate-900 text-base">Đối Soát Hóa Đơn VAT</h3>
                <p className="text-xs text-slate-500">
                  Đang dùng chế độ: <b>{aiEngineMode === 'qwen_self_hosted' ? '🧠 AI Local' : '✨ Gemini (n8n)'}</b>
                </p>
              </div>
              <button onClick={() => setShowAuditModal(false)} className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setAuditSubject('Hóa đơn VAT hợp lệ HD-2026-009');
                  setAuditSellerName('Công ty CP Phần Mềm VKU');
                  setAuditTaxId('0401987654');
                  setAuditBody('Kính gửi Kế toán, gửi hóa đơn HD-2026-009 (MST: 0401987654). Tiền hàng: 10.000.000 đ. VAT (10%): 1.000.000 đ. Tổng thanh toán: 11.000.000 đ.');
                }}
                className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-semibold hover:bg-emerald-100 cursor-pointer"
              >
                Mẫu Hợp Lệ (10tr + 1tr = 11tr)
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuditSubject('Kiểm tra hóa đơn HD-AUDIT-009');
                  setAuditSellerName('Công ty Thiết Bị An Phát');
                  setAuditTaxId('0401999888');
                  setAuditBody('Kính gửi Kế toán, gửi hóa đơn HD-AUDIT-009 (MST: 0401999888). Tiền hàng: 10.000.000 đ. VAT (10%): 1.000.000 đ. Tổng thanh toán: 15.000.000 đ.');
                }}
                className="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 text-xs font-semibold hover:bg-rose-100 cursor-pointer"
              >
                Mẫu Sai Lệch (10tr + 1tr != 15tr)
              </button>
            </div>

            <form onSubmit={handleRunInvoiceAudit} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Đơn vị phát hành</label>
                  <input
                    type="text"
                    required
                    value={auditSellerName}
                    onChange={(e) => setAuditSellerName(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-rose-400"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Mã số thuế</label>
                  <input
                    type="text"
                    required
                    value={auditTaxId}
                    onChange={(e) => setAuditTaxId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono focus:outline-none focus:border-rose-400"
                  />
                </div>
              </div>
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Tiêu đề chứng từ</label>
                <input
                  type="text"
                  required
                  value={auditSubject}
                  onChange={(e) => setAuditSubject(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-rose-400"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Nội dung hóa đơn (Tiền hàng, VAT, Tổng tiền)</label>
                <textarea
                  rows={4}
                  required
                  value={auditBody}
                  onChange={(e) => setAuditBody(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-rose-400"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAuditModal(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 font-semibold hover:bg-slate-50 cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={auditing}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold disabled:opacity-50 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{auditing ? 'Đang đối soát...' : 'Chạy Đối Soát'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
