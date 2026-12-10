'use client';
import { FormEvent, KeyboardEvent, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { LogOut, Trash2 } from 'lucide-react';
import { SiteFooter, SiteHeader } from '../_components/SiteChrome';
import { useCart } from '../_components/CartProvider';
import { apiFetch, clearAccessToken } from '../_lib/apiFetch';
import './account.css';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api';

type UserProfile = {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  createdAt?: string;
  customer?: { code: string | null; province: string | null } | null;
};
type Fav = { plate: { slug: string; number: string; province: string; price: string } };
type ViewHistory = { id: string; createdAt: string; plate: { slug: string; number: string; province: string; price: string; status: string } };
type Consultation = {
  id: string;
  plateNumber?: string;
  source?: string;
  status: string;
  message?: string;
  createdAt: string;
  transactions?: { reference: string; status: string }[];
};
type Transaction = {
  id: string;
  reference: string;
  status: string;
  salePrice: string;
  depositAmount?: string;
  paidAmount?: string;
  remainingAmount: string;
  legalVerified?: boolean;
  verificationNote?: string | null;
  createdAt: string;
  plate: { number: string; slug: string; province: string };
  deposits?: { id: string; amount: string; method: string; status: string; createdAt: string }[];
  payments?: { id: string; amount: string; method: string; status: string; createdAt: string }[];
  refunds?: { id: string; amount: string; status: string; reason: string; createdAt: string }[];
};

type AccountTab = 'favorites' | 'consultations' | 'transactions' | 'history' | 'profile' | 'security';

const STATUS_LABELS: Record<string, string> = {
  NEW: 'Mới tiếp nhận',
  CONTACTED: 'Đã liên hệ',
  QUALIFIED: 'Đã xác minh đủ ĐK',
  CLOSED: 'Đã đóng',
  SPAM: 'Không hợp lệ',
  DRAFT: 'Nháp / Chờ cọc',
  DOCUMENT_REVIEW: 'Đang thẩm định hồ sơ',
  DEPOSITED: 'Đã đặt cọc giữ biển',
  IN_PROGRESS: 'Đang sang tên / thủ tục',
  COMPLETED: 'Hoàn tất giao dịch',
  CANCELLED: 'Đã hủy',
  REFUNDED: 'Đã hoàn tiền',
  PENDING: 'Chờ xác nhận',
  VERIFIED: 'Đã xác nhận',
  PAID: 'Đã thanh toán',
};

const formatViStatus = (code: string) => STATUS_LABELS[code] ?? code;

export default function Account() {
  const { refreshCart } = useCart();
  const [tab, setTab] = useState<AccountTab>('profile');
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [favs, setFavs] = useState<Fav[]>([]);
  const [history, setHistory] = useState<ViewHistory[]>([]);
  const [consultations, setConsultations] = useState<Consultation[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [payingTxId, setPayingTxId] = useState<string | null>(null);
  const [paymentError, setPaymentError] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('tab') === 'consultations') setTab('consultations');
  }, []);

  useEffect(() => {
    async function loadAll() {
      const meRes = await apiFetch('/auth/me', undefined, '/account/login');
      if (!meRes.ok) {
        setError('Không tải được thông tin tài khoản.');
        setLoading(false);
        return;
      }
      setUser(await meRes.json());
      void refreshCart();

      try {
        const local = JSON.parse(localStorage.getItem('kbs_favorites') || '[]') as string[];
        if (Array.isArray(local) && local.length > 0) {
          await apiFetch('/account/favorites/sync', {
            method: 'POST',
            body: JSON.stringify({ slugs: local }),
          });
          localStorage.removeItem('kbs_favorites');
        }
      } catch {
        // ignore
      }

      const [f, h, c, t] = await Promise.all([
        apiFetch('/account/favorites').then((r) => (r.ok ? r.json() : [])),
        apiFetch('/account/history').then((r) => (r.ok ? r.json() : [])),
        apiFetch('/account/consultations').then((r) => (r.ok ? r.json() : [])),
        apiFetch('/account/transactions').then((r) => (r.ok ? r.json() : [])),
      ]);
      setFavs(f);
      setHistory(h);
      setConsultations(c);
      setTransactions(t);
      setLoading(false);
    }
    void loadAll().catch(() => {
      setError('Lỗi kết nối máy chủ.');
      setLoading(false);
    });
  }, [refreshCart]);

  async function submitTxPayment(e: FormEvent<HTMLFormElement>, txId: string) {
    e.preventDefault();
    setMessage('');
    setPaymentError('');
    const f = new FormData(e.currentTarget);
    const amount = String(f.get('amount') ?? '').replace(/\D/g, '');
    const kind = String(f.get('kind') ?? 'DEPOSIT');
    const method = String(f.get('method') ?? 'BANK_TRANSFER');
    const proofUrl = String(f.get('proofUrl') ?? '').trim();
    const note = String(f.get('note') ?? '').trim();

    const r = await apiFetch(`/account/transactions/${txId}/submit-payment`, {
      method: 'POST',
      body: JSON.stringify({
        kind,
        amount,
        method,
        ...(proofUrl ? { proofUrl } : {}),
        ...(note ? { note } : {}),
      }),
    });
    const d = (await r.json()) as { message?: string | string[] };
    if (!r.ok) {
      setPaymentError(Array.isArray(d.message) ? d.message.join(', ') : d.message ?? 'Không gửi được thông tin thanh toán.');
      return;
    }
    setPayingTxId(null);
    setPaymentError('');
    setMessage('Đã gửi chứng từ/thông báo chuyển khoản. Kế toán sẽ xác nhận đối soát và cập nhật số dư.');
    const txRes = await apiFetch('/account/transactions');
    if (txRes.ok) setTransactions(await txRes.json());
  }

  async function removeFav(slug: string) {
    const r = await apiFetch(`/account/favorites/${slug}`, { method: 'DELETE' });
    if (r.ok) setFavs((old) => old.filter((x) => x.plate.slug !== slug));
  }

  async function saveProfile(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (saving) return;
    setMessage('');
    setError('');
    const f = new FormData(e.currentTarget);
    setSaving(true);
    try {
      const r = await apiFetch('/account/profile', {
        method: 'PUT',
        body: JSON.stringify({ fullName: String(f.get('fullName')).trim(), phone: f.get('phone') || undefined }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(Array.isArray(d.message) ? d.message.join(', ') : d.message ?? 'Không cập nhật được thông tin.');
      setUser((u) => (u ? { ...u, ...d } : d));
      setMessage('Đã cập nhật thông tin cá nhân.');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Không cập nhật được thông tin.');
    } finally {
      setSaving(false);
    }
  }

  async function changePassword(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (saving) return;
    setMessage('');
    setError('');
    const form = e.currentTarget;
    const f = new FormData(form);
    if (f.get('newPassword') !== f.get('confirmPassword')) {
      setError('Mật khẩu xác nhận chưa khớp với mật khẩu mới.');
      return;
    }
    setSaving(true);
    try {
      const r = await apiFetch('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword: f.get('currentPassword'), newPassword: f.get('newPassword') }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(Array.isArray(d.message) ? d.message.join(', ') : d.message ?? 'Đổi mật khẩu thất bại.');
      form.reset();
      setMessage('Đã đổi mật khẩu thành công. Hãy dùng mật khẩu mới cho lần đăng nhập tiếp theo.');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Đổi mật khẩu thất bại.');
    } finally {
      setSaving(false);
    }
  }

  async function logout() {
    await fetch(`${API}/auth/logout`, { method: 'POST', credentials: 'include' }).catch(() => {});
    clearAccessToken();
    window.location.assign('/');
  }

  const tabs: { key: AccountTab; label: string }[] = [
    { key: 'profile', label: 'Hồ sơ cá nhân' },
    { key: 'security', label: 'Đổi mật khẩu' },
    { key: 'favorites', label: `Yêu thích (${favs.length})` },
    { key: 'consultations', label: `Yêu cầu tư vấn (${consultations.length})` },
    { key: 'transactions', label: `Giao dịch (${transactions.length})` },
    { key: 'history', label: `Đã xem (${history.length})` },
  ];

  function onTabKeyDown(e: KeyboardEvent<HTMLButtonElement>, idx: number) {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const nextIdx = e.key === 'ArrowRight' ? (idx + 1) % tabs.length : (idx - 1 + tabs.length) % tabs.length;
    setTab(tabs[nextIdx].key);
    tabRefs.current[nextIdx]?.focus();
  }

  return (
    <>
      <SiteHeader favCount={favs.length} />
      <main id="main-content" tabIndex={-1} className="accountShell">
        <section className="accountBox wrap">
          <div className="accountHeaderCard">
            <div>
              <div className="eyebrow">
                <span /> TÀI KHOẢN KHÁCH HÀNG
              </div>
              <h1>{user?.fullName ?? (loading ? 'Đang tải hồ sơ…' : 'Tài khoản')}</h1>
              {user && <small>{[user.email, user.phone].filter(Boolean).join(' · ')}</small>}
            </div>
            <button type="button" className="button outline" onClick={() => void logout()}>
              <LogOut size={16} aria-hidden="true" />
              <span>Đăng xuất</span>
            </button>
          </div>

          <div className="accountTabs" role="tablist" aria-label="Danh mục tài khoản">
            {tabs.map((t, idx) => (
              <button
                key={t.key}
                ref={(el) => {
                  tabRefs.current[idx] = el;
                }}
                id={`tab-${t.key}`}
                type="button"
                role="tab"
                tabIndex={tab === t.key ? 0 : -1}
                aria-selected={tab === t.key}
                aria-controls={`panel-${t.key}`}
                onClick={() => setTab(t.key)}
                onKeyDown={(e) => onTabKeyDown(e, idx)}
                className={tab === t.key ? 'accountTabBtn accountTabBtnActive' : 'accountTabBtn'}
              >
                {t.label}
              </button>
            ))}
          </div>

          {error && <p className="alertError" role="alert">{error}</p>}
          {message && <p className="alertSuccess" role="status">{message}</p>}

          {loading ? (
            <div className="favoriteGrid" aria-busy="true">
              {Array.from({ length: 3 }).map((_, idx) => (
                <div key={idx} className="skeletonCard" />
              ))}
            </div>
          ) : (
            <>
              {tab === 'favorites' && (
                <div id="panel-favorites" role="tabpanel" aria-labelledby="tab-favorites" className="favoriteGrid">
                  {favs.map(({ plate }) => (
                    <article className="favoriteItem" key={plate.slug}>
                      <Link href={`/plates/${plate.slug}`}>
                        <b>{plate.number}</b>
                        <small>
                          {plate.province} · {Number(plate.price).toLocaleString('vi-VN')} ₫
                        </small>
                      </Link>
                      <button type="button" className="favoriteRemoveBtn" onClick={() => void removeFav(plate.slug)}>
                        <Trash2 size={14} style={{ display: 'inline', verticalAlign: 'middle', marginRight: '4px' }} aria-hidden="true" />
                        <span>Bỏ yêu thích</span>
                      </button>
                    </article>
                  ))}
                  {!favs.length && (
                    <div className="emptyBox">
                      <b>Danh sách yêu thích đang trống.</b>
                      <Link className="button navy" href="/plates">
                        Khám phá kho biển số →
                      </Link>
                    </div>
                  )}
                </div>
              )}

              {tab === 'consultations' && (
                <div id="panel-consultations" role="tabpanel" aria-labelledby="tab-consultations" style={{ display: 'grid', gap: '12px' }}>
                  {consultations.map((c) => (
                    <div key={c.id} className="accountRowCard">
                      <div>
                        <b>{c.plateNumber || 'Tư vấn tìm biển'}</b>
                        <p style={{ margin: '4px 0 0', fontSize: '14px' }}>{c.message || 'Không có ghi chú'}</p>
                      </div>
                      <div>
                        {c.transactions?.[0] ? (
                          <>
                            <span className="statusPill" data-status={c.transactions[0].status}>
                              Giao dịch · {formatViStatus(c.transactions[0].status)}
                            </span>
                            <small style={{ display: 'block', marginTop: '4px' }}>{c.transactions[0].reference}</small>
                          </>
                        ) : <span className="statusPill">{formatViStatus(c.status)}</span>}
                        <small style={{ display: 'block', marginTop: '4px' }}>
                          {new Date(c.createdAt).toLocaleDateString('vi-VN')}
                        </small>
                      </div>
                    </div>
                  ))}
                  {!consultations.length && <p>Bạn chưa gửi yêu cầu tư vấn nào.</p>}
                </div>
              )}

              {tab === 'transactions' && (
                <div id="panel-transactions" role="tabpanel" aria-labelledby="tab-transactions" style={{ display: 'grid', gap: '14px' }}>
                  {transactions.map((t) => {
                    const canSubmitPayment = Boolean(t.legalVerified) && ['DRAFT', 'DOCUMENT_REVIEW', 'DEPOSITED', 'IN_PROGRESS'].includes(t.status);
                    return (
                      <article key={t.id} className="surfaceCard" style={{ display: 'grid', gap: '12px' }}>
                        <div className="accountRowCard" style={{ border: 0, padding: 0 }}>
                          <div>
                            <b>
                              {t.reference} · {t.plate.number}
                            </b>
                            <small style={{ display: 'block' }}>{t.plate.province}</small>
                            {!['CANCELLED', 'REFUNDED', 'COMPLETED'].includes(t.status) && (
                              <small style={{ display: 'block' }}>
                                {t.legalVerified ? 'Đã xác minh pháp lý · Đủ điều kiện đặt cọc / thanh toán' : 'Đang chờ xác minh hồ sơ pháp lý'}
                              </small>
                            )}
                          </div>
                          <div>
                            <b className="statNum" style={{ fontSize: '18px' }}>
                              {Number(t.salePrice).toLocaleString('vi-VN')} ₫
                            </b>
                            <div>
                              <span className="statusPill" data-status={t.status}>
                                {formatViStatus(t.status)}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', fontSize: '13px' }}>
                          {!['CANCELLED', 'REFUNDED'].includes(t.status) && (
                            <span>Còn lại: <b>{Number(t.remainingAmount).toLocaleString('vi-VN')} ₫</b></span>
                          )}
                          <span>Đã đặt cọc: <b>{Number(t.depositAmount ?? 0).toLocaleString('vi-VN')} ₫</b></span>
                          <span>·</span>
                          <span>Tổng đã thu: <b>{Number(t.paidAmount ?? 0).toLocaleString('vi-VN')} ₫</b></span>
                          {t.deposits && t.deposits.length > 0 && (
                            <>
                              <span>·</span>
                              <span>Đặt cọc: {t.deposits.map((d) => `${Number(d.amount).toLocaleString('vi-VN')}₫ (${formatViStatus(d.status)})`).join(', ')}</span>
                            </>
                          )}
                          {t.payments && t.payments.length > 0 && (
                            <>
                              <span>·</span>
                              <span>Thanh toán: {t.payments.map((p) => `${Number(p.amount).toLocaleString('vi-VN')}₫ (${formatViStatus(p.status)})`).join(', ')}</span>
                            </>
                          )}
                        </div>

                        {canSubmitPayment && (
                          <div>
                            {payingTxId === t.id ? (
                              <form onSubmit={(e) => void submitTxPayment(e, t.id)} style={{ display: 'grid', gap: '10px', marginTop: '6px' }}>
                                {paymentError && <p className="alertError" role="alert">{paymentError}</p>}
                                <div className="twoColGrid">
                                  <label className="fieldGroup">
                                    <span>Loại khoản thu</span>
                                    <select className="fieldControl" name="kind" defaultValue={t.status === 'DRAFT' || t.status === 'DOCUMENT_REVIEW' ? 'DEPOSIT' : 'PAYMENT'}>
                                      <option value="DEPOSIT">Đặt cọc giữ chỗ</option>
                                      <option value="PAYMENT">Thanh toán công nợ / hoàn tất</option>
                                    </select>
                                  </label>
                                  <label className="fieldGroup">
                                    <span>Số tiền đã chuyển (VNĐ)</span>
                                    <input className="fieldControl" name="amount" type="number" min="100000" step="1" required defaultValue={t.remainingAmount} />
                                  </label>
                                </div>
                                <div className="twoColGrid">
                                  <label className="fieldGroup">
                                    <span>Phương thức</span>
                                    <select className="fieldControl" name="method" defaultValue="BANK_TRANSFER">
                                      <option value="BANK_TRANSFER">Chuyển khoản ngân hàng</option>
                                      <option value="CASH">Tại showroom</option>
                                    </select>
                                  </label>
                                  <label className="fieldGroup">
                                    <span>Link chứng từ / Mã tham chiếu (tùy chọn)</span>
                                    <input className="fieldControl" name="proofUrl" placeholder="https://..." />
                                  </label>
                                </div>
                                <label className="fieldGroup">
                                  <span>Ghi chú giao dịch chuyển khoản</span>
                                  <input className="fieldControl" name="note" placeholder={`CK ${t.reference} ${t.plate.number}`} />
                                </label>
                                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                                  <button type="submit" className="button crimson">Gửi thông báo chờ xác nhận</button>
                                  <button type="button" className="button outline" onClick={() => setPayingTxId(null)}>Hủy</button>
                                </div>
                              </form>
                            ) : (
                              <button
                                type="button"
                                className="button gold"
                                onClick={() => {
                                  setPaymentError('');
                                  setPayingTxId(t.id);
                                }}
                              >
                                Báo chuyển khoản Đặt cọc / Thanh toán
                              </button>
                            )}
                          </div>
                        )}
                      </article>
                    );
                  })}
                  {!transactions.length && <p>Chưa có giao dịch nào.</p>}
                </div>
              )}

              {tab === 'history' && (
                <div id="panel-history" role="tabpanel" aria-labelledby="tab-history" className="favoriteGrid">
                  {history.map((h) => (
                    <article className="favoriteItem" key={h.id}>
                      <Link href={`/plates/${h.plate.slug}`}>
                        <b>{h.plate.number}</b>
                        <small>
                          {h.plate.province} · {Number(h.plate.price).toLocaleString('vi-VN')} ₫
                        </small>
                      </Link>
                      <small>{new Date(h.createdAt).toLocaleDateString('vi-VN')}</small>
                    </article>
                  ))}
                  {!history.length && <p>Chưa có lịch sử xem biển số.</p>}
                </div>
              )}

              {tab === 'profile' && user && (
                <div id="panel-profile" role="tabpanel" aria-labelledby="tab-profile" className="twoColGrid">
                  <section className="surfaceCard accountSettingsCard">
                    <h2>Thông tin tài khoản</h2>
                    <dl className="accountProfileDetails">
                      <div><dt>Email đăng nhập</dt><dd>{user.email}</dd></div>
                      <div><dt>Mã khách hàng</dt><dd>{user.customer?.code ?? 'Chưa được cấp'}</dd></div>
                      <div><dt>Tỉnh / Thành phố</dt><dd>{user.customer?.province ?? 'Chưa có thông tin'}</dd></div>
                      {user.createdAt && (
                        <div><dt>Ngày tạo tài khoản</dt><dd>{new Date(user.createdAt).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}</dd></div>
                      )}
                    </dl>
                  </section>
                  <form onSubmit={saveProfile} className="surfaceCard accountSettingsCard">
                    <h2>Cập nhật hồ sơ</h2>
                    <label className="fieldGroup">
                      <span>Họ và tên</span>
                      <input className="fieldControl" name="fullName" required minLength={2} maxLength={120} defaultValue={user.fullName} autoComplete="name" />
                    </label>
                    <label className="fieldGroup">
                      <span>Số điện thoại</span>
                      <input className="fieldControl" name="phone" type="tel" inputMode="numeric" pattern="[0-9]{10}" defaultValue={user.phone ?? ''} autoComplete="tel" placeholder="0912345678" title="Nhập đúng 10 chữ số, ví dụ 0912345678." />
                    </label>
                    <button className="button navy" type="submit" disabled={saving}>
                      {saving ? 'Đang lưu…' : 'Lưu thay đổi'}
                    </button>
                  </form>
                </div>
              )}

              {tab === 'security' && user && (
                <div id="panel-security" role="tabpanel" aria-labelledby="tab-security">
                  <form onSubmit={changePassword} className="surfaceCard accountSettingsCard accountPasswordCard">
                    <h2>Đổi mật khẩu</h2>
                    <label className="fieldGroup">
                      <span>Mật khẩu hiện tại</span>
                      <input className="fieldControl" name="currentPassword" type="password" required maxLength={256} autoComplete="current-password" />
                    </label>
                    <label className="fieldGroup">
                      <span>Mật khẩu mới (tối thiểu 12 ký tự)</span>
                      <input className="fieldControl" name="newPassword" type="password" required minLength={12} maxLength={256} autoComplete="new-password" />
                    </label>
                    <label className="fieldGroup">
                      <span>Xác nhận mật khẩu mới</span>
                      <input className="fieldControl" name="confirmPassword" type="password" required maxLength={256} autoComplete="new-password" />
                    </label>
                    <button className="button navy" type="submit" disabled={saving}>
                      {saving ? 'Đang cập nhật…' : 'Cập nhật mật khẩu'}
                    </button>
                  </form>
                </div>
              )}
            </>
          )}
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
