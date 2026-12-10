'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { ArrowUpRight, CircleUserRound, MapPin, Menu as MenuIcon, MessageCircle, Phone, Search, ShieldCheck, ShoppingBag, X } from 'lucide-react';
import { useCart } from './CartProvider';
import siteLogo from '../../logo/logo.png';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api';

type MenuItem = { id: string; label: string; href: string; location?: string };
type PublicSettings = {
  siteName?: string;
  hotline?: string;
  tiktok?: string;
  zalo?: string;
  facebook?: string;
  floatingContactEnabled?: string;
  email?: string;
  footerText?: string;
  legalDisclaimer?: string;
};

function getTikTokUrl(value: string | undefined) {
  return typeof value === 'string' && /^https:\/\/(?:[a-z0-9-]+\.)*tiktok\.com\/\S+$/i.test(value) ? value : '';
}

function TikTokLogo() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true">
      <path d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z" />
    </svg>
  );
}

function isListingMenu(item: MenuItem) {
  try {
    const { pathname } = new URL(item.href, 'https://local.invalid');
    return pathname === '/tin-dang' || pathname.startsWith('/tin-dang/');
  } catch {
    return false;
  }
}

const soldPlatesMenu: MenuItem = { id: 'sold-plates', label: 'Biển số đã giao dịch', href: '/bien-so-da-giao-dich' };

function mainMenuPath(href: string) {
  try {
    return new URL(href, 'https://local.invalid').pathname.replace(/\/$/, '') || '/';
  } catch {
    return href;
  }
}

const DEFAULT_MENUS: MenuItem[] = [
  { id: '1', label: 'Trang chủ', href: '/' },
  { id: '2', label: 'Kho biển số', href: '/plates' },
  { id: '3', label: 'Biển ô tô', href: '/plates?vehicleType=CAR' },
  { id: '4', label: 'Biển xe máy', href: '/plates?vehicleType=MOTORBIKE' },
  { id: '5', label: 'Biển VIP', href: '/plates?vip=true' },
  { id: '6', label: 'Phong thủy', href: '/phong-thuy' },
  soldPlatesMenu,
  { id: '7', label: 'Tin tức', href: '/news' },
];

export function SiteHeader({ favCount, activeHref }: { favCount?: number; activeHref?: string }) {
  const pathname = usePathname();
  const { snapshot: cart } = useCart();
  const cartCount = cart.count;
  const [menus, setMenus] = useState<MenuItem[]>(DEFAULT_MENUS);
  const [settings, setSettings] = useState<PublicSettings>({});
  const [branchCount, setBranchCount] = useState(0);
  const [mobileOpen, setMobileOpen] = useState(false);
  const mobileMenuBtnRef = useRef<HTMLButtonElement>(null);
  const mobileSearchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch(`${API}/public/menus`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((rows: MenuItem[] | null) => {
        if (Array.isArray(rows) && rows.length > 0) {
          const headerMenus = rows.filter((m) => !m.location || m.location === 'header');
          if (headerMenus.length > 0) setMenus(headerMenus);
        }
      })
      .catch(() => { });
    fetch(`${API}/public/settings`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((s: PublicSettings | null) => {
        if (s && typeof s === 'object') setSettings(s);
      })
      .catch(() => { });
    fetch(`${API}/public/branches`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((rows: unknown) => {
        if (Array.isArray(rows)) setBranchCount(rows.length);
      })
      .catch(() => { });
  }, []);

  useEffect(() => {
    if (!mobileOpen) return;
    const focusTimer = setTimeout(() => mobileSearchInputRef.current?.focus(), 0);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileOpen(false);
        setTimeout(() => mobileMenuBtnRef.current?.focus(), 0);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKey);
    };
  }, [mobileOpen]);

  const hotline = settings.hotline || '0901 888 686';
  const hotlineNumber = hotline.replace(/[\s().-]/g, '');
  const hasHotline = /^[+]?[0-9]{8,15}$/.test(hotlineNumber);
  const siteName = (settings.siteName || 'KHO BIỂN SỐ ĐẸP').toUpperCase();
  const currentHref = activeHref ?? pathname;
  const primaryLinks = [
    { href: '/', label: 'Trang chủ' },
    { href: '/plates', label: 'Danh mục biển số' },
  ];
  const visibleMenus = menus.filter((item) => {
    const path = mainMenuPath(item.href);
    return !isListingMenu(item) && path !== '/gioi-thieu' && path !== '/lien-he' && path !== soldPlatesMenu.href;
  });
  const newsIndex = visibleMenus.findIndex(item => mainMenuPath(item.href) === '/news');
  visibleMenus.splice(newsIndex < 0 ? visibleMenus.length : newsIndex, 0, soldPlatesMenu);
  const sectionMenus = visibleMenus.filter((item) => !primaryLinks.some((link) => link.href === item.href));

  return (
    <>
      <a className="skipLink" href="#main-content">
        Bỏ qua đến nội dung chính
      </a>

      {mobileOpen && (
        <button
          type="button"
          className="mobileDrawerBackdrop"
          aria-label="Đóng menu điều hướng"
          onClick={() => {
            setMobileOpen(false);
            setTimeout(() => mobileMenuBtnRef.current?.focus(), 0);
          }}
        />
      )}

      <div className="siteHeaderWrap">
        <header className="wrap header">
          <Link className="brand" href="/" aria-label={siteName}>
            <Image src={siteLogo} alt={siteName} width={284} height={93} className="brandLogoImg" priority />
          </Link>

          <Link className="headerBranches" href="/#diem-ho-tro">
            <MapPin size={17} aria-hidden="true" />
            <span>Hệ thống cửa hàng
              {branchCount > 0 && <small>{branchCount} chi nhánh</small>}
            </span>
          </Link>

          <form
            className={pathname === '/' ? 'headerSearch headerSearchHome' : 'headerSearch'}
            action="/plates"
            role="search"
            aria-label="Tìm trong kho"
          >
            <input name="q" maxLength={32} aria-label="Nhập biển số cần tìm" placeholder="Tìm nhanh biển số…" />
            <button type="submit" aria-label="Tìm biển số"><Search size={18} aria-hidden="true" /></button>
          </form>

          <nav className="headerQuickLinks" aria-label="Truy cập nhanh">
            {primaryLinks.map(({ href, label }) => (
              <Link key={href} href={href} aria-current={currentHref === href ? 'page' : undefined}>
                {label}
              </Link>
            ))}
            {hasHotline && (
              <a href={`tel:${hotlineNumber}`} aria-label={`Gọi Hotline ${hotline}`}>
                <Phone className="headerHotlineIcon" size={16} aria-hidden="true" />
                <span>{hotline}</span>
              </a>
            )}
          </nav>

          <div className="headerActions">
            <Link
              href="/account"
              className="iconBtn"
              aria-label={
                typeof favCount === 'number' && favCount > 0
                  ? `Tài khoản và ${favCount} biển số yêu thích`
                  : 'Tài khoản và danh sách yêu thích'
              }
              title="Tài khoản & Yêu thích"
            >
              <CircleUserRound size={19} aria-hidden="true" />
              <span className="accountLabelText">Tài khoản</span>
              {typeof favCount === 'number' && favCount > 0 && (
                <span className="favPill">{favCount}</span>
              )}
            </Link>
            <Link
              href="/cart"
              className="iconBtn cartHeaderBtn"
              aria-label={cartCount > 0 ? `Giỏ hàng biển số, đang có ${cartCount} biển số` : 'Giỏ hàng biển số đang trống'}
              title="Giỏ hàng biển số"
            >
              <ShoppingBag size={17} aria-hidden="true" />
              <span className="accountLabelText">Giỏ hàng</span>
              {cartCount > 0 && <span className="cartCountPill">{cartCount}</span>}
            </Link>
            <span className="srOnly" role="status" aria-atomic="true">
              {cartCount > 0 ? `Giỏ hàng có ${cartCount} biển số` : 'Giỏ hàng đang trống'}
            </span>
            <button
              ref={mobileMenuBtnRef}
              type="button"
              onClick={() => setMobileOpen((o) => !o)}
              aria-label={mobileOpen ? 'Đóng menu điều hướng' : 'Mở menu điều hướng'}
              aria-expanded={mobileOpen}
              aria-controls="mobile-drawer"
              className="mobileMenuBtn"
            >
              {mobileOpen ? <X size={20} aria-hidden="true" /> : <MenuIcon size={20} aria-hidden="true" />}
            </button>
          </div>
        </header>
        {sectionMenus.length > 0 && <div className="navigationBand">
          <nav className="wrap desktopNav" aria-label="Điều hướng chính">
            {sectionMenus.map((m) => {
              const active = currentHref === m.href;
              return (
                <Link key={m.id} href={m.href} aria-current={active ? 'page' : undefined} className={active ? 'navLink navLinkActive' : 'navLink'}>
                  {m.label}
                </Link>
              );
            })}
          </nav>
        </div>}

        {mobileOpen && (
          <nav id="mobile-drawer" className="mobileDrawer" aria-label="Menu di động">
            <form
              className="mobileDrawerSearch"
              action="/plates"
              role="search"
              aria-label="Tìm nhanh biển số"
              onSubmit={() => setMobileOpen(false)}
            >
              <input
                ref={mobileSearchInputRef}
                name="q"
                maxLength={32}
                aria-label="Nhập biển số cần tìm"
                placeholder="Nhập biển số cần tìm…"
              />
              <button type="submit" aria-label="Tìm biển số">
                <Search size={18} aria-hidden="true" />
              </button>
            </form>
            {visibleMenus.map((m) => {
              const active = (activeHref ?? pathname) === m.href;
              return (
                <Link
                  key={m.id}
                  href={m.href}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => setMobileOpen(false)}
                  className="mobileDrawerLink"
                >
                  <span>{m.label}</span>
                  <ArrowUpRight size={15} aria-hidden="true" />
                </Link>
              );
            })}
            <Link
              href="/cart"
              aria-current={pathname === '/cart' ? 'page' : undefined}
              className="mobileDrawerLink"
              onClick={() => setMobileOpen(false)}
            >
              <span>Giỏ hàng biển số ({cartCount})</span>
              <ShoppingBag size={15} aria-hidden="true" />
            </Link>
            {hasHotline && (
              <a href={`tel:${hotlineNumber}`} className="mobileDrawerLink" onClick={() => setMobileOpen(false)}>
                <span>Hotline {hotline}</span>
                <Phone size={16} aria-hidden="true" />
              </a>
            )}
          </nav>
        )}
      </div>
    </>
  );
}

export function SiteFooter() {
  const [loadedSettings, setSettings] = useState<PublicSettings | null>(null);
  const [footerMenus, setFooterMenus] = useState<MenuItem[]>([]);
  const settings = loadedSettings ?? {};

  useEffect(() => {
    fetch(`${API}/public/settings`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((s: PublicSettings | null) => {
        if (s && typeof s === 'object') setSettings(s);
      })
      .catch(() => { });
    fetch(`${API}/public/menus`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((rows: MenuItem[] | null) => {
        if (Array.isArray(rows)) {
          setFooterMenus(rows.filter((m) => m.location === 'footer' && !isListingMenu(m)));
        }
      })
      .catch(() => { });
  }, []);

  const hotline = settings.hotline?.trim() ?? '';
  const hotlineNumber = hotline.replace(/[\s().-]/g, '');
  const zaloNumber = (settings.zalo || '').replace(/[\s().-]/g, '');
  const hasHotline = /^[+]?[0-9]{8,15}$/.test(hotlineNumber);
  const hasZalo = /^[+]?[0-9]{8,15}$/.test(zaloNumber);
  const tiktokUrl = getTikTokUrl(settings.tiktok);
  const facebookUrl = typeof settings.facebook === 'string' && /^https:\/\/(?:[a-z0-9-]+\.)*(?:facebook\.com|messenger\.com|m\.me)\/\S+$/i.test(settings.facebook.trim())
    ? settings.facebook.trim() : '';
  const siteName = (settings.siteName || 'KHO BIỂN SỐ ĐẸP').toUpperCase();

  return (
    <footer className="siteFooter">
      <div className="wrap footerGrid">
        <div>
          <div className="footerBrandRow">
            <Image src={siteLogo} alt={siteName} width={180} height={59} className="brandLogoImg brandLogoFooter" />
          </div>
          <p className="footerText">
            {settings.footerText ||
              'Hệ thống giới thiệu, tra cứu và tư vấn biển số đẹp ô tô, xe máy. Mọi thủ tục được xác minh và thực hiện theo quy định pháp luật hiện hành.'}
          </p>
        </div>

        <div>
          <b className="footerColTitle">Khám phá</b>
          <div className="footerLinks">
            <Link href="/plates">Kho biển số tổng hợp</Link>
            <Link href="/plates?vip=true">Biển số VIP tuyển chọn</Link>
            <Link href="/phong-thuy">Tra cứu phong thủy tham khảo</Link>
            <Link href="/news">Tin tức &amp; Hướng dẫn thủ tục</Link>
          </div>
        </div>

        <div>
          <b className="footerColTitle">Thông tin &amp; Pháp lý</b>
          <div className="footerLinks">
            <Link href="/gioi-thieu">Giới thiệu &amp; Hệ thống chi nhánh</Link>
            <Link href="/lien-he">Liên hệ &amp; Gửi yêu cầu</Link>
            <Link href="/chinh-sach">Chính sách bảo mật &amp; Điều khoản</Link>
            {footerMenus.map((m) => (
              <Link key={m.id} href={m.href}>{m.label}</Link>
            ))}
          </div>
        </div>

        <div>
          <b className="footerColTitle">Cam kết minh bạch</b>
          <p className="footerNotice">
            <ShieldCheck size={18} className="footerNoticeIcon" aria-hidden="true" />
            <span>
              {settings.legalDisclaimer ||
                'Hình ảnh biển số trên website là ảnh minh họa. Website không phải cổng đấu giá của cơ quan nhà nước.'}
            </span>
          </p>
        </div>
      </div>

      <div className="wrap footerBottom">
        <span>© 2026 {settings.siteName || 'Kho Biển Số Đẹp'}. Múi giờ Việt Nam (Asia/Ho_Chi_Minh).</span>
        {hasHotline && <span>Hotline: {hotline}</span>}
      </div>
      {loadedSettings && settings.floatingContactEnabled !== 'false' && (hasHotline || hasZalo || facebookUrl || tiktokUrl) && (
        <details className="floatingContact">
          <summary aria-label="Liên hệ">
            <MessageCircle className="floatingContactOpen" size={20} aria-hidden="true" />
            <X className="floatingContactClose" size={20} aria-hidden="true" />
          </summary>
          <nav className="floatingContactLinks" aria-label="Kênh liên hệ">
            {hasHotline && (
              <a href={`tel:${hotlineNumber}`}>
                <Phone className="floatingContactPhone" size={19} aria-hidden="true" />
                <span><strong>Hotline</strong><small>{hotline}</small></span>
              </a>
            )}
            {hasZalo && (
              <a href={`https://zalo.me/${zaloNumber.replace(/^\+84/, '0')}`} target="_blank" rel="noopener noreferrer">
                <span className="floatingContactZalo" aria-hidden="true">Zalo</span>
                <strong>Chat Zalo</strong>
              </a>
            )}
            {tiktokUrl && (
              <a href={tiktokUrl} target="_blank" rel="noopener noreferrer">
                <TikTokLogo />
                <strong>Xem kênh TikTok</strong>
              </a>
            )}
            {facebookUrl && (
              <a href={facebookUrl} target="_blank" rel="noopener noreferrer">
                <MessageCircle className="floatingContactFacebook" size={20} aria-hidden="true" />
                <strong>Chat Facebook</strong>
              </a>
            )}
          </nav>
        </details>
      )}
    </footer>
  );
}
