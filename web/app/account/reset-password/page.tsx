'use client';
import { FormEvent, useState } from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { SiteFooter, SiteHeader } from '../../_components/SiteChrome';
import '../account.css';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api';

export default function ResetPassword() {
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    const f = new FormData(e.currentTarget);
    const token = new URLSearchParams(window.location.search).get('token') || String(f.get('token') ?? '');
    try {
      const r = await fetch(`${API}/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, newPassword: f.get('newPassword') }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.message ?? 'Không đặt lại được mật khẩu.');
      setMessage('Đã cập nhật mật khẩu mới thành công.');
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
          <span /> ĐẶT LẠI MẬT KHẨU
        </div>
        <h1>Mật khẩu mới</h1>
        <label className="fieldGroup">
          <span>Mã xác nhận (Token)</span>
          <input className="fieldControl" name="token" required minLength={16} placeholder="Nhập mã đặt lại từ email" />
        </label>
        <label className="fieldGroup">
          <span>Mật khẩu mới (tối thiểu 12 ký tự)</span>
          <input className="fieldControl" type="password" name="newPassword" required minLength={12} autoComplete="new-password" />
        </label>
        <button className="button crimson" type="submit" disabled={busy}>
          <span>{busy ? 'Đang cập nhật…' : 'Xác nhận đổi mật khẩu'}</span>
          <ArrowRight size={16} aria-hidden="true" />
        </button>
        {error && <p className="alertError" role="alert">{error}</p>}
        {message && <p className="alertSuccess" role="status">{message}</p>}
        <Link className="textLink" href="/account/login">
          ← Đăng nhập ngay
        </Link>
        </form>
      </main>
      <SiteFooter />
    </>
  );
}
