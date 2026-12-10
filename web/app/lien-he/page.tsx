'use client';
import { FormEvent, useEffect, useState } from 'react';
import { ArrowRight, Mail, MapPin, Phone } from 'lucide-react';
import { SiteFooter, SiteHeader } from '../_components/SiteChrome';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api';
const TURNSTILE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? '';

export default function ContactPage() {
  const [message, setMessage] = useState('');
  const [isError, setIsError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [captchaToken, setCaptchaToken] = useState('');
  const [plateNumber, setPlateNumber] = useState('');
  const [contactMeta, setContactMeta] = useState<{ hotline: string; email: string }>({
    hotline: '0901 888 686',
    email: 'lienhe@khobiensodep.local',
  });
  const [branches, setBranches] = useState<{ id: string; name: string }[]>([]);

  useEffect(() => {
    try {
      const p = new URLSearchParams(window.location.search).get('plate');
      if (p) setPlateNumber(p);
    } catch {
      // ignore
    }
    void Promise.allSettled([
      fetch(`${API}/public/settings`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)),
      fetch(`${API}/public/branches`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)),
    ]).then(([stRes, brRes]) => {
      if (stRes.status === 'fulfilled' && stRes.value && typeof stRes.value === 'object') {
        const s = stRes.value as { hotline?: string; email?: string };
        setContactMeta({
          hotline: s.hotline || '0901 888 686',
          email: s.email || 'lienhe@khobiensodep.local',
        });
      }
      if (brRes.status === 'fulfilled' && Array.isArray(brRes.value)) {
        setBranches(brRes.value as { id: string; name: string }[]);
      }
    });
  }, []);

  useEffect(() => {
    if (!TURNSTILE_KEY) return;
    let widget: string | undefined;
    const render = () => {
      if (window.turnstile && !widget) {
        widget = window.turnstile.render('#contact-turnstile', {
          sitekey: TURNSTILE_KEY,
          callback: setCaptchaToken,
          'expired-callback': () => setCaptchaToken(''),
        });
      }
    };
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.defer = true;
    script.onload = render;
    document.head.append(script);
    return () => {
      script.remove();
    };
  }, []);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!captchaToken) {
      setIsError(true);
      setMessage(
        TURNSTILE_KEY
          ? 'Vui lòng hoàn thành bước xác minh CAPTCHA.'
          : 'Biểu mẫu chưa cấu hình CAPTCHA. Vui lòng gọi trực tiếp hotline.',
      );
      return;
    }
    setBusy(true);
    setMessage('');
    setIsError(false);
    const form = new FormData(e.currentTarget);
    try {
      const res = await fetch(`${API}/consultations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: form.get('name'),
          phone: form.get('phone'),
          email: form.get('email') || undefined,
          province: form.get('province') || undefined,
          vehicleType: form.get('vehicleType') || undefined,
          plateNumber: plateNumber.trim() || undefined,
          budgetRange: form.get('budgetRange') || undefined,
          contactMethod: form.get('contactMethod') || undefined,
          message: form.get('message') || undefined,
          captchaToken,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(Array.isArray(data.message) ? data.message.join(', ') : data.message ?? 'Không gửi được yêu cầu.');
      }
      setMessage('Yêu cầu tư vấn đã được ghi nhận. Chuyên viên sẽ liên hệ lại sớm nhất.');
      e.currentTarget.reset();
    } catch (err) {
      setIsError(true);
      setMessage(err instanceof Error ? err.message : 'Lỗi kết nối.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <SiteHeader />
      <main id="main-content" tabIndex={-1}>
        <section className="wrap pageSection twoColGrid">
          <div>
            <div className="eyebrow">
              <span /> LIÊN HỆ &amp; TƯ VẤN
            </div>
            <h1>
              Tìm biển số <em>theo yêu cầu</em>
            </h1>
            <p className="pageLead">
              Để lại thông tin dãy số, tỉnh thành và khoảng ngân sách mong muốn. Đội ngũ tư vấn sẽ kiểm tra kho và phản hồi minh bạch.
            </p>

            <div style={{ display: 'grid', gap: '14px', fontSize: '15px' }}>
              <div className="placeLocation">
                <Phone size={18} aria-hidden="true" />
                <span>
                  Hotline: <a href={`tel:${contactMeta.hotline.replace(/\s+/g, '')}`}><b>{contactMeta.hotline}</b></a>
                </span>
              </div>
              <div className="placeLocation">
                <Mail size={18} aria-hidden="true" />
                <span>Email: {contactMeta.email}</span>
              </div>
              <div className="placeLocation">
                <MapPin size={18} aria-hidden="true" />
                <span>
                  {branches.length > 0
                    ? `Chi nhánh: ${branches.map((b) => b.name).join(' · ')}`
                    : 'Chi nhánh TP. Hồ Chí Minh & Hà Nội'}
                </span>
              </div>
            </div>

            <div className="surfaceMuted" style={{ marginTop: '28px' }}>
              <b style={{ display: 'block', marginBottom: '10px' }}>Câu hỏi thường gặp</b>
              <details style={{ marginBottom: '10px' }}>
                <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Thủ tục giao dịch có đảm bảo đúng quy định?</summary>
                <p style={{ fontSize: '14px', marginTop: '6px' }}>
                  Mọi giao dịch chỉ được thực hiện khi hồ sơ và điều kiện pháp lý được xác minh theo quy định hiện hành.
                </p>
              </details>
              <details>
                <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Có cần đăng nhập để gửi yêu cầu tư vấn không?</summary>
                <p style={{ fontSize: '14px', marginTop: '6px' }}>
                  Không, bạn có thể gửi trực tiếp biểu mẫu bên cạnh mà không cần tài khoản.
                </p>
              </details>
            </div>
          </div>

          <form onSubmit={onSubmit} className="surfaceCard" style={{ display: 'grid', gap: '14px' }}>
            <label className="fieldGroup">
              <span>Họ và tên *</span>
              <input className="fieldControl" name="name" required minLength={2} placeholder="Nguyễn Văn A" />
            </label>
            <div className="filterPair">
              <label className="fieldGroup">
                <span>Số điện thoại *</span>
                <input className="fieldControl" name="phone" type="tel" inputMode="numeric" autoComplete="tel" required pattern="[0-9]{10}" placeholder="0912345678" title="Vui lòng nhập đúng 10 chữ số, ví dụ 0912345678." />
              </label>
              <label className="fieldGroup">
                <span>Email</span>
                <input className="fieldControl" name="email" type="email" placeholder="email@example.com" />
              </label>
            </div>
            <div className="filterPair">
              <label className="fieldGroup">
                <span>Tỉnh thành</span>
                <input className="fieldControl" name="province" placeholder="TP.HCM, Hà Nội…" />
              </label>
              <label className="fieldGroup">
                <span>Loại xe</span>
                <select className="fieldControl" name="vehicleType">
                  <option value="">Tất cả</option>
                  <option value="CAR">Ô tô</option>
                  <option value="MOTORBIKE">Xe máy</option>
                </select>
              </label>
            </div>
            <div className="filterPair">
              <label className="fieldGroup">
                <span>Dãy số mong muốn</span>
                <input
                  className="fieldControl"
                  name="plateNumber"
                  value={plateNumber}
                  onChange={(e) => setPlateNumber(e.target.value)}
                  placeholder="VD: *888, 68…"
                />
              </label>
              <label className="fieldGroup">
                <span>Ngân sách dự kiến</span>
                <input className="fieldControl" name="budgetRange" placeholder="VD: 100 - 300 triệu" />
              </label>
            </div>
            <label className="fieldGroup">
              <span>Nội dung yêu cầu</span>
              <textarea className="fieldControl" name="message" rows={3} placeholder="Ghi chú thêm…" style={{ height: 'auto' }} />
            </label>
            <div id="contact-turnstile" aria-label="Xác minh CAPTCHA" />
            <button className="button gold" type="submit" disabled={busy}>
              <span>{busy ? 'Đang gửi…' : 'Gửi yêu cầu tư vấn'}</span>
              <ArrowRight size={16} aria-hidden="true" />
            </button>
            {message && (
              <p className={isError ? 'alertError' : 'alertSuccess'} role={isError ? 'alert' : 'status'}>
                {message}
              </p>
            )}
          </form>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
