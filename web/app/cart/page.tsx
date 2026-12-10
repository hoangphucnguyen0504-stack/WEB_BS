'use client';
import { FormEvent, useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Lock,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  Trash2,
} from 'lucide-react';
import { SiteFooter, SiteHeader } from '../_components/SiteChrome';
import { useCart } from '../_components/CartProvider';
import { apiFetch } from '../_lib/apiFetch';
import './cart.css';

declare global {
  interface Window {
    turnstile?: {
      render: (
        target: string,
        options: { sitekey: string; callback: (token: string) => void; 'expired-callback': () => void },
      ) => string;
    };
  }
}

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api';
const TURNSTILE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? '';

type CheckoutReceipt = {
  batchCode: string;
  intent: 'CONSULTATION' | 'HOLD_REQUEST';
  count: number;
  plates: { slug: string; number: string; price: string }[];
  message: string;
};

export default function CartPage() {
  const {
    snapshot,
    loading,
    authenticated,
    removePlate,
    toggleSelect,
    selectAll,
    removeUnavailable,
    clearAfterCheckout,
    refreshCart,
  } = useCart();

  const [intent, setIntent] = useState<'HOLD_REQUEST' | 'CONSULTATION'>('HOLD_REQUEST');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [province, setProvince] = useState('');
  const [contactMethod, setContactMethod] = useState('PHONE');
  const [note, setNote] = useState('');
  const [legalAck, setLegalAck] = useState(false);
  const [captchaToken, setCaptchaToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [receipt, setReceipt] = useState<CheckoutReceipt | null>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const successRef = useRef<HTMLHeadingElement>(null);
  const turnstileWidgetRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (!authenticated) return;
    void apiFetch('/auth/me')
      .then((r) => (r.ok ? r.json() : null))
      .then((me: { fullName?: string; phone?: string; email?: string } | null) => {
        if (!me) return;
        setName((prev) => prev || me.fullName || '');
        setPhone((prev) => prev || me.phone || '');
        setEmail((prev) => prev || me.email || '');
      })
      .catch(() => {});
  }, [authenticated]);

  useEffect(() => {
    if (authenticated || !TURNSTILE_KEY) return;
    const render = () => {
      if (window.turnstile && !turnstileWidgetRef.current && document.querySelector('#cart-turnstile')) {
        turnstileWidgetRef.current = window.turnstile.render('#cart-turnstile', {
          sitekey: TURNSTILE_KEY,
          callback: setCaptchaToken,
          'expired-callback': () => setCaptchaToken(''),
        });
      }
    };
    let script = document.querySelector<HTMLScriptElement>('#turnstile-script');
    if (!script) {
      script = document.createElement('script');
      script.id = 'turnstile-script';
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async = true;
      script.defer = true;
      script.onload = render;
      document.head.append(script);
    } else {
      script.addEventListener('load', render);
    }
    render();
    return () => {
      script?.removeEventListener('load', render);
    };
  }, [authenticated]);

  const selectedItems = snapshot.items.filter((i) => i.available && i.selected);
  const allAvailableSelected =
    snapshot.availableCount > 0 && selectedItems.length === snapshot.availableCount;

  async function handleRefresh() {
    setRefreshing(true);
    setError('');
    try {
      await refreshCart();
    } finally {
      setRefreshing(false);
    }
  }

  function focusError(msg: string) {
    setError(msg);
    setTimeout(() => errorRef.current?.focus(), 20);
  }

  async function submitCheckout(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError('');

    if (selectedItems.length === 0) {
      focusError('Vui lòng chọn ít nhất một biển số đang khả dụng trong giỏ hàng.');
      return;
    }
    if (!legalAck) {
      focusError('Vui lòng xác nhận hiểu rõ cơ chế giỏ hàng không đồng nghĩa với giữ chỗ thành công.');
      return;
    }
    if (!authenticated && TURNSTILE_KEY && !captchaToken) {
      focusError('Vui lòng hoàn thành bước xác minh CAPTCHA.');
      return;
    }

    setBusy(true);
    try {
      const targetSlugs = selectedItems.map((i) => i.slug);
      const res = await fetch(`${API}/cart/checkout`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slugs: targetSlugs,
          intent,
          name: name.trim(),
          phone: phone.trim(),
          email: email.trim() || undefined,
          province: province.trim() || undefined,
          contactMethod,
          note: note.trim() || undefined,
          legalAcknowledged: true,
          captchaToken: captchaToken || undefined,
        }),
      });
      const data = (await res.json()) as CheckoutReceipt & { message?: string | string[] };
      if (!res.ok) {
        if (res.status === 409) {
          await refreshCart();
        }
        throw new Error(Array.isArray(data.message) ? data.message.join(', ') : data.message ?? 'Không gửi được yêu cầu.');
      }
      setReceipt(data);
      setLegalAck(false);
      setCaptchaToken('');
      await clearAfterCheckout(targetSlugs);
      setTimeout(() => successRef.current?.focus(), 20);
    } catch (err) {
      if (turnstileWidgetRef.current) {
        (window.turnstile as { reset?: (widgetId?: string) => void } | undefined)?.reset?.(turnstileWidgetRef.current);
        setCaptchaToken('');
      }
      focusError(err instanceof Error ? err.message : 'Lỗi kết nối khi gửi yêu cầu từ giỏ hàng.');
    } finally {
      setBusy(false);
    }
  }

  const statusBadgeClass = (reasonCode: string) => {
    if (reasonCode === 'AVAILABLE') return 'cartStatusBadge cartStatusAvailable';
    if (reasonCode === 'LOCKED') return 'cartStatusBadge cartStatusLocked';
    if (reasonCode === 'CONSULTING') return 'cartStatusBadge cartStatusWarn';
    return 'cartStatusBadge cartStatusMuted';
  };

  return (
    <>
      <SiteHeader />
      <main id="main-content" tabIndex={-1} className="cartPage">
        <div className="wrap">
          <Link className="backLink" href="/plates">
            <ArrowLeft size={16} aria-hidden="true" />
            <span>Tiếp tục xem kho biển số</span>
          </Link>

          <div className="cartHeroHead">
            <div>
              <div className="eyebrow">
                <span /> GIỎ HÀNG &amp; ĐỀ NGHỊ GIAO DỊCH
              </div>
              <h1>
                Giỏ biển số <em>đã chọn</em>
              </h1>
              <p>
                Quản lý các biển số bạn quan tâm, cập nhật biến động giá/trạng thái theo thời gian thực và gửi đề nghị xác minh giữ chỗ theo đúng quy định.
              </p>
            </div>
            <button
              type="button"
              className="button outline"
              onClick={() => void handleRefresh()}
              disabled={refreshing || loading}
            >
              <RefreshCw size={16} aria-hidden="true" />
              <span>{refreshing ? 'Đang cập nhật…' : 'Làm mới trạng thái kho'}</span>
            </button>
          </div>

          <div className="cartStepper" aria-label="Quy trình giao dịch biển số">
            <div className={receipt ? 'cartStepItem' : 'cartStepItem cartStepActive'}>
              <span className="cartStepNum">1</span>
              <div>
                <b>Chọn biển trong giỏ</b>
                <small>Kiểm tra giá &amp; tình trạng kho</small>
              </div>
            </div>
            <div className={receipt ? 'cartStepItem cartStepActive' : 'cartStepItem'}>
              <span className="cartStepNum">2</span>
              <div>
                <b>Xác minh pháp lý</b>
                <small>Kiểm tra nguồn gốc &amp; không trùng khách</small>
              </div>
            </div>
            <div className="cartStepItem">
              <span className="cartStepNum">3</span>
              <div>
                <b>Giữ chỗ &amp; Đặt cọc</b>
                <small>Khóa biển nguyên tử trên hệ thống</small>
              </div>
            </div>
            <div className="cartStepItem">
              <span className="cartStepNum">4</span>
              <div>
                <b>Thanh toán &amp; Sang tên</b>
                <small>Hoàn tất hồ sơ định danh</small>
              </div>
            </div>
          </div>

          <div className="cartLegalBanner" role="note">
            <AlertTriangle size={20} aria-hidden="true" />
            <div>
              <b>Lưu ý quan trọng về đặc thù biển số xe:</b> {snapshot.legalNotice} Một biển số tại cùng một thời điểm chỉ phục vụ tối đa một giao dịch hợp lệ.
            </div>
          </div>

          {receipt ? (
            <section className="cartSuccessCard" aria-live="polite">
              <div className="cartSuccessHead">
                <CheckCircle2 size={28} aria-hidden="true" />
                <div>
                  <small>MÃ YÊU CẦU: {receipt.batchCode}</small>
                  <h2 ref={successRef} tabIndex={-1}>Đã ghi nhận yêu cầu từ giỏ hàng</h2>
                </div>
              </div>
              <p>{receipt.message}</p>
              <div className="cartSummaryTotals">
                <div className="cartSummaryRow">
                  <span>Hình thức</span>
                  <b>{receipt.intent === 'HOLD_REQUEST' ? 'Đề nghị giữ chỗ & xác minh pháp lý' : 'Tư vấn từ giỏ hàng'}</b>
                </div>
                <div className="cartSummaryRow">
                  <span>Số lượng biển đã gửi</span>
                  <b>{receipt.count} biển số</b>
                </div>
                <ul style={{ margin: '6px 0 0', paddingLeft: '18px' }}>
                  {receipt.plates.map((p) => (
                    <li key={p.slug}>
                      <b>{p.number}</b> — {Number(p.price).toLocaleString('vi-VN')} ₫
                    </li>
                  ))}
                </ul>
              </div>
              <div className="cartSuccessActions" data-has-cart={snapshot.count > 0}>
                {authenticated ? (
                  <Link className="button crimson" href="/account?tab=consultations">
                    <span>Theo dõi tiến độ &amp; đặt cọc</span>
                    <ArrowRight size={16} aria-hidden="true" />
                  </Link>
                ) : (
                  <Link className="button crimson" href="/account/login?next=%2Faccount%3Ftab%3Dconsultations">
                    <span>Đăng nhập để theo dõi giao dịch</span>
                    <ArrowRight size={16} aria-hidden="true" />
                  </Link>
                )}
                <Link className="button outline" href="/plates" onClick={() => setReceipt(null)}>
                  <span>Quay lại kho biển số</span>
                </Link>
                {snapshot.count > 0 && (
                  <button type="button" className="button outline" onClick={() => setReceipt(null)}>
                    <span>Xem giỏ hàng ({snapshot.count})</span>
                  </button>
                )}
              </div>
            </section>
          ) : snapshot.items.length === 0 ? (
            <section className="cartListPanel cartEmptyBox">
              <div className="cartEmptyIcon">
                <ShoppingBag size={28} aria-hidden="true" />
              </div>
              <h2>{loading ? 'Đang tải giỏ hàng của bạn…' : 'Giỏ hàng biển số đang trống'}</h2>
              <p>
                {loading
                  ? 'Hệ thống đang kiểm tra và đồng bộ dữ liệu biển số theo thời gian thực.'
                  : 'Hãy chọn những biển số bạn quan tâm trong kho để lưu lại, theo dõi thay đổi giá và gửi yêu cầu tư vấn/giữ chỗ.'}
              </p>
              <Link className="button crimson" href="/plates">
                <span>Khám phá kho biển số</span>
                <ArrowRight size={16} aria-hidden="true" />
              </Link>
            </section>
          ) : (
            <div className="cartLayout">
              <section className="cartListPanel" aria-label="Danh sách biển số trong giỏ hàng">
                <div className="cartToolbar">
                  <label className="cartSelectAllLabel">
                    <input
                      type="checkbox"
                      className="cartCheckbox"
                      checked={allAvailableSelected}
                      disabled={snapshot.availableCount === 0}
                      onChange={(e) => void selectAll(e.target.checked)}
                    />
                    <span>
                      Chọn tất cả biển khả dụng ({selectedItems.length}/{snapshot.availableCount})
                    </span>
                  </label>
                  <div className="cartToolbarActions">
                    {snapshot.unavailableCount > 0 && (
                      <button type="button" className="button outline" onClick={() => void removeUnavailable()}>
                        <Trash2 size={15} aria-hidden="true" />
                        <span>Xóa {snapshot.unavailableCount} mục hết khả dụng</span>
                      </button>
                    )}
                  </div>
                </div>

                {snapshot.priceChangedCount > 0 && (
                  <p className="alertWarn" role="status" style={{ marginBottom: '12px' }}>
                    Có {snapshot.priceChangedCount} biển số đã được cập nhật giá niêm yết mới nhất từ kho. Tổng giá trị bên dưới luôn tính theo giá hiện hành.
                  </p>
                )}

                <div className="cartItemsStack">
                  {snapshot.items.map((item) => (
                    <article
                      key={item.slug}
                      className={`cartItemCard ${!item.available ? 'cartItemUnavailable' : item.selected ? 'cartItemSelected' : ''}`}
                    >
                      <label className="cartCheckTap">
                        <input
                          type="checkbox"
                          className="cartCheckbox"
                          aria-label={`Chọn biển số ${item.number} để gửi yêu cầu`}
                          checked={item.available && item.selected}
                          disabled={!item.available}
                          onChange={() => void toggleSelect(item.slug)}
                        />
                      </label>

                      <Link href={`/plates/${item.slug}`} className="cartThumbLink" aria-label={`Xem chi tiết biển số ${item.number}`}>
                        <Image
                          src={`${API}/plates/${encodeURIComponent(item.slug)}/image.svg?layout=AUTO`}
                          alt={`Ảnh minh họa ${item.number}`}
                          width={136}
                          height={68}
                          className="cartThumb"
                          unoptimized
                        />
                      </Link>

                      <div className="cartItemMeta">
                        <div className="cartItemTitleRow">
                          <Link href={`/plates/${item.slug}`} className="cartPlateTitle">
                            {item.number}
                          </Link>
                          <span className={statusBadgeClass(item.reasonCode)}>
                            {item.reasonCode === 'LOCKED' && <Lock size={12} aria-hidden="true" />}
                            <span>{item.reasonLabel}</span>
                          </span>
                        </div>
                        <div className="cartMetaRow">
                          <span>{item.province}</span>
                          <span>·</span>
                          <span>{item.vehicleType === 'CAR' ? 'Ô tô' : 'Xe máy'}</span>
                          <span>·</span>
                          <span>SKU: {item.sku}</span>
                        </div>
                        {item.categories.length > 0 && (
                          <div className="cartMetaRow">
                            <span>Nhóm: {item.categories.slice(0, 3).join(', ')}</span>
                          </div>
                        )}
                      </div>

                      <div className="cartPriceCol">
                        <div>
                          <b>{Number(item.currentPrice).toLocaleString('vi-VN')} ₫</b>
                          {item.priceChanged && (
                            <div className="cartPriceDelta">
                              Giá lúc thêm: {Number(item.addedPrice).toLocaleString('vi-VN')} ₫
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          className="cartRemoveBtn"
                          onClick={() => void removePlate(item.slug)}
                          aria-label={`Xóa biển số ${item.number} khỏi giỏ hàng`}
                          title="Xóa khỏi giỏ hàng"
                        >
                          <Trash2 size={16} aria-hidden="true" />
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              </section>

              <aside className="cartSummaryPanel" aria-label="Tóm tắt và gửi yêu cầu giao dịch">
                <h2>Tóm tắt &amp; Xác minh</h2>

                {!authenticated && (
                  <div className="cartSyncBanner">
                    <span>Đăng nhập để tự động đồng bộ giỏ hàng và theo dõi tiến độ đặt cọc.</span>
                    <Link className="textLink" href="/account/login?next=/cart">
                      Đăng nhập →
                    </Link>
                  </div>
                )}

                <div className="cartSummaryTotals">
                  <div className="cartSummaryRow">
                    <span>Tổng số biển trong giỏ</span>
                    <b>{snapshot.count} biển</b>
                  </div>
                  <div className="cartSummaryRow">
                    <span>Số biển đã chọn (khả dụng)</span>
                    <b>{selectedItems.length} biển</b>
                  </div>
                  <div className="cartSummaryRow cartSummaryTotalBig">
                    <span>Tổng giá trị dự kiến</span>
                    <b>{Number(snapshot.selectedTotal).toLocaleString('vi-VN')} ₫</b>
                  </div>
                </div>

                {error && (
                  <div ref={errorRef} tabIndex={-1} className="alertError" role="alert">
                    {error}
                  </div>
                )}

                <form className="cartFormGrid" onSubmit={submitCheckout}>
                  <div className="cartIntentGroup" role="radiogroup" aria-label="Hình thức xử lý giỏ hàng">
                    <label className={intent === 'HOLD_REQUEST' ? 'cartIntentCard cartIntentCardActive' : 'cartIntentCard'}>
                      <input
                        type="radio"
                        name="intent"
                        value="HOLD_REQUEST"
                        checked={intent === 'HOLD_REQUEST'}
                        onChange={() => setIntent('HOLD_REQUEST')}
                      />
                      <div>
                        <b>Đề nghị giữ chỗ &amp; Xác minh pháp lý</b>
                        <small>Chuyên viên kiểm tra hồ sơ gốc, khóa biển trên hệ thống và mở bước đặt cọc.</small>
                      </div>
                    </label>
                    <label className={intent === 'CONSULTATION' ? 'cartIntentCard cartIntentCardActive' : 'cartIntentCard'}>
                      <input
                        type="radio"
                        name="intent"
                        value="CONSULTATION"
                        checked={intent === 'CONSULTATION'}
                        onChange={() => setIntent('CONSULTATION')}
                      />
                      <div>
                        <b>Nhận tư vấn chi tiết trước khi giữ chỗ</b>
                        <small>Báo giá trọn gói, quy trình định danh và lịch hẹn showroom.</small>
                      </div>
                    </label>
                  </div>

                  <label className="fieldGroup">
                    <span>Họ và tên *</span>
                    <input
                      className="fieldControl"
                      required
                      minLength={2}
                      autoComplete="name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Nguyễn Văn A"
                    />
                  </label>

                  <div className="cartFormPair">
                    <label className="fieldGroup">
                      <span>Số điện thoại *</span>
                      <input
                        className="fieldControl"
                        type="tel"
                        inputMode="numeric"
                        autoComplete="tel"
                        required
                        pattern="[0-9]{10}"
                        title="Vui lòng nhập đúng 10 chữ số, ví dụ 0912345678."
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="0912345678"
                      />
                    </label>
                    <label className="fieldGroup">
                      <span>Kênh liên hệ</span>
                      <select
                        className="fieldControl"
                        value={contactMethod}
                        onChange={(e) => setContactMethod(e.target.value)}
                      >
                        <option value="PHONE">Gọi điện trực tiếp</option>
                        <option value="ZALO">Nhắn tin Zalo</option>
                        <option value="SHOWROOM">Hẹn tại chi nhánh</option>
                      </select>
                    </label>
                  </div>

                  <div className="cartFormPair">
                    <label className="fieldGroup">
                      <span>Email</span>
                      <input
                        className="fieldControl"
                        type="email"
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="ban@example.com"
                      />
                    </label>
                    <label className="fieldGroup">
                      <span>Tỉnh / Thành phố</span>
                      <input
                        className="fieldControl"
                        value={province}
                        onChange={(e) => setProvince(e.target.value)}
                        placeholder="TP. Hồ Chí Minh"
                      />
                    </label>
                  </div>

                  <label className="fieldGroup">
                    <span>Ghi chú hồ sơ / khung giờ liên hệ</span>
                    <textarea
                      className="fieldControl"
                      rows={2}
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder="VD: Cần tư vấn thủ tục gắn biển xe mới trong tuần này..."
                    />
                  </label>

                  {!authenticated && TURNSTILE_KEY && <div id="cart-turnstile" />}

                  <label className="cartAckLabel">
                    <input
                      type="checkbox"
                      className="cartCheckbox"
                      checked={legalAck}
                      onChange={(e) => setLegalAck(e.target.checked)}
                      required
                    />
                    <span>
                      Tôi xác nhận hiểu rằng việc thêm vào giỏ hàng hoặc gửi yêu cầu chưa đồng nghĩa giữ chỗ thành công; biển số chỉ được giữ sau khi xác minh điều kiện pháp lý và chưa có khách hàng khác giữ.
                    </span>
                  </label>

                  <button
                    className="button crimson"
                    type="submit"
                    disabled={busy || selectedItems.length === 0}
                  >
                    <ShieldCheck size={17} aria-hidden="true" />
                    <span>
                      {busy
                        ? 'Đang kiểm tra kho & gửi yêu cầu…'
                        : `Gửi ${intent === 'HOLD_REQUEST' ? 'đề nghị giữ chỗ' : 'yêu cầu tư vấn'} (${selectedItems.length} biển)`}
                    </span>
                    <ArrowRight size={16} aria-hidden="true" />
                  </button>
                </form>
              </aside>
            </div>
          )}
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
