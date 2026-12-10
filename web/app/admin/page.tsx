'use client';
import { useAdminAction } from './_components/AdminActionDialog';
import { useAdminNotifications } from './_components/useAdminNotifications';
import { AdminWorkspaceNav } from './_components/AdminWorkspaceNav';
import { AdminSidebar } from './_components/AdminSidebar';
import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { AdminPager } from './_components/AdminPager';
import { AdminFormDialog, openAdminForm } from './_components/AdminFormDialog';
import { HomeShelfEditor } from './_components/HomeShelfEditor';
import {
  CONSULTATION_STATUS_OPTIONS,
  getConsultationStatusLabel,
  getPaymentStatusLabel,
  getPlateStatusLabel,
  getTxStatusLabel,
  PLATE_STATUS_OPTIONS,
} from './_components/statusLabels';
import {
  ArrowRight,
  Bell,
  Check,
  LogOut,
  Menu as MenuIcon,
  Moon,
  Sun,
  Trash2,
} from 'lucide-react';
import { AdminCharts } from './_components/AdminCharts';
import { ExcelGrid, GridPlate } from './_components/ExcelGrid';
import { NewsRichEditor } from './_components/NewsRichEditor';
import { AdminCatalogOps, AdminCrmDetail, AdminRbacPanel, AdminTrashPanel } from './_components/AdminOperations';
import { BannerManager } from './_components/BannerManager';
import { NewsManager } from './_components/NewsManager';
import { SoldPlatesManager } from './_components/SoldPlatesManager';
import { apiFetch, clearAccessToken } from '../_lib/apiFetch';
import { accessibleAdminDestinations, isStaffRole } from '../_lib/adminRoles';
import './admin.css';

type Stats = {
  plates: number;
  totalAvailable: number;
  totalSold: number;
  totalReserved: number;
  totalConsulting: number;
  totalCustomers: number;
  newConsultations: number;
  openConsultations: number;
  cartRequests?: number;
  activeCartItems?: number;
  totalTransactionValue: string;
  totalDepositValue: string;
  byProvince: { name: string; count: number }[];
  byVehicle: { name: string; count: number }[];
  topViewed: { id: string; number: string; province: string; views: number; price: string }[];
};

type Consultation = {
  id: string;
  name: string;
  phone: string;
  createdAt: string;
  plateNumber?: string | null;
  message?: string | null;
  status: string;
  source?: string;
  plateId?: string | null;
  customerId?: string | null;
  plate?: { id: string; slug: string; number: string; price: string; status: string } | null;
  customer?: { id: string; name: string; phone: string } | null;
  transactions?: { id: string; reference: string; status: string }[];
};
type Customer = { id: string; name: string; phone: string; email?: string | null; province?: string | null; status: string; notes?: string | null; tags?: { id: string; tag: string }[] };
type TxRow = {
  id: string;
  reference: string;
  status: string;
  salePrice: string;
  depositAmount: string;
  paidAmount: string;
  remainingAmount: string;
  plate: { number: string; slug: string };
  customer: { name: string; phone: string };
  deposits: { id: string; amount: string; status: string }[];
  payments: { id: string; amount: string; status: string }[];
  refunds?: { id: string; amount: string; status: string; reason: string }[];
  histories?: { note: string | null; fromStatus: string | null }[];
};
type LogRow = { id: string; action: string; entity: string; createdAt: string; user?: { email: string } | null };
type MenuRow = { id: string; label: string; href: string; location: string; sortOrder: number; visible: boolean };
type SectionRow = { id: string; key: string; title: string; subtitle?: string | null; sortOrder: number; visible: boolean };

type TabKey = 'dashboard' | 'plates' | 'news' | 'sold-plates' | 'catalog' | 'consultations' | 'crm' | 'transactions' | 'banners' | 'cms' | 'home-shelves' | 'rbac' | 'system';

const TAB_KEYS: TabKey[] = [
  'dashboard',
  'plates',
  'news',
  'sold-plates',
  'catalog',
  'consultations',
  'crm',
  'transactions',
  'banners',
  'cms',
  'home-shelves',
  'rbac',
  'system',
];

const pageTitles: Record<TabKey, string> = {
  dashboard: 'Tổng quan',
  plates: 'Kho biển số',
  news: 'Tin tức',
  'sold-plates': 'Biển số đã giao dịch',
  catalog: 'Danh mục & quy tắc',
  consultations: 'Yêu cầu tư vấn',
  crm: 'Khách hàng',
  transactions: 'Giao dịch & thanh toán',
  banners: 'Banner & slider',
  cms: 'Nội dung & chi nhánh',
  'home-shelves': 'Khối trang chủ',
  rbac: 'Tài khoản & phân quyền',
  system: 'Cấu hình & nhật ký',
};

function PlateDescriptionEditor({ plate, disabled }: { plate?: GridPlate; disabled: boolean }) {
  const plainDescription = plate?.description?.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const initial = plate?.descriptionHtml ?? (plainDescription ? `<p>${plainDescription.replace(/\r?\n/g, '<br>')}</p>` : '');
  const [content, setContent] = useState(initial);

  return (
    <div className="plateDescriptionEditor">
      <b>Thông tin chi tiết</b>
      <NewsRichEditor value={content} onChange={setContent} disabled={disabled}
        contentLabel="Thông tin chi tiết biển số" uploadEndpoint={`/admin/plates/content-image/${plate ? 'edit' : 'create'}`} />
      {content !== initial && <input type="hidden" name="descriptionHtml" value={content} />}
    </div>
  );
}

export default function Admin() {
  const openAction = useAdminAction();
  const [requestedTab, setTab] = useState<TabKey>('dashboard');
  const [requestedCmsPanel, setCmsPanel] = useState<'branches' | 'menus' | 'sections'>('branches');
  const [requestedSystemPanel, setSystemPanel] = useState<'notifications' | 'logs' | 'website'>('notifications');
  const [collapsed, setCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [dark, setDark] = useState(false);
  const [stats, setStats] = useState<Stats>();
  const [plates, setPlates] = useState<GridPlate[]>([]);
  const [platePage, setPlatePage] = useState(1);
  const [stockLoading, setStockLoading] = useState(false);
  const loadRequest = useRef(0);
  const [platePages, setPlatePages] = useState(1);
  const [plateQuery, setPlateQuery] = useState('');
  const [transactionPlates, setTransactionPlates] = useState<GridPlate[]>([]);
  const [consultationPage, setConsultationPage] = useState(1);
  const [consultationPages, setConsultationPages] = useState(1);
  const [customerPage, setCustomerPage] = useState(1);
  const [customerQuery, setCustomerQuery] = useState('');
  const [customerPages, setCustomerPages] = useState(1);
  const [customerTotal, setCustomerTotal] = useState(0);
  const customerRequest = useRef(0);
  const [customerLoading, setCustomerLoading] = useState(false);
  const [transactionCustomers, setTransactionCustomers] = useState<Customer[]>([]);
  const [consultations, setConsultations] = useState<Consultation[]>([]);
  const [pendingConsultationStatuses, setPendingConsultationStatuses] = useState<Record<string, string>>({});
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [transactions, setTransactions] = useState<TxRow[]>([]);
  const [staffNotifications, setStaffNotifications] = useState(false);
  const { notifications, orderAlert, unreadCount: unreadNotifs, markAllRead, soundBlocked, playOrderSound, refreshNotifications } = useAdminNotifications(staffNotifications);
  const [logs, setLogs] = useState<LogRow[]>([]);
  const [branches, setBranches] = useState<{ id: string; name: string; address: string; hotline: string; active?: boolean }[]>([]);
  const [menus, setMenus] = useState<MenuRow[]>([]);
  const [sections, setSections] = useState<SectionRow[]>([]);
  const [permissions, setPermissions] = useState<string[]>([]);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [accessLoaded, setAccessLoaded] = useState(false);
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [txPrefill, setTxPrefill] = useState<{
    plateId: string;
    customerId: string;
    salePrice: string;
    consultationId: string;
    label: string;
  } | null>(null);
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [homePlateShelves, setHomePlateShelves] = useState<{
    value: unknown;
    newsValue: unknown;
  } | null>(null);
  const [homePostCategories, setHomePostCategories] = useState<{ id: string; slug: string; name: string }[]>([]);
  const [homeShelfBanners, setHomeShelfBanners] = useState<{ id: string; title: string; position?: string; homeShelfId?: string | null; shelfPlacement?: string | null; active: boolean }[]>([]);
  const [bannerShelfContext, setBannerShelfContext] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [busy, setBusy] = useState(false);
  const formSaving = useRef(false);
  const [editing, setEditing] = useState<GridPlate>();
  const [plateEditorVersion, setPlateEditorVersion] = useState(0);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const allowedDestinations = accessibleAdminDestinations(permissions, isSuperAdmin);
  if (staffNotifications && !allowedDestinations.includes('system')) allowedDestinations.push('system');
  const tab = allowedDestinations.includes(requestedTab) ? requestedTab : allowedDestinations.find((item): item is TabKey => item !== 'import');
  const can = useCallback((permission: string) => isSuperAdmin || permissions.includes(permission), [isSuperAdmin, permissions]);
  const cmsItems = ([['branches', 'Chi nhánh', 'branches.manage'], ['menus', 'Menu điều hướng', 'settings.manage'], ['sections', 'Hiển thị trang chủ', 'settings.manage']] as const)
    .filter(([, , permission]) => can(permission));
  const systemItems = ([['notifications', 'Thông báo', 'notifications.read'], ['logs', 'Nhật ký hoạt động', 'dashboard.read'], ['website', 'Cấu hình website', 'settings.manage']] as const)
    .filter(([key, , permission]) => key === 'notifications' ? staffNotifications : can(permission));
  const cmsPanel = cmsItems.find(([key]) => key === requestedCmsPanel)?.[0] ?? cmsItems[0]?.[0];
  const systemPanel = systemItems.find(([key]) => key === requestedSystemPanel)?.[0] ?? systemItems[0]?.[0];

  const activateTab = useCallback((nextTab: TabKey) => {
    setTab(nextTab);
    setError('');
    setMobileMenuOpen(false);

    const url = new URL(window.location.href);
    url.searchParams.delete('sub');
    url.searchParams.delete('featured');
    if (nextTab === 'dashboard') {
      url.searchParams.delete('tab');
    } else {
      url.searchParams.set('tab', nextTab);
    }

    if (url.pathname !== window.location.pathname || url.search !== window.location.search) {
      window.history.pushState({ tab: nextTab }, '', `${url.pathname}${url.search}${url.hash}`);
    }
  }, []);

  useEffect(() => {
    const syncTabFromUrl = () => {
      const sp = new URL(window.location.href).searchParams;
      const value = sp.get('tab');
      if (value === 'listings') {
        setTab('news');
      } else {
        setTab(value && TAB_KEYS.includes(value as TabKey) ? value as TabKey : 'dashboard');
      }
    };

    syncTabFromUrl();
    window.addEventListener('popstate', syncTabFromUrl);
    return () => window.removeEventListener('popstate', syncTabFromUrl);
  }, []);

  useEffect(() => {
    try {
      setDark(localStorage.getItem('kbs_admin_dark') === 'true');
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileMenuOpen]);

  const toggleDark = () => {
    setDark((d) => {
      const next = !d;
      try {
        localStorage.setItem('kbs_admin_dark', String(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 4000);
  }, []);

  const [requestCache, setRequestCache] = useState(() => new Map<string, Promise<unknown>>());
  const knownRevision = useRef<string | undefined>(undefined);

  const api = useCallback(async (path: string, init?: RequestInit) => {
    const method = (init?.method ?? 'GET').toUpperCase();
    const read = method === 'GET';
    const cached = read ? requestCache.get(path) : undefined;
    if (cached) return cached;

    const request = (async () => {
      const response = await apiFetch(path, { ...init, cache: 'no-store' }, '/admin/login').catch(error => {
        if (error instanceof TypeError) throw new Error('Không kết nối được với máy chủ. Vui lòng kiểm tra kết nối và thử lại.');
        throw error;
      });
      const data = response.status === 204 ? null : await response.json();
      if (!response.ok) throw new Error(Array.isArray(data?.message) ? data.message.join(', ') : data?.message ?? 'Thao tác thất bại.');
      if (!read) requestCache.clear();
      return data;
    })();

    if (read) {
      if (requestCache.size >= 150) {
        const oldest = requestCache.keys().next().value;
        if (oldest !== undefined) requestCache.delete(oldest);
      }
      requestCache.set(path, request);
    }
    try {
      return await request;
    } catch (error) {
      if (read && requestCache.get(path) === request) requestCache.delete(path);
      throw error;
    }
  }, [requestCache]);

  useEffect(() => {
    let stopped = false;
    let pending = false;
    async function checkRevision() {
      if (pending || document.visibilityState === 'hidden') return;
      pending = true;
      try {
        const response = await apiFetch('/admin/revision', { cache: 'no-store' }, '/admin/login');
        if (stopped || !response.ok) return;
        const { revision } = await response.json() as { revision: string };
        if (stopped || typeof revision !== 'string') return;
        if (knownRevision.current && knownRevision.current !== revision) {
          setRequestCache(new Map());
        }
        knownRevision.current = revision;
      } catch {
        // Keep the current view if a background check fails.
      } finally {
        pending = false;
      }
    }
    void checkRevision();
    const timer = window.setInterval(checkRevision, 15000);
    document.addEventListener('visibilitychange', checkRevision);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', checkRevision);
    };
  }, []);

  const load = useCallback(async () => {
    const request = ++loadRequest.current;
    setStockLoading(tab === 'plates' || tab === 'consultations');
    try {
      let statsResult: Stats | null = null;
      let stock: { items: GridPlate[]; pages: number } | null = null;
      let consultation: { items: Consultation[]; pages: number } | null = null;

      if (tab === 'dashboard') {
        statsResult = await api('/admin/dashboard') as Stats;
      } else if (tab === 'plates') {
        stock = await api(`/admin/plates?${new URLSearchParams({
          limit: '25', page: String(platePage), q: plateQuery.trim(),
        })}`) as { items: GridPlate[]; pages: number };
      } else if (tab === 'consultations') {
        consultation = await api(`/admin/consultations?limit=20&page=${consultationPage}`) as { items: Consultation[]; pages: number };
      }

      if (request !== loadRequest.current) return;
      if (statsResult) setStats(statsResult as Stats);
      if (stock) {
        const result = stock as { items: GridPlate[]; pages: number };
        setPlates(result.items);
        const lastPage = Math.max(1, result.pages);
        setPlatePages(lastPage);
        if (platePage > lastPage) setPlatePage(lastPage);
      }
      if (consultation) {
        const result = consultation as { items: Consultation[]; pages: number };
        setConsultations(result.items);
        const lastPage = Math.max(1, result.pages);
        setConsultationPages(lastPage);
        if (consultationPage > lastPage) setConsultationPage(lastPage);
      }
    } catch (error) {
      if (request === loadRequest.current) setError(error instanceof Error ? error.message : 'Không tải được dữ liệu.');
    } finally {
      if (request === loadRequest.current) setStockLoading(false);
    }
  }, [api, consultationPage, platePage, plateQuery, tab]);

  useEffect(() => {
    let cancelled = false;

    async function loadSessionData() {
      const identity = await api('/auth/me').catch(() => null);
      if (cancelled) return;

      if (identity && typeof identity === 'object') {
        const info = identity as { roles?: ({ slug: string } | string)[]; permissions?: string[] };
        const granted = Array.isArray(info.permissions) ? info.permissions : [];
        const superAdmin = Boolean(info.roles?.some(role =>
          (typeof role === 'string' ? role : role.slug) === 'super-admin',
        ));
        setPermissions(granted);
        setIsSuperAdmin(superAdmin);
        setStaffNotifications(Boolean(info.roles?.some(role => isStaffRole(typeof role === 'string' ? role : role.slug))));
      }
      setAccessLoaded(true);
    }

    void loadSessionData();
    return () => {
      cancelled = true;
    };
  }, [api]);

  const loadSecondary = useCallback(
    async (activeTab: TabKey) => {
      try {
        if (activeTab === 'crm') {
          const request = ++customerRequest.current;
          setCustomerLoading(true);
          const res = await api(`/admin/customers?limit=20&page=${customerPage}&q=${encodeURIComponent(customerQuery)}`)
            .finally(() => { if (request === customerRequest.current) setCustomerLoading(false); }) as { items: Customer[]; pages: number; total: number };
          if (request !== customerRequest.current) return;
          setCustomers(res.items);
          setCustomerTotal(res.total);
          const lastCustomerPage = Math.max(1, res.pages);
          setCustomerPages(lastCustomerPage);
          if (customerPage > lastCustomerPage) setCustomerPage(lastCustomerPage);
        } else if (activeTab === 'transactions') {
          const [txs, custs, stock] = await Promise.all([
            api('/admin/transactions'),
              can('transactions.create') && can('customers.read') ? api('/admin/customers?limit=100') : { items: [] },
              can('transactions.create') && can('plates.read') ? api('/admin/plates?limit=100') : { items: [] },
          ]);
          setTransactionPlates((stock as { items: GridPlate[] }).items);
          setTransactions(txs as TxRow[]);
          setTransactionCustomers((custs as { items: Customer[] }).items);
        } else if (activeTab === 'cms') {
          const [b, mns, secs] = await Promise.all([
            can('branches.manage') ? api('/admin/branches') : [],
            can('settings.manage') ? api('/admin/menus') : [],
            can('settings.manage') ? api('/admin/homepage-sections') : [],
          ]);
          setBranches(b as typeof branches);
          setMenus(Array.isArray(mns) ? (mns as MenuRow[]) : []);
          setSections(Array.isArray(secs) ? (secs as SectionRow[]) : []);
        } else if (activeTab === 'home-shelves') {
          setHomePlateShelves(null);
          const [settings, bns, postCats] = await Promise.all([
            api('/admin/settings') as Promise<{
              homePlateShelves?: unknown;
              homeNewsConfig?: unknown;
            }>,
            can('banners.read') ? api('/admin/banners') : [],
            can('posts.read') ? api('/admin/posts/categories') : [],
          ]);
          setHomePlateShelves({
            value: settings.homePlateShelves,
            newsValue: settings.homeNewsConfig,
          });
          setHomePostCategories(
            Array.isArray(postCats) ? (postCats as { id: string; slug: string; name: string }[]) : [],
          );
          setHomeShelfBanners(
            Array.isArray(bns)
              ? (bns as { id: string; title: string; position?: string; homeShelfId?: string | null; shelfPlacement?: string | null; active: boolean }[]).filter(
                  (b) => b.position === 'HOME_SHELF',
                )
              : [],
          );
        } else if (activeTab === 'system') {
          const [l, st] = await Promise.all([
            can('dashboard.read') ? api('/admin/activity-logs?limit=30') as Promise<{ items: LogRow[] }> : { items: [] },
            can('settings.manage') ? api('/admin/settings') : {},
          ]);
          setLogs(l.items);
          setSettings((st as Record<string, string>) ?? {});
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Không tải được dữ liệu.');
      }
    },
    [api, can, customerPage, customerQuery],
  );

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (tab) void loadSecondary(tab);
  }, [tab, loadSecondary]);

  useEffect(() => {
    if (tab === 'transactions' && txPrefill) openAdminForm('transaction-editor');
  }, [tab, txPrefill]);

  async function savePlate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (formSaving.current) return;
    formSaving.current = true;
    setBusy(true);
    setError('');
    const form = e.currentTarget;
    const f = new FormData(form);
    const body = {
      number: f.get('number'),
      provinceCode: f.get('provinceCode'),
      province: f.get('province'),
      vehicleType: f.get('vehicleType'),
      price: f.get('price'),
      originalPrice: String(f.get('originalPrice') ?? '').trim() || null,
      descriptionHtml: f.get('descriptionHtml') ?? undefined,
      status: f.get('status'),
      published: f.get('published') === 'on',
      vip: f.get('vip') === 'on',
      autoClassify: f.get('autoClassify') === 'on',
      expectedUpdatedAt: editing?.updatedAt,
    };
    try {
      await api(editing ? `/admin/plates/${editing.id}` : '/admin/plates', {
        method: editing ? 'PATCH' : 'POST',
        body: JSON.stringify(body),
      });
      setEditing(undefined);
      form.reset();
      form.closest('dialog')?.close();
      showToast('Đã lưu thông tin biển số.');
      await load();
    } catch (x) {
      setError(x instanceof Error ? x.message : 'Lưu không thành công.');
    } finally {
      formSaving.current = false;
      setBusy(false);
    }
  }

  function removePlate(plate: GridPlate) {
    openAction({
      title: 'Chuyển biển số vào thùng rác',
      label: 'Chuyển vào thùng rác',
      description: `Ẩn biển số ${plate.number} khỏi kho?`,
      danger: true,
      submit: async () => {
        await api(`/admin/plates/${plate.id}`, { method: 'DELETE' });
        showToast(`Đã ẩn biển số ${plate.number}.`);
        await load();
      },
    });
  }

  async function createCustomer(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (formSaving.current) return;
    formSaving.current = true;
    setBusy(true);
    setError('');
    const form = e.currentTarget;
    const f = new FormData(form);
    try {
      await api('/admin/customers', {
        method: 'POST',
        body: JSON.stringify({
          name: f.get('name'),
          phone: f.get('phone'),
          email: f.get('email') || undefined,
          notes: f.get('notes') || undefined,
        }),
      });
      form.reset();
      form.closest('dialog')?.close();
      showToast('Đã thêm khách hàng mới.');
      await loadSecondary('crm');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể thêm khách hàng.');
    } finally {
      formSaving.current = false;
      setBusy(false);
    }
  }

  async function createTransaction(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (formSaving.current) return;
    formSaving.current = true;
    setBusy(true);
    setError('');
    const form = e.currentTarget;
    const f = new FormData(form);
    const consultationId = String(f.get('consultationId') ?? '').trim();
    try {
      await api('/admin/transactions', {
        method: 'POST',
        body: JSON.stringify({
          plateId: f.get('plateId'),
          customerId: f.get('customerId'),
          salePrice: f.get('salePrice'),
          legalVerified: f.get('legalVerified') === 'on',
          verificationNote: f.get('verificationNote'),
          ...(consultationId ? { consultationId } : {}),
        }),
      });
      form.reset();
      form.closest('dialog')?.close();
      setTxPrefill(null);
      showToast('Đã xác minh pháp lý, giữ chỗ biển số và tạo giao dịch mới.');
      await loadSecondary('transactions');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không tạo được giao dịch.');
    } finally {
      formSaving.current = false;
      setBusy(false);
    }
  }

  async function updateTxStatus(txId: string, status: string, note?: string) {
    await api(`/admin/transactions/${txId}/status`, { method: 'PATCH', body: JSON.stringify({ status, note }) });
    showToast(`Đã cập nhật giao dịch: ${getTxStatusLabel(status)}.`);
    await loadSecondary('transactions');
    await load();
  }

  async function updateConsultationStatus(id: string, status: string) {
    setPendingConsultationStatuses(current => ({ ...current, [id]: status }));
    setError('');
    try {
      const saved = await api(`/admin/consultations/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }) as Pick<Consultation, 'status'>;
      setConsultations(current => current.map(item => item.id === id ? { ...item, status: saved.status } : item));
      refreshNotifications();
      showToast('Đã cập nhật trạng thái yêu cầu.');
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Không lưu được trạng thái tư vấn.');
    } finally {
      setPendingConsultationStatuses(current => {
        const next = { ...current };
        delete next[id];
        return next;
      });
    }
  }

  function cancelTransaction(transaction: TxRow) {
    const paid = BigInt(transaction.paidAmount);
    openAction({
      title: 'Hủy giao dịch',
      description: `Giao dịch ${transaction.reference} · Biển ${transaction.plate.number}. Biển sẽ được mở lại sau khi hủy.${paid > BigInt(0) ? ` Đã thu ${paid.toLocaleString('vi-VN')} ₫. Nếu cần hoàn tiền, xử lý qua mục Hoàn tiền.` : ''}`,
      label: 'Xác nhận hủy',
      closeLabel: 'Quay lại',
      danger: true,
      fields: [{ name: 'reason', label: 'Lý do hủy', maxLength: 1000, multiline: true }],
      submit: ({ reason }) => updateTxStatus(transaction.id, 'CANCELLED', reason),
    });
  }

  function restoreTransaction(transaction: TxRow) {
    openAction({
      title: 'Hoàn tác hủy giao dịch',
      description: `Giao dịch ${transaction.reference} sẽ trở về bước trước khi hủy và hệ thống sẽ giữ lại biển ${transaction.plate.number}.`,
      label: 'Hoàn tác hủy',
      closeLabel: 'Quay lại',
      submit: async () => {
        await api(`/admin/transactions/${transaction.id}/restore`, { method: 'PATCH' });
        showToast('Đã khôi phục giao dịch.');
        await loadSecondary('transactions');
        await load();
      },
    });
  }

  function recordDeposit(transaction: TxRow) {
    openAction({
      title: 'Ghi nhận đặt cọc',
      label: 'Ghi nhận',
      description: `Giao dịch ${transaction.reference} · Biển ${transaction.plate.number}. Khoản cọc sẽ chờ xác nhận.`,
      fields: [{ name: 'amount', label: 'Số tiền đặt cọc (VNĐ)', maxLength: 15, pattern: '[0-9]{1,15}', numeric: true }],
      submit: async ({ amount }) => {
        await api(`/admin/transactions/${transaction.id}/deposits`, {
          method: 'POST',
          body: JSON.stringify({ amount }),
        });
        showToast('Đã ghi nhận yêu cầu đặt cọc (chờ xác nhận).');
        await loadSecondary('transactions');
      },
    });
  }

  async function verifyDeposit(depId: string) {
    try {
      await api(`/admin/deposits/${depId}/verify`, { method: 'PATCH' });
      showToast('Đã xác nhận đặt cọc.');
      await loadSecondary('transactions');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Xác nhận thất bại.');
    }
  }

  function recordPayment(transaction: TxRow) {
    const price = BigInt(transaction.salePrice);
    const paid = BigInt(transaction.paidAmount);
    const due = price - paid;
    openAction({
      title: 'Ghi nhận thanh toán',
      label: 'Ghi nhận',
      description: `Giao dịch ${transaction.reference} · Biển ${transaction.plate.number}. Khoản thanh toán sẽ chờ xác nhận.`,
      summary: [
        { label: 'Giá giao dịch', value: `${price.toLocaleString('vi-VN')} ₫` },
        { label: 'Đã thu', value: `${paid.toLocaleString('vi-VN')} ₫` },
        { label: 'Còn phải thu', value: `${due.toLocaleString('vi-VN')} ₫`, emphasized: true },
      ],
      fields: [{
        name: 'amount',
        label: 'Số tiền thanh toán lần này (VNĐ)',
        pattern: '[0-9]{1,15}|[0-9]{1,3}(?:[.][0-9]{3}){1,4}|[0-9]{1,3}(?:,[0-9]{3}){1,4}',
        inputMode: 'decimal',
      }],
      submit: async ({ amount }) => {
        const payment = BigInt(amount.replace(/[.,]/g, ''));
        if (payment === BigInt(0)) {
          throw new Error('Số tiền thanh toán phải lớn hơn 0 ₫.');
        }
        if (payment > due) {
          throw new Error(`Số tiền thanh toán vượt số còn phải thu (${due.toLocaleString('vi-VN')} ₫).`);
        }
        await api(`/admin/transactions/${transaction.id}/payments`, {
          method: 'POST',
          body: JSON.stringify({ amount: payment.toString() }),
        });
        showToast('Đã ghi nhận khoản thanh toán (chờ kế toán xác nhận).');
        await loadSecondary('transactions');
      },
    });
  }

  async function verifyPayment(payId: string) {
    try {
      await api(`/admin/payments/${payId}/verify`, { method: 'PATCH' });
      showToast('Đã xác nhận thanh toán và cập nhật công nợ.');
      await loadSecondary('transactions');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Xác nhận thanh toán thất bại.');
    }
  }

  function requestRefund(transaction: TxRow) {
    openAction({
      title: 'Yêu cầu hoàn tiền',
      label: 'Tạo yêu cầu',
      description: `Giao dịch ${transaction.reference} · Biển ${transaction.plate.number} · Đã thu ${Number(transaction.paidAmount).toLocaleString('vi-VN')} ₫.`,
      fields: [{ name: 'amount', label: 'Số tiền hoàn (VNĐ)', maxLength: 15, pattern: '0*[1-9][0-9]*', numeric: true }, { name: 'reason', label: 'Lý do hoàn tiền', minLength: 3, maxLength: 500, multiline: true }],
      submit: async ({ amount, reason }) => {
        await api(`/admin/transactions/${transaction.id}/refunds`, {
          method: 'POST',
          body: JSON.stringify({ amount, reason }),
        });
        showToast('Đã tạo yêu cầu hoàn tiền.');
        await loadSecondary('transactions');
      },
    });
  }

  async function processRefund(refId: string) {
    try {
      await api(`/admin/refunds/${refId}/process`, { method: 'PATCH' });
      showToast('Đã xử lý hoàn tiền và hoàn trạng thái giao dịch.');
      await loadSecondary('transactions');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Xử lý hoàn tiền thất bại.');
    }
  }

  async function createBranch(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (formSaving.current) return;
    formSaving.current = true;
    setBusy(true);
    setError('');
    const form = e.currentTarget;
    const f = new FormData(form);
    try {
      await api('/admin/branches', {
        method: 'POST',
        body: JSON.stringify({ name: f.get('name'), address: f.get('address'), hotline: f.get('hotline') }),
      });
      form.reset();
      form.closest('dialog')?.close();
      showToast('Đã thêm chi nhánh.');
      await loadSecondary('cms');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi thêm chi nhánh.');
    } finally {
      formSaving.current = false;
      setBusy(false);
    }
  }

  function removeBranch(id: string) {
    openAction({
      title: 'Xóa chi nhánh',
      label: 'Xóa chi nhánh',
      description: 'Xóa chi nhánh này khỏi danh sách?',
      danger: true,
      submit: async () => {
        await api(`/admin/branches/${id}`, { method: 'DELETE' });
        showToast('Đã xóa chi nhánh.');
        await loadSecondary('cms');
      },
    });
  }

  async function createMenu(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (formSaving.current) return;
    formSaving.current = true;
    setBusy(true);
    setError('');
    const form = e.currentTarget;
    const f = new FormData(form);
    try {
      await api('/admin/menus', {
        method: 'POST',
        body: JSON.stringify({
          label: f.get('label'),
          href: f.get('href'),
          location: f.get('location') || 'header',
          sortOrder: Number(f.get('sortOrder') || 0),
          visible: true,
        }),
      });
      form.reset();
      form.closest('dialog')?.close();
      showToast('Đã thêm liên kết menu.');
      await loadSecondary('cms');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi thêm menu.');
    } finally {
      formSaving.current = false;
      setBusy(false);
    }
  }

  async function toggleMenuVisible(m: MenuRow) {
    try {
      await api(`/admin/menus/${m.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          label: m.label,
          href: m.href,
          location: m.location,
          sortOrder: m.sortOrder,
          visible: !m.visible,
        }),
      });
      showToast('Đã cập nhật hiển thị menu.');
      await loadSecondary('cms');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi cập nhật menu.');
    }
  }

  function removeMenu(id: string) {
    openAction({
      title: 'Xóa mục menu',
      label: 'Xóa mục menu',
      description: 'Xóa mục menu này?',
      danger: true,
      submit: async () => {
        await api(`/admin/menus/${id}`, { method: 'DELETE' });
        showToast('Đã xóa mục menu.');
        await loadSecondary('cms');
      },
    });
  }

  async function toggleSectionVisible(s: SectionRow) {
    try {
      await api(`/admin/homepage-sections/${s.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          title: s.title,
          subtitle: s.subtitle ?? undefined,
          sortOrder: s.sortOrder,
          visible: !s.visible,
        }),
      });
      showToast(s.visible ? `Đã ẩn khối "${s.title}" trên trang chủ.` : `Đã hiển thị khối "${s.title}".`);
      await loadSecondary('cms');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi cập nhật khối trang chủ.');
    }
  }

  async function saveSettings(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (formSaving.current) return;
    formSaving.current = true;
    setBusy(true);
    setError('');
    const form = e.currentTarget;
    const f = new FormData(form);
    const entries: Record<string, string> = {};
    for (const [k, v] of f.entries()) entries[k] = String(v);
    try {
      await api('/admin/settings', { method: 'PUT', body: JSON.stringify({ entries }) });
      form.closest('dialog')?.close();
      showToast('Đã lưu cấu hình hệ thống.');
      await loadSecondary('system');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi lưu cấu hình.');
    } finally {
      formSaving.current = false;
      setBusy(false);
    }
  }

  async function markAllNotifsRead() {
    try {
      await api('/admin/notifications/read-all', { method: 'POST' });
      markAllRead();
      showToast('Đã đánh dấu tất cả thông báo là đã đọc.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không cập nhật được thông báo.');
    }
  }

  async function logout() {
    await apiFetch('/auth/logout', { method: 'POST' }).catch(() => {});
    clearAccessToken();
    window.location.assign('/admin/login');
  }


  return (
    <div className="adminApp" data-theme={dark ? 'dark' : 'light'} data-collapsed={collapsed ? 'true' : 'false'}>
      {mobileMenuOpen && <div className="adminBackdrop" onClick={() => setMobileMenuOpen(false)} aria-hidden="true" />}

      <AdminSidebar active={tab} allowed={allowedDestinations} collapsed={collapsed} mobileOpen={mobileMenuOpen}
        onToggle={() => mobileMenuOpen ? setMobileMenuOpen(false) : setCollapsed(value => !value)}
        onNavigate={activateTab} onLogout={() => void logout()} />

      <div className="adminMain" inert={mobileMenuOpen}>
        <header className="adminTop">
          <div className="adminTopLeft">
            <button
              type="button"
              className="adminMobileMenuBtn"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Mở menu quản trị"
              aria-expanded={mobileMenuOpen}
              aria-controls="admin-navigation"
            >
              <MenuIcon size={20} aria-hidden="true" />
            </button>
            <h1>{tab ? pageTitles[tab] : 'Quản trị'}</h1>
          </div>
          <div className="adminTopActions">
            {staffNotifications && <button
              type="button"
              className="admBtn"
              onClick={() => { setSystemPanel('notifications'); activateTab('system'); }}
              aria-label={`Thông báo hệ thống (${unreadNotifs} chưa đọc)`}
            >
              <Bell size={16} aria-hidden="true" />
              {unreadNotifs > 0 && <span className="admBadge">{unreadNotifs}</span>}
            </button>}
            <button
              type="button"
              className="admBtn"
              onClick={toggleDark}
              aria-label={dark ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}
            >
              {dark ? <Sun size={16} aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />}
              <span>{dark ? 'Sáng' : 'Tối'}</span>
            </button>
            <button type="button" className="admBtn" onClick={() => void logout()}>
              <LogOut size={15} aria-hidden="true" />
              <span>Đăng xuất</span>
            </button>
          </div>
        </header>

        <main id="main-content" tabIndex={-1}>
          {staffNotifications && soundBlocked && (
            <button type="button" className="admBtn" onClick={() => void playOrderSound()}>Bật âm báo đơn hàng</button>
          )}
          {!accessLoaded && <p role="status">Đang tải quyền truy cập…</p>}
          {error && <p className="adminError" role="alert">{error}</p>}
          {(orderAlert || toast) && (
            <div className="adminToast" role="status" aria-live="polite">
              {orderAlert || toast}
            </div>
          )}

          {tab === 'dashboard' && (
            <>
              <section className="adminPanel adminOverview">
                <div className="panelHeading">
                  <h2>Hoạt động vận hành</h2>
                  <div className="adminQuickActions">
                    {can('consultations.read') && <button type="button" className="admBtn" onClick={() => activateTab('consultations')}>Yêu cầu tư vấn <ArrowRight size={15} aria-hidden="true" /></button>}
                    {can('plates.read') && <button type="button" className="admBtn admBtnPrimary" onClick={() => activateTab('plates')}>Mở kho biển số <ArrowRight size={15} aria-hidden="true" /></button>}
                  </div>
                </div>
                <div className="statGrid">
                  {[
                    ['Tổng biển số', stats?.plates],
                    ['Đang khả dụng', stats?.totalAvailable],
                    ['Đang giữ chỗ', stats?.totalReserved],
                    ['Đã giao dịch', stats?.totalSold],
                    ['Yêu cầu mới', stats?.newConsultations],
                    ['Yêu cầu từ giỏ / giữ chỗ', stats?.cartRequests],
                    ['Biển đang trong giỏ', stats?.activeCartItems],
                    ['Tổng khách hàng', stats?.totalCustomers],
                  ].map(([label, value]) => (
                    <article key={label}>
                      <small>{label}</small>
                      <b>{value ?? '—'}</b>
                    </article>
                  ))}
                </div>
              </section>
              <section className="adminPanel adminOverview adminFinanceOverview">
                <div className="panelHeading">
                  <h2>Giá trị giao dịch</h2>
                  {can('transactions.read') && <button type="button" className="admBtn" onClick={() => activateTab('transactions')}>Mở giao dịch <ArrowRight size={15} aria-hidden="true" /></button>}
                </div>
                <div className="statGrid">
                  <article><small>Giao dịch hoàn thành</small><b>{stats ? `${Number(stats.totalTransactionValue).toLocaleString('vi-VN')} ₫` : '—'}</b></article>
                  <article><small>Tiền cọc đã xác nhận</small><b>{stats ? `${Number(stats.totalDepositValue).toLocaleString('vi-VN')} ₫` : '—'}</b></article>
                </div>
              </section>
              {stats && <AdminCharts byProvince={stats.byProvince ?? []} byVehicle={stats.byVehicle ?? []} />}
            </>
          )}

          {tab === 'plates' && (
            <div style={{ display: 'grid', gap: '18px' }}>
              <div className="adminColumns">
              <ExcelGrid
                plates={plates}
                page={platePage}
                pages={platePages}
                pageLoading={stockLoading}
                onPage={setPlatePage}
                query={plateQuery}
                onQuery={(value) => { setPlatePage(1); setPlateQuery(value); }}
                api={api}
                onReload={load}
                onCreate={can('plates.create') ? () => {
                  setEditing(undefined);
                  openAdminForm('plate-editor');
                } : undefined}
                onEdit={can('plates.update') ? (p) => {
                  setEditing(p);
                  openAdminForm('plate-editor');
                } : undefined}
                onArchive={can('plates.delete') ? removePlate : undefined}
                onError={setError}
                onToast={showToast}
              />
              <AdminFormDialog title={editing ? `Sửa biển số ${editing.number}` : 'Thêm biển số'} id="plate-editor" trigger={false} error={error} pending={busy}
                onClose={() => setPlateEditorVersion(version => version + 1)}>
                <form key={`${editing?.id ?? 'new'}:${plateEditorVersion}`} className="adminPanel plateForm" id="plateForm" onSubmit={savePlate}>
                  <div className="panelHeading">
                    <div>
                      <h2>{editing ? `Sửa biển số: ${editing.number}` : 'Thêm biển số'}</h2>
                      <small>Tự động phân loại khi lưu</small>
                    </div>
                  </div>
                  <label>
                    Số biển
                    <input required name="number" minLength={3} defaultValue={editing?.number ?? ''} placeholder="51K-888.88" />
                  </label>
                  <div className="formPair">
                    <label>
                      Mã tỉnh
                      <input required name="provinceCode" defaultValue={editing?.provinceCode ?? ''} placeholder="51" />
                    </label>
                    <label>
                      Tỉnh thành
                      <input required name="province" defaultValue={editing?.province ?? ''} placeholder="TP. Hồ Chí Minh" />
                    </label>
                  </div>
                  <label>
                    Loại phương tiện
                    <select name="vehicleType" defaultValue={editing?.vehicleType ?? 'CAR'}>
                      <option value="CAR">Ô tô</option>
                      <option value="MOTORBIKE">Xe máy</option>
                    </select>
                  </label>
                  <div className="formPair">
                    <label>
                      Giá (VNĐ)
                      <input required name="price" type="number" min="0" step="1" defaultValue={editing?.price ?? ''} />
                    </label>
                    <label>
                      Giá gốc (VNĐ, tùy chọn)
                      <input name="originalPrice" type="number" min="0" step="1" defaultValue={editing?.originalPrice ?? ''} />
                    </label>
                  </div>
                  <label>
                    Trạng thái
                    <select name="status" defaultValue={editing?.status ?? 'AVAILABLE'}>
                      {PLATE_STATUS_OPTIONS.map((s) => (
                        <option key={s} value={s}>
                          {getPlateStatusLabel(s)}
                        </option>
                      ))}
                    </select>
                  </label>
                   <PlateDescriptionEditor plate={editing} disabled={busy} />
                  <label className="checkLabel">
                    <input type="checkbox" name="published" defaultChecked={editing?.published ?? false} />
                    <span>Công khai trên website</span>
                  </label>
                  <label className="checkLabel">
                    <input type="checkbox" name="vip" defaultChecked={editing?.vip ?? false} />
                    <span>Biển số VIP</span>
                  </label>
                  <label className="checkLabel">
                    <input type="checkbox" name="autoClassify" defaultChecked={!editing} />
                    <span>Tự động phân loại lại theo dãy số</span>
                  </label>
                  <button className="admBtn admBtnPrimary" type="submit" disabled={busy}>
                    <span>{busy ? 'Đang lưu…' : 'Lưu biển số'}</span>
                    <ArrowRight size={16} aria-hidden="true" />
                  </button>
                </form>
              </AdminFormDialog>
              </div>
               {can('plates.update') && <AdminTrashPanel api={api} onToast={showToast} onError={setError} onRestored={load} />}
            </div>
          )}

          {tab === 'catalog' && <AdminCatalogOps api={api} onToast={showToast} onError={setError} can={can} />}

          {tab === 'consultations' && (
            <section className="adminPanel">
              <div className="tableScroll">
                <table>
                  <thead>
                    <tr>
                      <th>Khách hàng</th>
                      <th>Liên hệ &amp; Nguồn</th>
                      <th>Nhu cầu &amp; Biển số</th>
                      <th>Trạng thái &amp; Giữ chỗ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {consultations.map((i) => {
                      const pendingStatus = pendingConsultationStatuses[i.id];
                      const hasCompletedTransaction = i.transactions?.some(transaction => transaction.status === 'COMPLETED');
                      const sourceLabel =
                        i.source === 'CART_HOLD_REQUEST'
                          ? 'Giỏ hàng · Giữ chỗ'
                          : i.source === 'CART_CONSULTATION'
                            ? 'Giỏ hàng · Tư vấn'
                            : 'Form trực tiếp';
                      const canLockTx =
                        can('transactions.read') && can('transactions.create') && can('customers.read') && can('plates.read') &&
                        Boolean(i.plate && i.customerId) &&
                        i.plate?.status === 'AVAILABLE' &&
                        (!i.transactions || i.transactions.length === 0);

                      return (
                        <tr key={i.id}>
                          <td>
                            <b>{i.name}</b>
                            <small>{new Date(i.createdAt).toLocaleDateString('vi-VN')}</small>
                          </td>
                          <td>
                            <a href={`tel:${i.phone}`}>{i.phone}</a>
                            <small style={{ display: 'block' }}>{sourceLabel}</small>
                          </td>
                          <td className="admWrapCell">
                            <b>{i.plate?.number ?? i.plateNumber ?? 'Tư vấn chung'}</b>
                            {i.plate && (
                              <small style={{ display: 'block' }}>
                                Trạng thái kho: <b>{getPlateStatusLabel(i.plate.status)}</b> · {Number(i.plate.price).toLocaleString('vi-VN')} ₫
                              </small>
                            )}
                            {i.message && <small style={{ display: 'block' }}>{i.message}</small>}
                          </td>
                          <td>
                            <div style={{ display: 'grid', gap: '6px' }}>
                              {can('consultations.update') ? <select
                                className="excelCellInput"
                                aria-label={`Trạng thái tư vấn của ${i.name}`}
                                value={pendingStatus ?? i.status}
                                disabled={pendingStatus !== undefined || hasCompletedTransaction}
                                onChange={e => void updateConsultationStatus(i.id, e.currentTarget.value)}
                              >
                                {CONSULTATION_STATUS_OPTIONS.map((s) => (
                                  <option key={s} value={s}>
                                    {getConsultationStatusLabel(s)}
                                  </option>
                                ))}
                              </select> : <span>{getConsultationStatusLabel(i.status)}</span>}
                              {pendingStatus !== undefined && <small role="status">Đang lưu…</small>}
                              {i.transactions && i.transactions.length > 0 ? (
                                <small>
                                  GD: <b>{i.transactions.map((t) => `${t.reference} (${getTxStatusLabel(t.status)})`).join(', ')}</b>
                                </small>
                              ) : (
                                canLockTx &&
                                i.plate &&
                                !['CLOSED', 'SPAM'].includes(pendingStatus ?? i.status) &&
                                i.customerId && (
                                  <button
                                    type="button"
                                    className="admBtn admBtnPrimary"
                                    disabled={pendingStatus !== undefined}
                                    onClick={() => {
                                      setTxPrefill({
                                        plateId: i.plate!.id,
                                        customerId: i.customerId!,
                                        salePrice: i.plate!.price,
                                        consultationId: i.id,
                                        label: `${i.name} (${i.phone}) — ${i.plate!.number}`,
                                      });
                                      activateTab('transactions');

                                    }}
                                  >
                                    Xác minh &amp; Giữ biển
                                  </button>
                                )
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {!consultations.length && <p className="emptyAdmin">Chưa có yêu cầu tư vấn.</p>}
              </div>
              <AdminPager label="Phân trang yêu cầu tư vấn" page={consultationPage} pages={consultationPages} busy={stockLoading} onPage={setConsultationPage} />
            </section>
          )}

          {tab === 'crm' && (
            <div style={{ display: 'grid', gap: '18px' }}>
              <div className="adminColumns">
                <section className="adminPanel">
                  <h2>Danh sách khách hàng ({customerTotal})</h2>
                  <label className="catalogSearch">
                    <span>Tìm khách hàng</span>
                    <input className="admInput" type="search" value={customerQuery} placeholder="Tên, điện thoại, email hoặc thẻ"
                      onChange={event => { setCustomerPage(1); setCustomerQuery(event.target.value); }} />
                  </label>
                  <div className="tableScroll">
                    <table>
                      <thead>
                        <tr>
                          <th>Họ tên</th>
                          <th>Số điện thoại</th>
                          <th>Email</th>
                          <th>Ghi chú</th>
                          <th>Thao tác</th>
                        </tr>
                      </thead>
                      <tbody>
                        {customers.map((c) => (
                          <tr key={c.id}>
                            <td><b>{c.name}</b>
                              {!!c.tags?.length && <div className="crmTags">{c.tags.map(tag => <span className="crmTag" key={tag.id}>{tag.tag}</span>)}</div>}
                            </td>
                            <td>{c.phone}</td>
                            <td>{c.email ?? '—'}</td>
                            <td>{c.notes ?? '—'}</td>
                            <td>
                              <button
                                type="button"
                                className="admBtn"
                                onClick={() => setSelectedCustomer(c)}
                                aria-label={`Xem ghi chú và thẻ của ${c.name}`}
                              >
                                Hồ sơ &amp; Thẻ
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {!customers.length && <p className="emptyAdmin">Chưa có hồ sơ khách hàng.</p>}
                  </div>
                  <AdminPager label="Phân trang khách hàng" page={customerPage} pages={customerPages} busy={customerLoading} onPage={setCustomerPage} />
                </section>
                {can('customers.manage') && <AdminFormDialog title="Thêm khách hàng" error={error} pending={busy} size="compact">
                  <form className="adminPanel plateForm" onSubmit={createCustomer}>
                    <h2>Thêm khách hàng</h2>
                    <label>Họ tên<input name="name" required minLength={2} /></label>
                    <label>Số điện thoại<input name="phone" required /></label>
                    <label>Email<input name="email" type="email" /></label>
                    <label>Ghi chú<textarea name="notes" rows={3} /></label>
                    <button className="admBtn admBtnPrimary" type="submit">Lưu khách hàng</button>
                  </form>
                </AdminFormDialog>}
              </div>
              {selectedCustomer && (
                <AdminCrmDetail
                  key={selectedCustomer.id}
                  customerId={selectedCustomer.id}
                  customerName={selectedCustomer.name}
                  tags={selectedCustomer.tags ?? []}
                  canManageTags={isSuperAdmin || permissions.includes('customers.manage')}
                  onTagsChange={update => {
                    const id = selectedCustomer.id;
                    setCustomers(items => items.map(item => item.id === id ? { ...item, tags: update(item.tags ?? []) } : item));
                    setSelectedCustomer(item => item?.id === id ? { ...item, tags: update(item.tags ?? []) } : item);
                  }}
                  api={api}
                  onToast={showToast}
                  onError={setError}
                />
              )}
            </div>
          )}

          {tab === 'transactions' && (
            <div className="adminColumns">
              <section className="adminPanel">
                <h2>Giao dịch, Đặt cọc &amp; Thanh toán</h2>
                <div className="tableScroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Mã GD / Biển</th>
                        <th>Khách hàng</th>
                        <th>Giá trị / Công nợ</th>
                        <th>Trạng thái</th>
                        <th>Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {transactions.map((t) => {
                        const canUpdateTransaction = isSuperAdmin || permissions.includes('transactions.update');
                        const canManagePayments = isSuperAdmin || permissions.includes('payments.manage');
                        const balanceDue = BigInt(t.salePrice) - BigInt(t.paidAmount);
                        const transactionClosed = ['COMPLETED', 'CANCELLED', 'REFUNDED'].includes(t.status);
                        const workflowStatus = t.status;
                        const inProgress = workflowStatus === 'IN_PROGRESS' || workflowStatus === 'COMPLETED';
                        const depositVerified = BigInt(t.depositAmount) > BigInt(0);
                        const fullyPaid = balanceDue <= BigInt(0);
                        const nextStatus = inProgress ? 'COMPLETED' : 'IN_PROGRESS';
                        const nextLabel = inProgress ? 'Đánh dấu hoàn thành' : 'Bắt đầu xử lý giao dịch';
                        const statusLabel = transactionClosed ? getTxStatusLabel(t.status)
                          : inProgress ? fullyPaid ? 'Chờ hoàn thành' : 'Chờ thu đủ'
                          : depositVerified ? 'Đã xác nhận cọc' : 'Đã giữ biển';
                        const steps = [
                          { label: 'Đã giữ biển', reached: true },
                          { label: 'Xác nhận cọc (nếu có)', reached: depositVerified },
                          { label: 'Xử lý giao dịch', reached: inProgress },
                          { label: 'Thu đủ', reached: fullyPaid },
                          { label: 'Hoàn thành', reached: workflowStatus === 'COMPLETED' },
                        ];
                        const receivingClosed = balanceDue <= BigInt(0) || transactionClosed;
                        const receiptReason = (balanceDue < BigInt(0)
                          ? `Đã thu vượt giá bán ${(-balanceDue).toLocaleString('vi-VN')} ₫, nên không thể thu thêm.`
                          : balanceDue === BigInt(0)
                            ? 'Giao dịch đã thu đủ giá bán. Số tiền còn phải thu là 0 ₫.'
                            : transactionClosed ? `Giao dịch đang ở trạng thái “${getTxStatusLabel(t.status)}” và không thể thu thêm.` : '');
                        const refundReason = Number(t.paidAmount) <= 0 ? 'Giao dịch chưa có khoản thu đã xác nhận để hoàn.' : '';
                        const pendingDeposit = t.deposits?.find(d => d.status === 'PENDING');
                        const pendingPayment = t.payments?.find(p => p.status === 'PENDING');
                        const pendingRefund = t.refunds?.find(r => r.status === 'PENDING');
                        const pendingReceipt = !receivingClosed && (pendingDeposit || pendingPayment);
                        const receiptEntries = [
                          ...(t.deposits ?? []).map(item => ({
                            ...item, kind: 'Cọc', action: !receivingClosed ? () => verifyDeposit(item.id) : undefined, actionLabel: 'Xác nhận cọc',
                          })),
                          ...(t.payments ?? []).map(item => ({
                            ...item, kind: 'Thanh toán', action: !receivingClosed ? () => verifyPayment(item.id) : undefined, actionLabel: 'Xác nhận thanh toán',
                          })),
                          ...(t.refunds ?? []).map(item => ({
                            ...item, kind: 'Hoàn tiền', action: () => processRefund(item.id), actionLabel: 'Duyệt hoàn',
                          })),
                        ];
                        const receiptHistory = receiptEntries.filter(item => item.status !== 'PENDING');
                        const canAdvance = !transactionClosed && canUpdateTransaction && (!inProgress || fullyPaid);
                        const advance = () => openAction({
                            title: nextLabel,
                            description: `Giao dịch ${t.reference} · Biển ${t.plate.number}.`,
                            label: 'Xác nhận',
                            submit: () => updateTxStatus(t.id, nextStatus),
                          });
                        const primaryAction = canManagePayments && pendingReceipt
                          ? { label: pendingDeposit ? 'Xác nhận cọc' : 'Xác nhận thanh toán', amount: pendingReceipt.amount, run: () => pendingDeposit ? verifyDeposit(pendingDeposit.id) : verifyPayment(pendingReceipt.id) }
                          : canAdvance ? { label: nextLabel, run: advance }
                          : canManagePayments && pendingRefund ? { label: 'Duyệt hoàn tiền', amount: pendingRefund.amount, run: () => processRefund(pendingRefund.id) }
                              : canManagePayments && !receiptReason ? { label: 'Thanh toán', run: () => recordPayment(t) }
                          : undefined;
                        function explainRestriction(title: string, reason: string) {
                          openAction({ title, description: `Giao dịch ${t.reference}. ${reason}`, label: 'Đóng' });
                        }
                        return (
                          <tr key={t.id} className="adminTxRow">
                            <td>
                              <b>{t.reference}</b>
                              <small>{t.plate.number}</small>
                            </td>
                            <td>
                              <b>{t.customer.name}</b>
                              <small>{t.customer.phone}</small>
                            </td>
                            <td>
                              <b>{Number(t.salePrice).toLocaleString('vi-VN')} ₫</b>
                              <small>Đã thu: {Number(t.paidAmount).toLocaleString('vi-VN')} ₫</small>
                              {!transactionClosed && balanceDue > BigInt(0) && <small>Còn phải thu: {balanceDue.toLocaleString('vi-VN')} ₫</small>}
                              {balanceDue < BigInt(0) && <small>Thu vượt: {(-balanceDue).toLocaleString('vi-VN')} ₫</small>}
                            </td>
                            <td>
                              <div className="adminTxStatus">
                                <b className="adminTxBadge" data-closed={transactionClosed}>{statusLabel}</b>
                                {t.status !== 'REFUNDED' && t.status !== 'CANCELLED' && <details className="adminTxDetails">
                                  <summary>Xem tiến độ</summary>
                                  <ol className="adminTxSteps" aria-label={`Tiến độ giao dịch ${t.reference}`}>
                                  {steps.map(step => (
                                    <li key={step.label}>
                                      {step.label} <span>· {step.reached ? 'Đã đạt' : 'Chưa đạt'}</span>
                                    </li>
                                  ))}
                                  </ol>
                                </details>}
                                {t.status === 'CANCELLED' && t.histories?.[0]?.note && <small>Lý do hủy: {t.histories[0].note}</small>}
                              </div>
                            </td>
                            <td>
                              {t.status === 'CANCELLED' ? (
                                canUpdateTransaction && (
                                  <button type="button" className="admBtn admBtnPrimary" onClick={() => restoreTransaction(t)}>Hoàn tác hủy</button>
                                )
                              ) : (
                              <div className="adminTxStatus">
                              {primaryAction && (
                                <>
                                  {primaryAction.amount && <small>Chờ xác nhận: {BigInt(primaryAction.amount).toLocaleString('vi-VN')} ₫</small>}
                                  <button type="button" className="admBtn admBtnPrimary" onClick={() => void primaryAction.run()}>{primaryAction.label}</button>
                                </>
                              )}
                              <div className="adminTxActions">
                                {canAdvance && primaryAction?.run !== advance && (
                                  <button type="button" className="admBtn" onClick={advance}>{nextLabel}</button>
                                )}
                                {canManagePayments && <button type="button" className="admBtn" onClick={() => receiptReason ? explainRestriction('Không thể ghi nhận đặt cọc', receiptReason) : recordDeposit(t)}>
                                  Đặt cọc
                                </button>}
                                 {canManagePayments && primaryAction?.label !== 'Thanh toán' && (
                                   <button type="button" className="admBtn" onClick={() => receiptReason ? explainRestriction('Không thể ghi nhận thanh toán', receiptReason) : recordPayment(t)}>
                                     Thanh toán
                                   </button>
                                 )}
                                {!transactionClosed && canUpdateTransaction && (
                                  <button type="button" className="admBtn" onClick={() => cancelTransaction(t)}>Hủy giao dịch</button>
                                )}
                                {canManagePayments && <button type="button" className="admBtn" onClick={() => refundReason ? explainRestriction('Không thể yêu cầu hoàn tiền', refundReason) : requestRefund(t)}>
                                  Hoàn tiền
                                </button>}
                              </div>
                               {receiptEntries.filter(item => item.status === 'PENDING').map(({ id, kind, amount, status, action, actionLabel }) => (
                                 <div key={`${kind}-${id}`} className="admDepositItem">
                                   <span>{kind} {BigInt(amount).toLocaleString('vi-VN')} ₫ ({getPaymentStatusLabel(status)})</span>
                                   {canManagePayments && action && (
                                     <button type="button" className="admBtn" onClick={() => void action()}>{actionLabel}</button>
                                   )}
                                 </div>
                               ))}
                               {receiptHistory.length > 0 && (
                                 <details className="adminTxDetails">
                                   <summary>Xem lịch sử khoản thu</summary>
                                   {receiptHistory.map(({ id, kind, amount, status }) => (
                                     <div key={`${kind}-${id}`} className="admDepositItem">
                                       {kind} {BigInt(amount).toLocaleString('vi-VN')} ₫ ({getPaymentStatusLabel(status)})
                                     </div>
                                   ))}
                                 </details>
                               )}
                              </div>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  {!transactions.length && <p className="emptyAdmin">Chưa có giao dịch nào.</p>}
                </div>
              </section>
              {can('transactions.create') && can('customers.read') && can('plates.read') && <AdminFormDialog title="Tạo giao dịch" id="transaction-editor" onOpen={() => setTxPrefill(null)} onClose={() => setTxPrefill(null)} error={error} pending={busy}>
                <form id="newTxForm" key={txPrefill?.consultationId ?? 'new-tx'} className="adminPanel plateForm" onSubmit={createTransaction}>
                  <div className="panelHeading">
                    <div>
                      <h2>Tạo giao dịch mới</h2>
                      {txPrefill && <small>Từ yêu cầu: {txPrefill.label}</small>}
                    </div>
                    {txPrefill && (
                      <button type="button" className="admBtn" onClick={() => setTxPrefill(null)}>
                        Bỏ chọn
                      </button>
                    )}
                  </div>
                  <input type="hidden" name="consultationId" value={txPrefill?.consultationId ?? ''} />
                  <label>
                    Biển số khả dụng
                    <select name="plateId" required defaultValue={txPrefill?.plateId ?? ''}>
                      <option value="">-- Chọn biển số --</option>
                      {txPrefill && !transactionPlates.some((p) => p.id === txPrefill.plateId) && (
                        <option value={txPrefill.plateId}>{txPrefill.label}</option>
                      )}
                      {transactionPlates
                        .filter((p) => p.status === 'AVAILABLE')
                        .map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.number} ({Number(p.price).toLocaleString('vi-VN')} ₫)
                          </option>
                        ))}
                    </select>
                  </label>
                  <label>
                    Khách hàng
                    <select name="customerId" required defaultValue={txPrefill?.customerId ?? ''}>
                      <option value="">-- Chọn khách hàng --</option>
                      {txPrefill && !transactionCustomers.some((c) => c.id === txPrefill.customerId) && (
                        <option value={txPrefill.customerId}>{txPrefill.label}</option>
                      )}
                      {transactionCustomers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} - {c.phone}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>Giá giao dịch (VNĐ)<input name="salePrice" type="number" required defaultValue={txPrefill?.salePrice ?? ''} /></label>
                  <label>
                    Ghi chú xác minh hồ sơ *
                    <textarea name="verificationNote" required minLength={10} placeholder="Đã kiểm tra giấy tờ nguồn gốc hợp lệ..." />
                  </label>
                  <label className="checkLabel">
                    <input type="checkbox" name="legalVerified" required />
                    <span>Xác nhận đủ điều kiện pháp lý</span>
                  </label>
                  <button className="admBtn admBtnPrimary" type="submit">Tạo giao dịch</button>
                </form>
              </AdminFormDialog>}
            </div>
          )}

          {tab === 'news' && (isSuperAdmin || permissions.includes('posts.read')) && (
            <NewsManager
              api={api}
              onToast={showToast}
              onError={setError}
              permissions={permissions}
              isSuperAdmin={isSuperAdmin}
              onOpenHomeShelves={can('settings.manage') ? () => activateTab('home-shelves') : undefined}
            />
          )}

          {tab === 'sold-plates' && (
            <SoldPlatesManager api={api} onToast={showToast} canManage={can('sold-plates.manage')} canPublish={can('sold-plates.publish')} />
          )}

          {tab === 'banners' && (
            <BannerManager
              api={api}
              onToast={showToast}
              onError={setError}
              permissions={permissions}
              isSuperAdmin={isSuperAdmin}
              initialShelfId={bannerShelfContext}
              onConsumeInitialShelf={() => setBannerShelfContext(null)}
              onOpenHomeShelves={can('settings.manage') ? () => activateTab('home-shelves') : undefined}
            />
          )}

          {tab === 'home-shelves' && (
            homePlateShelves ? (
              <HomeShelfEditor
                value={homePlateShelves.value}
                linkedBanners={homeShelfBanners}
                onManageBanners={can('banners.read') ? (shelfId) => {
                  setBannerShelfContext(shelfId);
                  activateTab('banners');
                } : undefined}
                save={async rows => {
                  await api('/admin/settings', { method: 'PUT', body: JSON.stringify({ entries: { homePlateShelves: rows } }) });
                  setHomePlateShelves((prev) => (prev ? { ...prev, value: rows } : prev));
                }}
                newsConfigValue={homePlateShelves.newsValue}
                postCategories={homePostCategories}
                onManageNews={can('posts.read') ? () => activateTab('news') : undefined}
                saveNewsConfig={async (cfg) => {
                  await api('/admin/settings', { method: 'PUT', body: JSON.stringify({ entries: { homeNewsConfig: cfg } }) });
                  setHomePlateShelves((prev) => (prev ? { ...prev, newsValue: cfg } : prev));
                }}
              />
            ) : (
              <section className="adminPanel">
                {error ? (
                  <button className="admBtn" type="button" onClick={() => { setError(''); void loadSecondary('home-shelves'); }}>
                    Tải lại cấu hình
                  </button>
                ) : <p role="status">Đang tải cấu hình khối biển số…</p>}
              </section>
            )
          )}

          {tab === 'cms' && (
            <div className="adminCatalog">
              {cmsPanel && <AdminWorkspaceNav label="Nội dung website" active={cmsPanel} onChange={setCmsPanel}
                items={cmsItems.map(([key, label]) => [key, label])} />}
              <section className="adminPanel" hidden={cmsPanel !== 'branches'}>
                <div className="panelHeading"><h2>Chi nhánh ({branches.length})</h2>
                  <AdminFormDialog title="Thêm chi nhánh" error={error} pending={busy} size="compact">
                    <form className="adminPanel plateForm" onSubmit={createBranch}>
                      <label>Tên chi nhánh<input name="name" required /></label>
                      <label>Địa chỉ<input name="address" required /></label>
                      <label>Hotline<input name="hotline" required /></label>
                      <button className="admBtn admBtnPrimary" type="submit">Thêm chi nhánh</button>
                    </form>
                  </AdminFormDialog>
</div>
                  <ul className="admList">
                    {!branches.length && <li>Chưa có chi nhánh.</li>}
                    {branches.map((b) => (
                      <li key={b.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                        <span><b>{b.name}</b> — {b.address} ({b.hotline})</span>
                        <button type="button" className="admBtn" onClick={() => void removeBranch(b.id)} aria-label={`Xóa chi nhánh ${b.name}`}>
                          <Trash2 size={14} aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
              </section>
              <section className="adminPanel" hidden={cmsPanel !== 'menus'}>
                <div className="panelHeading"><h2>Menu điều hướng ({menus.length})</h2>
                  <AdminFormDialog title="Thêm menu" error={error} pending={busy} size="compact">
                    <form className="adminPanel plateForm" onSubmit={createMenu}>
                      <label>Nhãn hiển thị<input name="label" required /></label>
                      <label>Đường dẫn<input name="href" required placeholder="/plates?category=ngu-quy" /></label>
                      <div className="formPair">
                        <label>Vị trí<select name="location" defaultValue="header"><option value="header">Đầu trang</option><option value="footer">Chân trang</option></select></label>
                        <label>Thứ tự<input name="sortOrder" type="number" min="0" defaultValue="0" /></label>
                      </div>
                      <button className="admBtn admBtnPrimary" type="submit">Thêm menu</button>
                    </form>
                  </AdminFormDialog>
</div>
                  <ul className="admList">
                    {!menus.length && <li>Chưa có mục menu.</li>}
                    {menus.map((m) => (
                      <li key={m.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                        <span><b>{m.label}</b> ({m.location === 'header' ? 'Đầu trang' : m.location === 'footer' ? 'Chân trang' : m.location}) → {m.href}</span>
                        <span style={{ display: 'inline-flex', gap: '6px' }}>
                          <button type="button" className="admBtn" onClick={() => void toggleMenuVisible(m)}>
                            {m.visible ? 'Ẩn' : 'Hiện'}
                          </button>
                          <button type="button" className="admBtn" onClick={() => void removeMenu(m.id)} aria-label={`Xóa menu ${m.label}`}>
                            <Trash2 size={14} aria-hidden="true" />
                          </button>
                        </span>
                      </li>
                    ))}
                  </ul>
              </section>
              <section className="adminPanel" hidden={cmsPanel !== 'sections'}>
                <div className="panelHeading"><h2>Hiển thị khối trang chủ ({sections.length})</h2>
<button type="button" className="admBtn" onClick={() => activateTab('home-shelves')}>Cấu hình nội dung khối <ArrowRight size={14} aria-hidden="true" /></button>
</div>
                  <ul className="admList">
                    {!sections.length && <li>Chưa có khối trang chủ.</li>}
                    {sections.map((s) => (
                      <li key={s.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                        <span><b>{s.title}</b> (<code>{s.key}</code>)</span>
                        <button type="button" className="admBtn" onClick={() => void toggleSectionVisible(s)}>
                          {s.visible ? 'Đang hiển thị' : 'Đang ẩn'}
                        </button>
                      </li>
                    ))}
                  </ul>
              </section>
              <div className="catalogActions" aria-label="Quản lý nội dung liên quan">
                {can('posts.read') && <button type="button" className="admBtn" onClick={() => activateTab('news')}>Quản lý tin tức <ArrowRight size={14} aria-hidden="true" /></button>}
                {can('banners.read') && <button type="button" className="admBtn" onClick={() => activateTab('banners')}>Quản lý banner <ArrowRight size={14} aria-hidden="true" /></button>}
              </div>
            </div>
          )}

          {tab === 'rbac' && <AdminRbacPanel api={api} onToast={showToast} onError={setError} canCreateStaff={isSuperAdmin} />}

          {tab === 'system' && (
            <div className="adminCatalog">
              {systemPanel && <AdminWorkspaceNav label="Cấu hình và nhật ký" active={systemPanel} onChange={setSystemPanel}
                items={systemItems.map(([key, label]) => [key, key === 'notifications' && unreadNotifs ? `${label} (${unreadNotifs})` : label])} />}
              <section className="adminPanel" hidden={systemPanel !== 'notifications'}>
                <div className="panelHeading">
                  <h2>Thông báo ({unreadNotifs} chưa đọc)</h2>
                  {unreadNotifs > 0 && (
                    <button type="button" className="admBtn" onClick={() => void markAllNotifsRead()}>
                      <Check size={15} aria-hidden="true" />
                      <span>Đánh dấu đã đọc</span>
                    </button>
                  )}
                </div>
                <div style={{ display: 'grid', gap: '8px', marginBottom: '22px' }}>
                  {notifications.map((n) => (
                    <div key={n.id} className={n.read ? 'admNotifCard' : 'admNotifCard admNotifUnread'}>
                      <b>{n.title}</b>
                      <p style={{ margin: '4px 0 0', fontSize: '13.5px' }}>{n.message}</p>
                    </div>
                  ))}
                  {!notifications.length && <p className="emptyAdmin">Không có thông báo mới.</p>}
                </div>
              </section>
              <section className="adminPanel" hidden={systemPanel !== 'logs'}>
                <div className="panelHeading"><h2>Nhật ký hoạt động gần đây</h2></div>
                <div className="tableScroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Thời gian</th>
                        <th>Người thực hiện</th>
                        <th>Hành động</th>
                        <th>Đối tượng</th>
                      </tr>
                    </thead>
                    <tbody>
                      {!logs.length && <tr><td colSpan={4}>Chưa có nhật ký hoạt động.</td></tr>}
                      {logs.map((l) => (
                        <tr key={l.id}>
                          <td>{new Date(l.createdAt).toLocaleString('vi-VN')}</td>
                          <td>{l.user?.email ?? 'Hệ thống'}</td>
                          <td>{l.action}</td>
                          <td>{l.entity}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
              <section className="adminPanel" hidden={systemPanel !== 'website'}>
                <div className="panelHeading"><h2>Thông tin liên hệ</h2>
                <AdminFormDialog title="Sửa cấu hình website" error={error} pending={busy}>
                  <form className="adminPanel plateForm" onSubmit={saveSettings}>
                    <label>Tên website<input name="siteName" defaultValue={settings.siteName ?? 'Kho Biển Số Đẹp'} /></label>
                    <label>Hotline<input name="hotline" defaultValue={settings.hotline ?? '0901 888 686'} /></label>
                    <label>Email liên hệ<input name="email" defaultValue={settings.email ?? 'lienhe@khobiensodep.local'} /></label>
                    <label>Zalo<input name="zalo" defaultValue={settings.zalo ?? '0901888686'} /></label>
                    <label>Link Facebook hoặc Messenger<input type="url" name="facebook" defaultValue={settings.facebook ?? ''} placeholder="https://m.me/tenpage" /></label>
                    <label>Cụm liên hệ nổi
                      <select name="floatingContactEnabled" defaultValue={settings.floatingContactEnabled ?? 'true'}>
                        <option value="true">Bật</option>
                        <option value="false">Tắt</option>
                      </select>
                    </label>
                    <label>Link TikTok trong menu liên hệ<input type="url" name="tiktok" defaultValue={settings.tiktok ?? ''} placeholder="https://www.tiktok.com/@tenkenh" /></label>
                    <button className="admBtn admBtnPrimary" type="submit">Lưu cấu hình</button>
                  </form>
                </AdminFormDialog>
</div>
                <dl className="adminSettingsSummary">
                  {([['Tên website', 'siteName'], ['Hotline', 'hotline'], ['Email', 'email'], ['Zalo', 'zalo'], ['Facebook', 'facebook'], ['TikTok', 'tiktok']] as const).map(([label, key]) => (
                    <div key={key}><dt>{label}</dt><dd>{settings[key] || 'Chưa cấu hình'}</dd></div>
                  ))}
                  <div><dt>Cụm liên hệ nổi</dt><dd>{settings.floatingContactEnabled === 'false' ? 'Đang tắt' : 'Đang bật'}</dd></div>
                </dl>
              </section>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
