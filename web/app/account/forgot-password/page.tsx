'use client';
import { FormEvent, useState } from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { SiteFooter, SiteHeader } from '../../_components/SiteChrome';
import '../account.css';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api';

export default function ForgotPassword() {
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    const f = new FormData(e.currentTarget);
    try {
      const r = await fetch(`${API}/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: f.get('email') }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.message ?? 'Không gửi được yêu cầu.');
      setMessage(d.message ?? 'Đã tiếp nhận yêu cầu đặt lại mật khẩu.');
    } catch (x) {
      setError(x instanceof Error ? x.message : 'Lỗi kết nối.');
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
          <span /> KHÔI PHỤC TÀI KHOẢN
        </div>
        <h1>Quên mật khẩu</h1>
        <label className="fieldGroup">
          <span>Email đã đăng ký</span>
          <input className="fieldControl" type="email" name="email" required autoComplete="email" placeholder="ban@example.com" />
        </label>
        <button className="button crimson" type="submit" disabled={busy}>
          <span>{busy ? 'Đang xử lý…' : 'Gửi yêu cầu đặt lại'}</span>
          <ArrowRight size={16} aria-hidden="true" />
        </button>
        {error && <p className="alertError" role="alert">{error}</p>}
        {message && <p className="alertSuccess" role="status">{message}</p>}
        <Link className="textLink" href="/account/login">
          ← Quay lại đăng nhập
        </Link>
        </form>
      </main>
      <SiteFooter />
    </>
  );
}
