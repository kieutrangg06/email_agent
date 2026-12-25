'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Mail,
  CheckCircle,
  BarChart2,
  Users,
  FileText,
  Bell,
  LogIn,
  LogOut,
  UserCheck,
  LayoutDashboard,
  AlertTriangle,
  Cpu,
  Megaphone,
  Globe,
} from 'lucide-react';
import { API_BASE_URL } from '../lib/api';

type SystemStatus = 'checking' | 'online' | 'db_down' | 'offline';

interface AiStatusInfo {
  active_provider: 'ollama-local' | 'gemini-cloud';
  local_ollama_available: boolean;
  local_endpoint?: string | null;
  default_local_model: string;
}

export function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [userName, setUserName] = useState('');
  const [mounted, setMounted] = useState(false);
  const [systemStatus, setSystemStatus] = useState<SystemStatus>('checking');
  const [dbError, setDbError] = useState<string | null>(null);
  const [aiStatus, setAiStatus] = useState<AiStatusInfo | null>(null);

  const checkAuth = () => {
    if (typeof window === 'undefined') return;
    const token = localStorage.getItem('auth_token') || localStorage.getItem('token');
    const userStr = localStorage.getItem('user');
    if (token && token.split('.').length === 3) {
      setIsLoggedIn(true);
      if (userStr) {
        try {
          const parsed = JSON.parse(userStr);
          setUserName(parsed.full_name || parsed.name || parsed.email?.split('@')[0] || 'User');
        } catch {
          setUserName('Admin');
        }
      } else {
        setUserName('Admin');
      }
    } else {
      if (token) {
        localStorage.removeItem('auth_token');
        localStorage.removeItem('token');
        localStorage.removeItem('user');
      }
      setIsLoggedIn(false);
      setUserName('');
    }
  };

  useEffect(() => {
    setMounted(true);
    checkAuth();

    const handleAuthChange = () => checkAuth();
    window.addEventListener('storage', handleAuthChange);
    window.addEventListener('auth-changed', handleAuthChange);

    return () => {
      window.removeEventListener('storage', handleAuthChange);
      window.removeEventListener('auth-changed', handleAuthChange);
    };
  }, []);

  useEffect(() => {
    let active = true;
    const checkHealth = async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/api/v1/health`, { cache: 'no-store' });
        if (!res.ok) {
          if (active) {
            setSystemStatus('offline');
            setDbError(`Backend HTTP ${res.status}`);
          }
          return;
        }
        const data = await res.json();
        if (!active) return;
        if (data?.db === 'disconnected' || data?.status === 'degraded') {
          setSystemStatus('db_down');
          setDbError(data?.db_error || 'Không thể kết nối cơ sở dữ liệu PostgreSQL/Supabase');
        } else {
          setSystemStatus('online');
          setDbError(null);
        }

        try {
          const aiRes = await fetch(`${API_BASE_URL}/api/v1/ai/status`, { cache: 'no-store' });
          if (aiRes.ok && active) {
            const aiData = await aiRes.json();
            setAiStatus(aiData);
          }
        } catch {
          // Ignore optional AI status error
        }
      } catch {
        if (active) {
          setSystemStatus('offline');
          setDbError('Không thể kết nối Backend API');
        }
      }
    };

    checkHealth();
    const timer = setInterval(checkHealth, 30000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  const handleLogout = () => {
    if (typeof window !== 'undefined') {
      localStorage.removeItem('auth_token');
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      window.dispatchEvent(new Event('auth-changed'));
    }
    setIsLoggedIn(false);
    setUserName('');
    router.push('/login');
  };

  const navLinks = [
    {
      href: '/tickets',
      label: 'Hộp Thư',
      icon: Mail,
      activeColor: 'text-rose-600 bg-rose-50 border-rose-200/80',
      iconColor: 'text-rose-500',
    },
    {
      href: '/approval',
      label: 'Duyệt Thư',
      icon: CheckCircle,
      activeColor: 'text-indigo-600 bg-indigo-50 border-indigo-200/80',
      iconColor: 'text-indigo-500',
    },
    {
      href: '/analytics',
      label: 'Báo Cáo',
      icon: BarChart2,
      activeColor: 'text-emerald-600 bg-emerald-50 border-emerald-200/80',
      iconColor: 'text-emerald-500',
    },
    {
      href: '/crm',
      label: 'CRM Leads',
      icon: Users,
      activeColor: 'text-amber-600 bg-amber-50 border-amber-200/80',
      iconColor: 'text-amber-500',
    },
    {
      href: '/campaigns',
      label: 'Template & Chiến Dịch',
      icon: Megaphone,
      activeColor: 'text-blue-600 bg-blue-50 border-blue-200/80',
      iconColor: 'text-blue-500',
    },
    {
      href: '/landing',
      label: 'Landing Page',
      icon: Globe,
      activeColor: 'text-cyan-600 bg-cyan-50 border-cyan-200/80',
      iconColor: 'text-cyan-500',
    },
    {
      href: '/invoices',
      label: 'Hóa Đơn & OCR',
      icon: FileText,
      activeColor: 'text-purple-600 bg-purple-50 border-purple-200/80',
      iconColor: 'text-purple-500',
    },
  ];

  return (
    <>
    <header className="border-b border-rose-150 bg-white/85 backdrop-blur-md sticky top-0 z-50 shadow-sm shadow-rose-100/30">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-2 sm:gap-4">
        {/* Brand */}
        <Link href="/" className="flex items-center space-x-3 group shrink-0">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-rose-500 via-pink-500 to-rose-400 flex items-center justify-center font-bold text-white shadow-md shadow-rose-200 group-hover:scale-105 transition">
            <Mail className="w-5 h-5 text-white" />
          </div>
          <div className="flex flex-col">
            <span className="font-extrabold text-base text-slate-800 tracking-tight flex items-center gap-1.5">
              Email AI CRM
            </span>
            <span className="text-[11px] text-slate-400 font-medium hidden sm:inline">
              Enterprise Helpdesk &amp; CRM Platform
            </span>
          </div>
        </Link>

        {/* Center Navigation Links */}
        <nav className="hidden md:flex items-center space-x-1 lg:space-x-1.5 text-xs lg:text-sm overflow-x-auto">
          {navLinks.map((link) => {
            const Icon = link.icon;
            const isActive = pathname === link.href;
            return (
              <Link
                key={link.href}
                href={link.href}
                className={`px-2.5 lg:px-3 py-1.5 rounded-lg transition font-semibold flex items-center gap-1.5 border ${
                  isActive
                    ? link.activeColor
                    : 'text-slate-700 border-transparent hover:bg-slate-100/80 hover:text-slate-900'
                }`}
              >
                <Icon className={`w-4 h-4 ${isActive ? '' : link.iconColor}`} />
                <span>{link.label}</span>
              </Link>
            );
          })}
        </nav>

        {/* Right Status Badge */}
        <div className="flex items-center space-x-2 shrink-0">
          {aiStatus && (
            <div
              title={
                aiStatus.local_ollama_available
                  ? `Đang kết nối Ollama (${aiStatus.default_local_model}) tại ${aiStatus.local_endpoint || 'localhost'}`
                  : 'Môi trường Cloud sử dụng Google Gemini API qua n8n'
              }
              className={`hidden lg:flex items-center gap-1.5 px-2.5 py-1.5 rounded-full border text-xs font-semibold ${
                aiStatus.local_ollama_available
                  ? 'bg-indigo-50 border-indigo-200 text-indigo-700'
                  : 'bg-sky-50 border-sky-200 text-sky-700'
              }`}
            >
              <Cpu className="w-3.5 h-3.5" />
              <span>
                {aiStatus.local_ollama_available
                  ? `AI Local: ${aiStatus.default_local_model}`
                  : 'AI: Gemini Cloud'}
              </span>
            </div>
          )}
          {systemStatus === 'online' && (
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-semibold">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
              <span className="hidden sm:inline">Hệ Thống Trực Tuyến</span>
            </div>
          )}
          {systemStatus === 'checking' && (
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-50 border border-amber-200 text-amber-700 text-xs font-semibold">
              <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse"></span>
              <span className="hidden sm:inline">Đang Kết Nối...</span>
            </div>
          )}
          {systemStatus === 'db_down' && (
            <div
              title={dbError || 'Mất kết nối CSDL'}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold"
            >
              <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse"></span>
              <span className="hidden sm:inline">Mất Kết Nối CSDL</span>
            </div>
          )}
          {systemStatus === 'offline' && (
            <div
              title={dbError || 'Backend đang khởi động hoặc ngoại tuyến'}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-100 border border-slate-300 text-slate-700 text-xs font-semibold"
            >
              <span className="w-2 h-2 rounded-full bg-slate-500"></span>
              <span className="hidden sm:inline">Server Đang Ngủ</span>
            </div>
          )}
          {mounted &&
            (isLoggedIn ? (
              <button
                type="button"
                onClick={handleLogout}
                title={`Đang đăng nhập: ${userName} — Bấm để đăng xuất`}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-slate-100 hover:bg-rose-50 border border-slate-200 hover:border-rose-200 text-slate-700 hover:text-rose-700 text-xs font-semibold transition cursor-pointer"
              >
                <UserCheck className="w-3.5 h-3.5 text-emerald-600" />
                <span className="hidden xl:inline max-w-[90px] truncate">{userName}</span>
                <LogOut className="w-3.5 h-3.5" />
              </button>
            ) : (
              <Link
                href="/login"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-700 text-xs font-semibold transition"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Đăng Nhập</span>
              </Link>
            ))}
        </div>
      </div>

      {/* Mobile Subnavigation Row */}
      <div className="md:hidden flex items-center space-x-1 px-4 py-1.5 border-t border-rose-100/60 overflow-x-auto text-[11px] bg-white/70">
        <Link
          href="/"
          className={`px-2 py-1 rounded-md shrink-0 flex items-center gap-1 font-semibold ${
            pathname === '/' ? 'text-rose-600 bg-rose-50' : 'text-slate-600'
          }`}
        >
          <LayoutDashboard className="w-3.5 h-3.5 text-rose-500" />
          <span>Tổng Quan</span>
        </Link>
        {navLinks.map((link) => {
          const Icon = link.icon;
          const isActive = pathname === link.href;
          return (
            <Link
              key={link.href}
              href={link.href}
              className={`px-2 py-1 rounded-md shrink-0 flex items-center gap-1 font-semibold ${
                isActive ? 'text-rose-600 bg-rose-50' : 'text-slate-600'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{link.label}</span>
            </Link>
          );
        })}
      </div>
    </header>
    {systemStatus === 'db_down' && (
      <div
        role="alert"
        className="bg-rose-50 border-b border-rose-200 px-4 py-2.5 text-xs sm:text-sm text-rose-800"
      >
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>
              <strong>Cảnh báo Cơ sở dữ liệu:</strong> Backend không thể truy vấn PostgreSQL
              {typeof window !== 'undefined' &&
              !['localhost', '127.0.0.1'].includes(window.location.hostname)
                ? ' (Kiểm tra kết nối Supabase Pooler / DATABASE_URL hoặc xem Supabase Free Tier có tự tạm dừng sau 7 ngày không).'
                : ' (Hãy kiểm tra container PostgreSQL local đã chạy chưa qua ./run_all.sh).'}
            </span>
          </div>
          {dbError && (
            <code className="text-[11px] bg-rose-100/80 px-2 py-0.5 rounded text-rose-700">
              {dbError}
            </code>
          )}
        </div>
      </div>
    )}
    </>
  );
}
