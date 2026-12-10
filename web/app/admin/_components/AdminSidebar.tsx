'use client';

import Link from 'next/link';
import { ArrowUpRight, FileCheck2, FileSpreadsheet, FileText, Grid, Image, Layers, LayoutDashboard, LogOut, Newspaper, PanelLeftClose, PanelLeftOpen, PhoneCall, Settings, ShieldCheck, Users, X } from 'lucide-react';
import { useEffect, useRef, type MouseEvent } from 'react';

const navigation = [
  { label: 'Tổng quan', items: [{ key: 'dashboard', label: 'Tổng quan', icon: LayoutDashboard }] },
  { label: 'Vận hành', items: [
    { key: 'plates', label: 'Kho biển số', icon: Grid },
    { key: 'consultations', label: 'Yêu cầu tư vấn', icon: PhoneCall },
    { key: 'crm', label: 'Khách hàng', icon: Users },
    { key: 'transactions', label: 'Giao dịch & thanh toán', icon: FileCheck2 },
  ] },
  { label: 'Nội dung website', items: [
    { key: 'news', label: 'Tin tức', icon: Newspaper },
    { key: 'sold-plates', label: 'Biển số đã giao dịch', icon: FileCheck2 },
    { key: 'banners', label: 'Banner & slider', icon: Image },
    { key: 'home-shelves', label: 'Khối trang chủ', icon: Layers },
    { key: 'cms', label: 'Nội dung & chi nhánh', icon: FileText },
  ] },
  { label: 'Quản trị', items: [
    { key: 'catalog', label: 'Danh mục & quy tắc', icon: Layers },
    { key: 'import', label: 'Nhập / xuất Excel', icon: FileSpreadsheet },
    { key: 'rbac', label: 'Tài khoản & phân quyền', icon: ShieldCheck },
    { key: 'system', label: 'Cấu hình & nhật ký', icon: Settings },
  ] },
] as const;

type Destination = typeof navigation[number]['items'][number]['key'];

export function AdminSidebar({ active, allowed, collapsed = false, mobileOpen, onToggle, onNavigate, onLogout }: {
  active?: Destination;
  allowed: Destination[];
  collapsed?: boolean;
  mobileOpen: boolean;
  onToggle: () => void;
  onNavigate?: (destination: Exclude<Destination, 'import'>) => void;
  onLogout?: () => void;
}) {
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!mobileOpen) return;
    const opener = document.activeElement;
    closeButton.current?.focus();
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, [mobileOpen]);

  function navigate(event: MouseEvent<HTMLAnchorElement>, key: Destination) {
    if (!onNavigate || key === 'import' || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    onNavigate(key);
  }

  return (
    <aside id="admin-navigation" className={mobileOpen ? 'adminSidebar adminSidebarOpen' : 'adminSidebar'}>
      <div className="adminSidebarHead">
        <Link href="/admin" className="adminIdentity" aria-label="Kho Biển Số — Tổng quan">
          <span className="adminIdentityMark" aria-hidden="true"><Grid size={19} /></span>
          <span className="adminNavText">Kho Biển Số<small>Quản trị</small></span>
        </Link>
        {(onNavigate || mobileOpen) && <button ref={closeButton} type="button" className="sidebarCollapseBtn" onClick={onToggle}
          aria-label={mobileOpen ? 'Đóng điều hướng' : collapsed ? 'Mở rộng điều hướng' : 'Thu gọn điều hướng'}>
          {mobileOpen ? <X size={17} /> : collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
        </button>}
      </div>
      <nav className="adminNavGroups" aria-label="Điều hướng quản trị">
        {navigation.map(group => ({ ...group, items: group.items.filter(item => allowed.includes(item.key)) })).filter(group => group.items.length > 0).map(group => (
          <div key={group.label} className="adminNavGroup">
            {group.items.length > 1 && <p className="adminSidebarGroupLabel adminNavText">{group.label}</p>}
            {group.items.map(({ key, label, icon: Icon }) => {
              const current = active === key;
              const href = key === 'dashboard' ? '/admin' : key === 'import' ? '/admin/import' : `/admin?tab=${key}`;
              return <Link key={key} href={href} className={current ? 'adminNavItem sideActive' : 'adminNavItem'}
                aria-label={label} aria-current={current ? 'page' : undefined} title={collapsed ? label : undefined}
                onClick={event => navigate(event, key)}>
                <Icon size={18} aria-hidden="true" /><span className="adminNavText">{label}</span>
              </Link>;
            })}
          </div>
        ))}
      </nav>
      <div className="adminSidebarFoot">
        <Link href="/" className="adminNavItem" aria-label="Xem website" title="Xem website">
          <ArrowUpRight size={18} aria-hidden="true" /><span className="adminNavText">Xem website</span>
        </Link>
        {onLogout && <button type="button" className="adminNavItem" onClick={onLogout} aria-label="Đăng xuất" title="Đăng xuất">
          <LogOut size={18} aria-hidden="true" /><span className="adminNavText">Đăng xuất</span>
        </button>}
      </div>
    </aside>
  );
}
