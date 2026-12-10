'use client';
import { FormEvent, useState } from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { SiteFooter, SiteHeader } from '../../_components/SiteChrome';
import { setAccessToken } from '../../_lib/apiFetch';
import '../account.css';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api';

export default function Login() {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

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
        body: JSON.stringify({ email: f.get('email'), password: f.get('password') }),
      });
      const d = (await r.json()) as { message?: string; accessToken?: string };
      if (!r.ok) throw new Error(d.message ?? 'Đăng nhập không thành công');
      setAccessToken(d.accessToken);
      const next = new URLSearchParams(window.location.search).get('next') || '/account';
      window.location.assign(next.startsWith('/') ? next : '/account');
    } catch (x) {
      setError(x instanceof Error ? x.message : 'Không kết nối được máy chủ.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <SiteHeader />
      <main id="main-content" tabIndex={-1} className="accountShell">
        <form className="accountFormCard" onSubmit={submit}>
        <div className="eyebrow">
          <span /> TÀI KHOẢN KHÁCH HÀNG
        </div>
        <h1>Chào mừng trở lại</h1>
        <label className="fieldGroup">
          <span>Email</span>
          <input className="fieldControl" type="email" name="email" required autoComplete="email" placeholder="ban@example.com" />
        </label>
        <label className="fieldGroup">
          <span>Mật khẩu</span>
          <input className="fieldControl" type="password" name="password" required autoComplete="current-password" />
        </label>
        <button className="button crimson" type="submit" disabled={busy}>
          <span>{busy ? 'Đang đăng nhập…' : 'Đăng nhập'}</span>
          <ArrowRight size={16} aria-hidden="true" />
        </button>
        {error && <p className="alertError" role="alert">{error}</p>}
        <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
          <Link className="textLink" href="/account/register">
            Đăng ký tài khoản →
          </Link>
          <Link className="textLink" href="/account/forgot-password">
            Quên mật khẩu?
          </Link>
        </div>
        </form>
      </main>
      <SiteFooter />
    </>
  );
}
