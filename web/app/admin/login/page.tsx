'use client';
import { FormEvent, useEffect, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { ArrowRight, ShieldCheck } from 'lucide-react';
import { apiFetch, clearAccessToken, setAccessToken } from '../../_lib/apiFetch';
import { isStaffRole } from '../../_lib/adminRoles';
import siteLogo from '../../../logo/logo.png';
import '../admin.css';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api';

export default function AdminLogin() {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);

  useEffect(() => {
    let active = true;

    async function checkSession() {
      setCheckingSession(true);
      try {
        const response = await apiFetch('/auth/me');
        if (response.ok) {
          const user = await response.json() as { roles?: { slug: string }[] };
          if (active && user.roles?.some(role => isStaffRole(role.slug))) {
            window.location.replace('/admin');
            return;
          }
        }
      } catch {
        // Show the login form when a session cannot be restored.
      }
      if (active) setCheckingSession(false);
    }

    function restoreFromHistory(event: PageTransitionEvent) {
      if (event.persisted) void checkSession();
    }

    void checkSession();
    window.addEventListener('pageshow', restoreFromHistory);
    return () => {
      active = false;
      window.removeEventListener('pageshow', restoreFromHistory);
    };
  }, []);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const f = new FormData(e.currentTarget);
    try {
      const r = await fetch(`${API}/auth/login`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: f.get('email'),
          password: f.get('password'),
        }),
      });
      if (!r.ok) {
        const errPayload = await r.json().catch(() => ({}));
        throw new Error(errPayload.message ?? 'Email hoặc mật khẩu không chính xác.');
      }
      const u = (await r.json()) as { roles?: string[]; accessToken?: string };
      if (!u.roles?.some(isStaffRole)) {
        clearAccessToken();
        throw new Error('Tài khoản không có quyền truy cập khu vực quản trị.');
      }
      setAccessToken(u.accessToken);
      window.location.replace('/admin');
    } catch (x) {
      setError(x instanceof Error ? x.message : 'Không kết nối được máy chủ.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="adminShell">
      <Link href="/" className="adminBrand" aria-label="thienbiensodep.vn">
        <Image src={siteLogo} alt="thienbiensodep.vn" width={162} height={53} className="adminBrandLogo" priority />
      </Link>

      {checkingSession ? <p className="adminLogin" role="status">Đang kiểm tra phiên đăng nhập…</p> : <form className="adminLogin" onSubmit={submit}>
        <div className="eyebrow">
          <span /> KHU VỰC QUẢN TRỊ
        </div>
        <h1>Đăng nhập hệ thống</h1>
        <p>Sử dụng tài khoản nội bộ được phân quyền để quản lý kho số và giao dịch.</p>

        <label>
          <span>Email quản trị</span>
          <input required type="email" name="email" autoComplete="username" placeholder="admin@example.com" />
        </label>

        <label>
          <span>Mật khẩu</span>
          <input required type="password" name="password" autoComplete="current-password" />
        </label>

        <button className="admBtn admBtnPrimary" type="submit" disabled={busy}>
          <span>{busy ? 'Đang xác thực…' : 'Đăng nhập quản trị'}</span>
          <ArrowRight size={16} aria-hidden="true" />
        </button>

        {error && (
          <p className="adminError" role="alert">
            {error}
          </p>
        )}
      </form>}

      <footer className="placeLocation">
        <ShieldCheck size={15} aria-hidden="true" />
        <span>Mọi phiên đăng nhập quản trị được ghi nhận trong nhật ký bảo mật.</span>
      </footer>
    </main>
  );
}
