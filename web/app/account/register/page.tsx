'use client';
import { FormEvent, useState } from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { SiteFooter, SiteHeader } from '../../_components/SiteChrome';
import { setAccessToken } from '../../_lib/apiFetch';
import '../account.css';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api';

export default function Register() {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const f = new FormData(e.currentTarget);
    try {
      const r = await fetch(`${API}/auth/register`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: f.get('email'),
          fullName: f.get('fullName'),
          phone: f.get('phone'),
          password: f.get('password'),
        }),
      });
      const d = (await r.json()) as { message?: string | string[]; accessToken?: string };
      if (!r.ok) throw new Error(Array.isArray(d.message) ? d.message.join(', ') : d.message ?? 'Đăng ký không thành công');
      setAccessToken(d.accessToken);
      window.location.assign('/account');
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
        <h1>Tạo tài khoản</h1>
        <label className="fieldGroup">
          <span>Họ và tên</span>
          <input className="fieldControl" name="fullName" required minLength={2} maxLength={120} autoComplete="name" placeholder="Nguyễn Văn A" />
        </label>
        <label className="fieldGroup">
          <span>Số điện thoại</span>
          <input className="fieldControl" name="phone" required minLength={9} maxLength={24} autoComplete="tel" placeholder="09xx xxx xxx" />
        </label>
        <label className="fieldGroup">
          <span>Email</span>
          <input className="fieldControl" type="email" name="email" required autoComplete="email" placeholder="ban@example.com" />
        </label>
        <label className="fieldGroup">
          <span>Mật khẩu (tối thiểu 12 ký tự)</span>
          <input className="fieldControl" type="password" name="password" required minLength={12} maxLength={256} autoComplete="new-password" />
        </label>
        <button className="button crimson" type="submit" disabled={busy}>
          <span>{busy ? 'Đang tạo tài khoản…' : 'Đăng ký'}</span>
          <ArrowRight size={16} aria-hidden="true" />
        </button>
        {error && <p className="alertError" role="alert">{error}</p>}
        <Link className="textLink" href="/account/login">
          Đã có tài khoản? Đăng nhập →
        </Link>
        </form>
      </main>
      <SiteFooter />
    </>
  );
}
