'use client';
import { useAdminAction } from './AdminActionDialog';
import { AdminFormDialog, openAdminForm } from './AdminFormDialog';
import { ChangeEvent, FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  EyeOff,
  GripVertical,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  Monitor,
  PanelBottom,
  PanelLeft,
  PanelRight,
  PanelTop,
  Pencil,
  Smartphone,
  Tablet,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiFetch } from '../../_lib/apiFetch';
import {
  BANNER_SIZE_PRESET_META,
  type BannerPositionKey,
  type BannerSizePreset,
  resolveShelfBannerDimensions,
  SHELF_PLACEMENT_META,
  type ShelfPlacement,
} from '../../_lib/bannerConfig';
import { type NormalizedHomeShelf, readHomeShelves, shelfFilters } from '../../_lib/homeShelves';
import { BannerSlider, PublicBanner } from '../../_components/BannerSlider';
import { resolveBannerImageSrc } from '../../_lib/bannerImage';
import { ShelfBannerSlots } from '../../_components/HomePlateShelves';

export type AdminBannerRow = {
  id: string;
  title: string;
  subtitle?: string | null;
  ctaLabel?: string | null;
  position: BannerPositionKey;
  homeShelfId?: string | null;
  shelfPlacement?: ShelfPlacement | null;
  sizePreset?: BannerSizePreset | null;
  width?: number | null;
  height?: number | null;
  imageUrl: string;
  mobileImageUrl?: string | null;
  linkUrl?: string | null;
  active: boolean;
  sortOrder: number;
  startsAt?: string | null;
  endsAt?: string | null;
  updatedAt?: string;
};

type MediaRow = {
  id: string;
  fileName: string;
  size: number;
  url: string;
  createdAt: string;
};

type ApiFn = (path: string, init?: RequestInit) => Promise<unknown>;

const POSITION_META: Record<
  BannerPositionKey,
  { label: string; desktopHint: string; mobileHint: string }
> = {
  HOME_TOP: {
    label: 'Đầu trang chủ (Slider chính)',
    desktopHint: '1220 × 170 px (banner đơn) hoặc 600 × 176 px (đôi)',
    mobileHint: '750 × 230 px (hiển thị gọn ~96–118 px)',
  },
  HOME_BACKGROUND: {
    label: 'Đầu trang chủ (Banner nền tĩnh)',
    desktopHint: '1920 × 480 px (4:1 toàn chiều rộng)',
    mobileHint: '750 × 420 px (16:9)',
  },
  HOME_MIDDLE: {
    label: 'Giữa trang chủ (Dưới quy trình)',
    desktopHint: '1220 × 260 px (tỷ lệ ~4.7:1)',
    mobileHint: '750 × 360 px (tỷ lệ ~2:1)',
  },
  HOME_SHELF: {
    label: 'Liên kết Khối trang chủ',
    desktopHint: 'Trên/Dưới: 1168 × 100 px · Trái/Phải: 140 × 360 px',
    mobileHint: '750 × 150 px (gọn ~75–118 px theo chiều rộng di động)',
  },
  INVENTORY_TOP: {
    label: 'Đầu trang Kho biển số (/plates)',
    desktopHint: '1220 × 220 px (ngang gọn)',
    mobileHint: '750 × 300 px',
  },
  SIDEBAR_PROMO: {
    label: 'Khối quảng bá (Tin tức / Phong thủy)',
    desktopHint: '600 × 360 px (tỷ lệ 5:3)',
    mobileHint: '600 × 360 px',
  },
};

const PLACEMENT_ICONS: Record<ShelfPlacement, React.ReactNode> = {
  ABOVE: <PanelTop size={16} aria-hidden="true" />,
  BELOW: <PanelBottom size={16} aria-hidden="true" />,
  LEFT: <PanelLeft size={16} aria-hidden="true" />,
  RIGHT: <PanelRight size={16} aria-hidden="true" />,
  INSIDE: <LayoutGrid size={16} aria-hidden="true" />,
};

const PREVIEW_SAMPLE_PLATES = [
  { number: '51K-888.88', price: '420.000.000 ₫', type: 'Ô tô' },
  { number: '30H-686.86', price: '195.000.000 ₫', type: 'Ô tô' },
  { number: '51L-999.99', price: '510.000.000 ₫', type: 'Ô tô' },
  { number: '29A-567.89', price: '138.000.000 ₫', type: 'Ô tô' },
  { number: '51K-668.86', price: '220.000.000 ₫', type: 'Ô tô' },
  { number: '30K-688.88', price: '285.000.000 ₫', type: 'Ô tô' },
];

function isSameBannerSlot(a: Pick<AdminBannerRow, 'position' | 'homeShelfId' | 'shelfPlacement'>, b: Pick<AdminBannerRow, 'position' | 'homeShelfId' | 'shelfPlacement'>) {
  if (a.position !== b.position) return false;
  if (a.position === 'HOME_SHELF') {
    return (a.homeShelfId ?? '') === (b.homeShelfId ?? '') && (a.shelfPlacement ?? 'ABOVE') === (b.shelfPlacement ?? 'ABOVE');
  }
  return true;
}

function toDateTimeLocal(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function getScheduleBadge(b: AdminBannerRow): {
  label: string;
  tone: 'live' | 'scheduled' | 'expired' | 'off';
} {
  if (!b.active) return { label: 'Đang tắt', tone: 'off' };
  const now = Date.now();
  if (b.startsAt && new Date(b.startsAt).getTime() > now) return { label: 'Chờ tới lịch', tone: 'scheduled' };
  if (b.endsAt && new Date(b.endsAt).getTime() < now) return { label: 'Hết hạn lịch', tone: 'expired' };
  return { label: 'Đang hiển thị', tone: 'live' };
}

function isSafeLink(url: string) {
  return !url || /^(\/|https:\/\/)/.test(url);
}

export function BannerManager({
  api,
  onToast,
  onError,
  permissions,
  isSuperAdmin,
  initialShelfId,
  onConsumeInitialShelf,
  onOpenHomeShelves,
}: {
  api: ApiFn;
  onToast: (m: string) => void;
  onError: (m: string) => void;
  permissions: string[];
  isSuperAdmin: boolean;
  initialShelfId?: string | null;
  onConsumeInitialShelf?: () => void;
  onOpenHomeShelves?: () => void;
}) {
  const openAction = useAdminAction();
  const canCreate = isSuperAdmin || permissions.includes('banners.create');
  const canUpdate = isSuperAdmin || permissions.includes('banners.update');
  const canDelete = isSuperAdmin || permissions.includes('banners.delete');
  const canManageSettings = isSuperAdmin || permissions.includes('settings.manage');

  const [banners, setBanners] = useState<AdminBannerRow[]>([]);
  const [shelves, setShelves] = useState<NormalizedHomeShelf[]>([]);
  const [media, setMedia] = useState<MediaRow[]>([]);
  const [filterPos, setFilterPos] = useState<string>('ALL');
  const [bannerSearch, setBannerSearch] = useState('');
  const [filterShelfId, setFilterShelfId] = useState<string>('ALL');
  const [sliderAutoPlay, setSliderAutoPlay] = useState(true);
  const [sliderSecondsText, setSliderSecondsText] = useState('5');
  const [savingSettings, setSavingSettings] = useState(false);
  const [sliderError, setSliderError] = useState('');
  const sliderSaving = useRef(false);
  const savedSlider = useRef({ autoPlay: true, seconds: '5' });

  // Editor state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [ctaLabel, setCtaLabel] = useState('Khám phá ngay');
  const [position, setPosition] = useState<BannerPositionKey>('HOME_TOP');
  const [homeShelfId, setHomeShelfId] = useState('');
  const [shelfPlacement, setShelfPlacement] = useState<ShelfPlacement>('ABOVE');
  const [sizePreset, setSizePreset] = useState<BannerSizePreset>('AUTO');
  const [widthText, setWidthText] = useState('');
  const [heightText, setHeightText] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [mobileImageUrl, setMobileImageUrl] = useState('');
  const [linkUrl, setLinkUrl] = useState('/plates');
  const [active, setActive] = useState(true);
  const [sortOrderText, setSortOrderText] = useState('0');
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [savingBanner, setSavingBanner] = useState(false);
  const [formError, setFormError] = useState('');

  // Upload & preview state
  const [uploadingDesktop, setUploadingDesktop] = useState(false);
  const [uploadingMobile, setUploadingMobile] = useState(false);
  const [uploadStats, setUploadStats] = useState('');
  const [showMediaPicker, setShowMediaPicker] = useState<'desktop' | 'mobile' | null>(null);
  const [editorPreviewOpen, setEditorPreviewOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewMode, setPreviewMode] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');
  const [previewScope, setPreviewScope] = useState<'draft' | 'slider' | 'shelf'>('draft');
  const [dragId, setDragId] = useState<string | null>(null);
  const [liveMoveMsg, setLiveMoveMsg] = useState('');
  const [brokenThumbs, setBrokenThumbs] = useState<Record<string, boolean>>({});

  const formRef = useRef<HTMLFormElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const desktopFileRef = useRef<HTMLInputElement>(null);
  const mobileFileRef = useRef<HTMLInputElement>(null);
  const desktopPickerBtnRef = useRef<HTMLButtonElement>(null);
  const mobilePickerBtnRef = useRef<HTMLButtonElement>(null);

  const loadAll = useCallback(async () => {
    try {
      const [bnRes, medRes, setRes] = await Promise.all([
        api('/admin/banners'),
        api('/admin/banners/media').catch(() => []),
        api('/admin/settings').catch(() => ({})),
      ]);
      setBanners(Array.isArray(bnRes) ? (bnRes as AdminBannerRow[]) : []);
      setMedia(Array.isArray(medRes) ? (medRes as MediaRow[]) : []);
      const st = (setRes as Record<string, unknown>) ?? {};
      const loadedShelves = readHomeShelves(st.homePlateShelves);
      setShelves(loadedShelves);
      setHomeShelfId((cur) => cur || loadedShelves[0]?.id || '');
      const ms = Number(st.bannerSliderIntervalMs ?? 5000);
      savedSlider.current = {
        autoPlay: String(st.bannerSliderAutoPlay ?? 'true') !== 'false',
        seconds: String(Number.isFinite(ms) && ms >= 2000 ? Math.round(ms / 1000) : 5),
      };
      setSliderAutoPlay(savedSlider.current.autoPlay);
      setSliderSecondsText(savedSlider.current.seconds);
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Không tải được dữ liệu banner.');
    }
  }, [api, onError]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!initialShelfId) return;
    setFilterPos('HOME_SHELF');
    setFilterShelfId(initialShelfId);
    setPosition('HOME_SHELF');
    setHomeShelfId(initialShelfId);
    onConsumeInitialShelf?.();
  }, [initialShelfId, onConsumeInitialShelf]);

  useEffect(() => {
    if (!showMediaPicker) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        const prev = showMediaPicker;
        setShowMediaPicker(null);
        setTimeout(() => {
          if (prev === 'desktop') desktopPickerBtnRef.current?.focus();
          else mobilePickerBtnRef.current?.focus();
        }, 0);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showMediaPicker]);

  function resetEditorFields(preferContext = false) {
    setEditingId(null);
    setTitle('');
    setSubtitle('');
    setCtaLabel('Khám phá ngay');
    const useShelfCtx = preferContext && filterPos === 'HOME_SHELF';
    setPosition(useShelfCtx ? 'HOME_SHELF' : 'HOME_TOP');
    setHomeShelfId(
      useShelfCtx && filterShelfId !== 'ALL' ? filterShelfId : (shelves[0]?.id ?? ''),
    );
    setShelfPlacement('ABOVE');
    setSizePreset('AUTO');
    setWidthText('');
    setHeightText('');
    setImageUrl('');
    setMobileImageUrl('');
    setLinkUrl('/plates');
    setActive(true);
    setSortOrderText(String(banners.length));
    setStartsAt('');
    setEndsAt('');
    setUploadStats('');
    setFormError('');
    setEditorPreviewOpen(false);
  }

  function resetEditor() {
    formRef.current?.closest('dialog')?.close();
    resetEditorFields(false);
  }

  function startEdit(bn: AdminBannerRow) {
    setEditingId(bn.id);
    setTitle(bn.title);
    setSubtitle(bn.subtitle ?? '');
    setCtaLabel(bn.ctaLabel ?? '');
    setPosition(bn.position ?? 'HOME_TOP');
    setHomeShelfId(bn.homeShelfId ?? shelves[0]?.id ?? '');
    setShelfPlacement(bn.shelfPlacement ?? 'ABOVE');
    setSizePreset(bn.sizePreset ?? 'AUTO');
    setWidthText(bn.width != null ? String(bn.width) : '');
    setHeightText(bn.height != null ? String(bn.height) : '');
    setImageUrl(bn.imageUrl);
    setMobileImageUrl(bn.mobileImageUrl ?? '');
    setLinkUrl(bn.linkUrl ?? '');
    setActive(bn.active);
    setSortOrderText(String(bn.sortOrder));
    setStartsAt(toDateTimeLocal(bn.startsAt));
    setEndsAt(toDateTimeLocal(bn.endsAt));
    setUploadStats('');
    setFormError('');
    setEditorPreviewOpen(bn.position === 'HOME_SHELF');
    openAdminForm('banner-editor');
    setTimeout(() => titleInputRef.current?.focus({ preventScroll: true }), 120);
  }

  async function saveSliderSettings(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!canManageSettings || sliderSaving.current) return;
    const seconds = Number(sliderSecondsText);
    if (!Number.isInteger(seconds) || seconds < 2 || seconds > 15) {
      setSliderError('Thời gian chuyển phải là số nguyên từ 2 đến 15 giây.');
      return;
    }
    const dialog = e.currentTarget.closest('dialog');
    sliderSaving.current = true;
    setSavingSettings(true);
    setSliderError('');
    try {
      await api('/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({
          entries: {
            bannerSliderAutoPlay: sliderAutoPlay ? 'true' : 'false',
            bannerSliderIntervalMs: String(seconds * 1000),
          },
        }),
      });
      savedSlider.current = { autoPlay: sliderAutoPlay, seconds: String(seconds) };
      onToast('Đã lưu cấu hình chuyển ảnh Slider.');
      dialog?.close();
    } catch (err) {
      setSliderError(err instanceof Error ? err.message : 'Không lưu được cấu hình Slider.');
    } finally {
      sliderSaving.current = false;
      setSavingSettings(false);
    }
  }

  async function handleUpload(e: ChangeEvent<HTMLInputElement>, variant: 'desktop' | 'mobile') {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (variant === 'desktop') setUploadingDesktop(true);
    else setUploadingMobile(true);
    onError('');
    setFormError('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      const r = await apiFetch(
        `/admin/banners/upload?variant=${variant}&position=${encodeURIComponent(position)}`,
        { method: 'POST', body: fd },
        '/admin/login',
      );
      const data = (await r.json()) as {
        url?: string;
        width?: number;
        height?: number;
        originalSize?: number;
        optimizedSize?: number;
        message?: string | string[];
      };
      if (!r.ok || !data.url) {
        throw new Error(Array.isArray(data.message) ? data.message.join(', ') : data.message ?? 'Tải ảnh thất bại.');
      }
      if (variant === 'desktop') setImageUrl(data.url);
      else setMobileImageUrl(data.url);

      const origKb = Math.max(1, Math.round((data.originalSize ?? 0) / 1024));
      const optKb = Math.max(1, Math.round((data.optimizedSize ?? 0) / 1024));
      const ratio = origKb > 0 ? Math.max(0, Math.round((1 - optKb / origKb) * 100)) : 0;
      setUploadStats(
        `Đã tối ưu ảnh ${variant === 'desktop' ? 'Desktop' : 'Mobile'}: ${data.width}×${data.height} px · ${optKb} KB WebP (giảm ${ratio}% từ ${origKb} KB)`,
      );
      onToast('Đã tải lên và tối ưu hình ảnh Banner.');
      await loadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Lỗi tải ảnh Banner.';
      setFormError(msg);
      onError(msg);
    } finally {
      setUploadingDesktop(false);
      setUploadingMobile(false);
    }
  }

  async function submitBanner(e: FormEvent) {
    e.preventDefault();
    if (editingId && !canUpdate) return;
    if (!editingId && !canCreate) return;
    setFormError('');
    onError('');

    const cleanImg = imageUrl.trim();
    const cleanMobileImg = mobileImageUrl.trim();
    const cleanLink = linkUrl.trim();
    if (!isSafeLink(cleanImg) || !isSafeLink(cleanMobileImg) || !isSafeLink(cleanLink)) {
      setFormError('Các đường dẫn ảnh và liên kết phải bắt đầu bằng "/" (nội bộ) hoặc "https://".');
      return;
    }
    if (startsAt && endsAt && new Date(startsAt) >= new Date(endsAt)) {
      setFormError('Thời gian kết thúc hiển thị phải sau thời gian bắt đầu.');
      return;
    }

    const isShelf = position === 'HOME_SHELF';
    if (isShelf && !homeShelfId.trim()) {
      setFormError('Vui lòng chọn khối trang chủ để hiển thị Banner.');
      return;
    }
    const parsedWidth = widthText.trim() ? Number.parseInt(widthText.trim(), 10) : undefined;
    const parsedHeight = heightText.trim() ? Number.parseInt(heightText.trim(), 10) : undefined;
    if (parsedWidth !== undefined && (Number.isNaN(parsedWidth) || parsedWidth < 120 || parsedWidth > 1920)) {
      setFormError('Chiều rộng phải nằm trong khoảng 120 – 1920 px.');
      return;
    }
    if (parsedHeight !== undefined && (Number.isNaN(parsedHeight) || parsedHeight < 60 || parsedHeight > 1200)) {
      setFormError('Chiều cao phải nằm trong khoảng 60 – 1200 px.');
      return;
    }
    if (isShelf && sizePreset === 'CUSTOM' && parsedWidth === undefined && parsedHeight === undefined) {
      setFormError('Vui lòng nhập ít nhất chiều rộng hoặc chiều cao cho kích thước tùy chỉnh.');
      return;
    }

    setSavingBanner(true);
    try {
      const parsedOrder = Math.max(0, Number.parseInt(sortOrderText || '0', 10) || 0);
      const payload = {
        title: title.trim(),
        subtitle: subtitle.trim(),
        ctaLabel: ctaLabel.trim(),
        position,
        homeShelfId: isShelf ? homeShelfId.trim() : undefined,
        shelfPlacement: isShelf ? shelfPlacement : undefined,
        sizePreset: isShelf ? sizePreset : undefined,
        width: isShelf ? parsedWidth : undefined,
        height: isShelf ? parsedHeight : undefined,
        imageUrl: cleanImg,
        mobileImageUrl: cleanMobileImg,
        linkUrl: cleanLink,
        active,
        sortOrder: parsedOrder,
        startsAt: startsAt ? new Date(startsAt).toISOString() : undefined,
        endsAt: endsAt ? new Date(endsAt).toISOString() : undefined,
      };
      await api(editingId ? `/admin/banners/${editingId}` : '/admin/banners', {
        method: editingId ? 'PATCH' : 'POST',
        body: JSON.stringify(payload),
      });
      onToast(editingId ? 'Đã cập nhật Banner và đồng bộ ra website.' : 'Đã thêm Banner mới và đồng bộ ra website.');
      resetEditor();
      await loadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không lưu được Banner.';
      setFormError(msg);
      onError(msg);
    } finally {
      setSavingBanner(false);
    }
  }

  async function toggleActive(bn: AdminBannerRow) {
    if (!canUpdate) return;
    try {
      await api(`/admin/banners/${bn.id}/toggle`, { method: 'PATCH' });
      onToast(bn.active ? `Đã tắt hiển thị Banner "${bn.title}".` : `Đã bật Banner "${bn.title}".`);
      await loadAll();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Lỗi bật/tắt Banner.');
    }
  }

  function removeBanner(bn: AdminBannerRow) {
    if (!canDelete) return;
    openAction({
      title: 'Xóa vĩnh viễn banner',
      label: 'Xóa banner',
      description: `Xóa vĩnh viễn Banner "${bn.title}"?`,
      danger: true,
      submit: async () => {
        await api(`/admin/banners/${bn.id}`, { method: 'DELETE' });
        if (editingId === bn.id) resetEditor();
        onToast(`Đã xóa Banner "${bn.title}".`);
        await loadAll();
      },
    });
  }

  const bannerTerm = bannerSearch.trim().toLocaleLowerCase('vi');
  const visibleList = banners.filter((b) => {
    if (bannerTerm && !b.title.toLocaleLowerCase('vi').includes(bannerTerm)) return false;
    if (filterPos !== 'ALL' && b.position !== filterPos) return false;
    if (filterShelfId !== 'ALL' && b.position === 'HOME_SHELF' && b.homeShelfId !== filterShelfId) return false;
    if (filterShelfId !== 'ALL' && filterPos === 'ALL' && b.position !== 'HOME_SHELF') return false;
    return true;
  });

  async function commitSamePositionOrder(
    slotLabel: string,
    reorderedGroup: AdminBannerRow[],
    announcement: string,
  ) {
    if (!canUpdate) return;
    const idSet = new Set(reorderedGroup.map((b) => b.id));
    let ptr = 0;
    const merged = banners.map((b) => (idSet.has(b.id) ? reorderedGroup[ptr++] : b));
    const items = reorderedGroup.map((b, idx) => ({ id: b.id, sortOrder: idx }));
    setBanners(merged);
    setLiveMoveMsg(announcement);
    try {
      const updated = (await api('/admin/banners/reorder', {
        method: 'PATCH',
        body: JSON.stringify({ items }),
      })) as AdminBannerRow[];
      setBanners(updated);
      onToast(`Đã cập nhật thứ tự ${slotLabel}.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Không lưu được thứ tự Banner.');
      await loadAll();
    }
  }

  function describeSlot(bn: Pick<AdminBannerRow, 'position' | 'homeShelfId' | 'shelfPlacement'>) {
    if (bn.position === 'HOME_SHELF') {
      const shelfName = shelves.find((s) => s.id === bn.homeShelfId)?.title ?? 'Khối trang chủ';
      const placeName = bn.shelfPlacement ? SHELF_PLACEMENT_META[bn.shelfPlacement]?.label : '';
      return `${shelfName}${placeName ? ` (${placeName})` : ''}`;
    }
    return POSITION_META[bn.position]?.label ?? bn.position;
  }

  async function moveRow(bn: AdminBannerRow, delta: -1 | 1) {
    const group = banners.filter((x) => isSameBannerSlot(x, bn));
    const idx = group.findIndex((x) => x.id === bn.id);
    const nextIdx = idx + delta;
    if (idx < 0 || nextIdx < 0 || nextIdx >= group.length) return;
    const copy = [...group];
    const [moved] = copy.splice(idx, 1);
    copy.splice(nextIdx, 0, moved);
    await commitSamePositionOrder(
      describeSlot(bn),
      copy,
      `Đã chuyển "${bn.title}" sang vị trí #${nextIdx + 1}.`,
    );
  }

  async function handleDrop(target: AdminBannerRow) {
    const draggedId = dragId;
    setDragId(null);
    if (!draggedId || draggedId === target.id) return;
    const draggedBanner = banners.find((b) => b.id === draggedId);
    if (!draggedBanner || !isSameBannerSlot(draggedBanner, target)) {
      onError('Chỉ kéo thả sắp xếp các Banner trong cùng một khối và cùng vị trí hiển thị.');
      return;
    }
    const group = banners.filter((x) => isSameBannerSlot(x, target));
    const fromIdx = group.findIndex((x) => x.id === draggedId);
    const toIdx = group.findIndex((x) => x.id === target.id);
    if (fromIdx < 0 || toIdx < 0) return;
    const copy = [...group];
    const [moved] = copy.splice(fromIdx, 1);
    copy.splice(toIdx, 0, moved);
    await commitSamePositionOrder(
      describeSlot(target),
      copy,
      `Đã chuyển "${moved.title}" sang vị trí #${toIdx + 1}.`,
    );
  }

  const spec = POSITION_META[position];
  const shelfSpec = SHELF_PLACEMENT_META[shelfPlacement];
  const parsedSec = Math.min(15, Math.max(2, Number(sliderSecondsText) || 5));
  const parsedDraftW = widthText.trim() ? Number.parseInt(widthText.trim(), 10) : undefined;
  const parsedDraftH = heightText.trim() ? Number.parseInt(heightText.trim(), 10) : undefined;
  const validDraftW = parsedDraftW && parsedDraftW >= 120 ? parsedDraftW : null;
  const validDraftH = parsedDraftH && parsedDraftH >= 60 ? parsedDraftH : null;
  const effectiveDims = resolveShelfBannerDimensions({
    placement: shelfPlacement,
    sizePreset,
    width: validDraftW,
    height: validDraftH,
  });

  const draftBannerForPreview: PublicBanner = {
    id: editingId ?? 'draft-preview',
    title: title.trim(),
    subtitle: subtitle || 'Mô tả ngắn gọn về bộ sưu tập biển số đẹp hoặc chương trình tư vấn nổi bật.',
    ctaLabel: ctaLabel || 'Khám phá ngay',
    position,
    homeShelfId: position === 'HOME_SHELF' ? homeShelfId : null,
    shelfPlacement: position === 'HOME_SHELF' ? shelfPlacement : null,
    sizePreset: position === 'HOME_SHELF' ? sizePreset : null,
    width: position === 'HOME_SHELF' ? validDraftW : null,
    height: position === 'HOME_SHELF' ? validDraftH : null,
    imageUrl: imageUrl.trim(),
    mobileImageUrl: mobileImageUrl.trim() || null,
    linkUrl: linkUrl.trim() || '/plates',
    sortOrder: Number.parseInt(sortOrderText || '0', 10) || 0,
  };

  const activePositionSlides: PublicBanner[] = banners.filter(
    (b) => isSameBannerSlot(b, { position, homeShelfId, shelfPlacement }) && b.active,
  );

  const previewShelfTarget =
    shelves.find((s) => s.id === (position === 'HOME_SHELF' ? homeShelfId : filterShelfId)) ?? shelves[0];

  const combinedShelfPreviewBanners: PublicBanner[] = previewShelfTarget
    ? [
      ...banners.filter(
        (b) =>
          b.position === 'HOME_SHELF' &&
          b.homeShelfId === previewShelfTarget.id &&
          b.active &&
          b.id !== editingId,
      ),
      ...(position === 'HOME_SHELF' && (homeShelfId === previewShelfTarget.id || !homeShelfId)
        ? [draftBannerForPreview]
        : []),
    ]
    : [];

  function renderLayoutPreview(includeDraftInShelf: boolean) {
    const frameClass =
      previewMode === 'mobile'
        ? 'bannerPreviewFrameMobile shelfPreviewMobile'
        : previewMode === 'tablet'
          ? 'bannerPreviewFrameTablet shelfPreviewTablet'
          : 'bannerPreviewFrameDesktop';

    const showShelfLayout =
      position === 'HOME_SHELF' && (includeDraftInShelf || previewScope === 'shelf');

    if (showShelfLayout && previewShelfTarget) {
      const shelfBannersToRender = includeDraftInShelf
        ? combinedShelfPreviewBanners
        : banners.filter(
          (b) => b.position === 'HOME_SHELF' && b.homeShelfId === previewShelfTarget.id && b.active,
        );
      const theme =
        previewShelfTarget.filter === 'vip'
          ? 'ruby'
          : previewShelfTarget.filter === 'motorbike'
            ? 'navy'
            : 'wine';

      return (
        <div className={frameClass}>
          <ShelfBannerSlots
            shelf={previewShelfTarget}
            theme={theme}
            banners={shelfBannersToRender}
            sliderConfig={{ autoPlay: sliderAutoPlay, intervalMs: parsedSec * 1000 }}
            viewportPreview={previewMode}
            disableNavigation
          >
            <ul className="homeShelfGrid">
              {PREVIEW_SAMPLE_PLATES.slice(0, Math.max(4, previewShelfTarget.columns ?? 0)).map((plate) => (
                <li key={plate.number}>
                  <a href="#preview" onClick={(ev) => ev.preventDefault()}>
                    <strong>{plate.number}</strong>
                    <span>
                      <b>{plate.price}</b>
                      <small>{plate.type}</small>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          </ShelfBannerSlots>
        </div>
      );
    }

    const singleSlides =
      includeDraftInShelf || previewScope === 'draft' ? [draftBannerForPreview] : activePositionSlides;

    return (
      <div className={frameClass}>
        {singleSlides.length > 0 ? (
          <BannerSlider
            banners={singleSlides}
            position={position}
            shelfPlacement={position === 'HOME_SHELF' ? shelfPlacement : undefined}
            autoPlay={sliderAutoPlay}
            intervalMs={parsedSec * 1000}
            viewportPreview={previewMode}
            disableNavigation
          />
        ) : (
          <p className="emptyAdmin">Chưa có Banner đang bật ở vị trí {POSITION_META[position].label}.</p>
        )}
      </div>
    );
  }

  return (
    <div style={{ display: 'grid', gap: '18px' }}>
      <span className="srOnly" aria-live="polite">
        {liveMoveMsg}
      </span>

      <details className="adminPanel adminBannerSettings">
        <summary>Cấu hình slider và liên kết khối trang chủ</summary>
        <div className="panelHeading">
          <div>
            <h2>Tự động chuyển ảnh</h2>
            <small>Áp dụng đồng bộ cho các vị trí có nhiều Banner trên website khách hàng</small>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
            {onOpenHomeShelves && (
              <button type="button" className="admBtn" onClick={onOpenHomeShelves}>
                <Layers size={14} aria-hidden="true" />
                <span>Khối trang chủ ({shelves.length})</span>
                <ExternalLink size={13} aria-hidden="true" />
              </button>
            )}
            {!canCreate && !canUpdate && <span className="admPermWarn">Bạn chỉ có quyền xem (banners.read)</span>}
          </div>
        </div>
        <AdminFormDialog title="Sửa cấu hình slider" trigger={canManageSettings} pending={savingSettings} size="compact" error={sliderError}
          onOpen={() => setSliderError('')} onClose={() => {
            setSliderAutoPlay(savedSlider.current.autoPlay);
            setSliderSecondsText(savedSlider.current.seconds);
          }}>
          <form onSubmit={saveSliderSettings} className="bannerSettingsRow">
            <label className="checkLabel">
              <input
                type="checkbox"
                checked={sliderAutoPlay}
                disabled={!canManageSettings}
                onChange={(e) => setSliderAutoPlay(e.target.checked)}
              />
              <span>Tự động chuyển ảnh Slider</span>
            </label>
            <label className="bannerIntervalField">
              <span>Thời gian chuyển (2–15 giây)</span>
              <input
                type="number"
                className="admInput"
                min={2}
                max={15}
                required
                value={sliderSecondsText}
                disabled={!canManageSettings}
                onChange={(e) => setSliderSecondsText(e.target.value)}
              />
            </label>
            {canManageSettings && (
              <button type="submit" className="admBtn admBtnPrimary" disabled={savingSettings}>
                {savingSettings ? 'Đang lưu…' : 'Lưu cấu hình Slider'}
              </button>
            )}
          </form>
        </AdminFormDialog>
      </details>

      <div className="adminColumns">
        <section className="adminPanel">
          <div className="panelHeading">
            <div>
              <h2>Banner ({visibleList.length}/{banners.length})</h2>
              <small>Sắp xếp bằng cách kéo thả hoặc dùng Lên / Xuống trong cùng vị trí.</small>
            </div>
            {canCreate && <button type="button" className="admBtn admBtnPrimary" onClick={() => {
              resetEditorFields(true);
              openAdminForm('banner-editor');
            }}>Thêm banner</button>}
          </div>
          <div className="adminBannerToolbar">
            <label className="catalogSearch">
              <span>Tìm banner</span>
              <input type="search" className="admInput" placeholder="Tên banner" value={bannerSearch} onChange={event => setBannerSearch(event.target.value)} />
            </label>
            <div className="bannerFiltersGroup">
              <label className="bannerFilterLabel">
                <span>Vị trí:</span>
                <select
                  className="excelCellInput"
                  value={filterPos}
                  onChange={(e) => {
                    const nextPos = e.target.value;
                    setFilterPos(nextPos);
                    if (nextPos !== 'HOME_SHELF' && nextPos !== 'ALL') {
                      setFilterShelfId('ALL');
                    }
                  }}
                  aria-label="Lọc Banner theo vị trí hiển thị"
                >
                  <option value="ALL">Tất cả vị trí</option>
                  {Object.entries(POSITION_META).map(([k, meta]) => (
                    <option key={k} value={k}>
                      {meta.label}
                    </option>
                  ))}
                </select>
              </label>
              {(filterPos === 'HOME_SHELF' || filterPos === 'ALL') && shelves.length > 0 && (
                <label className="bannerFilterLabel">
                  <span>Khối:</span>
                  <select
                    className="excelCellInput"
                    value={filterShelfId}
                    onChange={(e) => {
                      const val = e.target.value;
                      setFilterShelfId(val);
                      if (val !== 'ALL') setFilterPos('HOME_SHELF');
                    }}
                    aria-label="Lọc Banner theo khối trang chủ"
                  >
                    <option value="ALL">Tất cả khối trang chủ</option>
                    {shelves.map((sh, idx) => (
                      <option key={sh.id} value={sh.id}>
                        {idx + 1}. {sh.title}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {(bannerSearch || filterPos !== 'ALL' || filterShelfId !== 'ALL') && (
                <button type="button" className="admBtn" onClick={() => {
                  setBannerSearch('');
                  setFilterPos('ALL');
                  setFilterShelfId('ALL');
                }}>Xóa bộ lọc</button>
              )}
            </div>
          </div>

          <div className="bannerListStack">
            {visibleList.map((bn) => {
              const sched = getScheduleBadge(bn);
              const posGroup = banners.filter((x) => isSameBannerSlot(x, bn));
              const posIdx = posGroup.findIndex((x) => x.id === bn.id);
              const matchedShelf =
                bn.position === 'HOME_SHELF' ? shelves.find((s) => s.id === bn.homeShelfId) : undefined;
              const bnPlace = bn.shelfPlacement ?? 'ABOVE';
              const bnDims =
                bn.position === 'HOME_SHELF'
                  ? resolveShelfBannerDimensions({
                    placement: bnPlace,
                    sizePreset: bn.sizePreset,
                    width: bn.width,
                    height: bn.height,
                  })
                  : null;
              return (
                <article
                  key={bn.id}
                  draggable={canUpdate}
                  onDragStart={() => setDragId(bn.id)}
                  onDragEnd={() => setDragId(null)}
                  onDragOver={(e) => {
                    if (canUpdate) e.preventDefault();
                  }}
                  onDrop={() => void handleDrop(bn)}
                  className={dragId === bn.id ? 'bannerRowCard bannerRowDragging' : 'bannerRowCard'}
                >
                  <div className="bannerRowDragCol">
                    <span className="bannerDragGrip" title="Kéo để sắp xếp thứ tự" aria-hidden="true">
                      <GripVertical size={18} />
                    </span>
                    <div className="bannerMoveBtns">
                      <button
                        type="button"
                        className="admBtn"
                        disabled={!canUpdate || posIdx <= 0}
                        onClick={() => void moveRow(bn, -1)}
                        aria-label={`Đưa banner ${bn.title} lên trên`}
                      >
                        <ArrowUp size={14} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="admBtn"
                        disabled={!canUpdate || posIdx >= posGroup.length - 1}
                        onClick={() => void moveRow(bn, 1)}
                        aria-label={`Đưa banner ${bn.title} xuống dưới`}
                      >
                        <ArrowDown size={14} aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  <div className="bannerThumbBox">
                    {bn.imageUrl && !brokenThumbs[bn.id] ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={resolveBannerImageSrc(bn.imageUrl)}
                        alt={bn.title || 'Banner'}
                        className="bannerThumbImg"
                        onError={() => setBrokenThumbs((p) => ({ ...p, [bn.id]: true }))}
                      />
                    ) : (
                      <ImageIcon size={24} aria-hidden="true" />
                    )}
                  </div>

                  <div className="bannerRowInfo">
                    <div className="bannerRowMeta">
                      <b>{bn.title || '(Banner không tiêu đề)'}</b>
                      <span className={`admStatusTag admStatus-${sched.tone}`}>
                        {sched.tone === 'live' && <CheckCircle2 size={12} aria-hidden="true" style={{ marginRight: '4px' }} />}
                        {(sched.tone === 'scheduled' || sched.tone === 'expired') && (
                          <Clock size={12} aria-hidden="true" style={{ marginRight: '4px' }} />
                        )}
                        {sched.tone === 'off' && <EyeOff size={12} aria-hidden="true" style={{ marginRight: '4px' }} />}
                        {sched.label}
                      </span>
                      <span className="admPosTag">{POSITION_META[bn.position]?.label ?? bn.position}</span>
                      {bn.position === 'HOME_SHELF' && (
                        <>
                          <span className="admShelfTag">
                            <Layers size={12} aria-hidden="true" />
                            <span>{matchedShelf ? matchedShelf.title : `Khối không tồn tại (${bn.homeShelfId})`}</span>
                          </span>
                          <span className="admShelfTag">
                            {PLACEMENT_ICONS[bnPlace]}
                            <span>{SHELF_PLACEMENT_META[bnPlace].label}</span>
                          </span>
                        </>
                      )}
                    </div>
                    {bn.subtitle && <p>{bn.subtitle}</p>}
                    <small>
                      Thứ tự trong vị trí: <b>#{posIdx + 1}</b>
                      {bnDims ? ` · Kích thước: ${bnDims.width ? `${bnDims.width}px` : '100%'} × ${bnDims.height}px` : ''}
                      {' · '}Mobile ảnh riêng: {bn.mobileImageUrl ? 'Có' : 'Dùng ảnh Desktop'}
                      {bn.linkUrl ? ` · Đích: ${bn.linkUrl}` : ''}
                    </small>
                    {bn.position === 'HOME_SHELF' && !matchedShelf && (
                      <small className="bannerWarnText">
                        <AlertCircle size={13} aria-hidden="true" />
                        <span>Khối trang chủ liên kết đã bị xóa hoặc đổi mã — vui lòng chọn lại khối hiển thị.</span>
                      </small>
                    )}
                    {(bn.startsAt || bn.endsAt) && (
                      <small>
                        Lịch: {bn.startsAt ? new Date(bn.startsAt).toLocaleString('vi-VN') : 'Ngay'} →{' '}
                        {bn.endsAt ? new Date(bn.endsAt).toLocaleString('vi-VN') : 'Không giới hạn'}
                      </small>
                    )}
                  </div>

                  <div className="bannerRowActions">
                    {canUpdate && (
                      <button
                        type="button"
                        className="admBtn"
                        onClick={() => void toggleActive(bn)}
                        aria-label={bn.active ? `Tắt banner ${bn.title}` : `Bật banner ${bn.title}`}
                      >
                        {bn.active ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
                        <span>{bn.active ? 'Tắt' : 'Bật'}</span>
                      </button>
                    )}
                    {canUpdate && (
                      <button type="button" className="admBtn" onClick={() => startEdit(bn)}>
                        <Pencil size={14} aria-hidden="true" />
                        <span>Sửa</span>
                      </button>
                    )}
                    {canDelete && (
                      <button
                        type="button"
                        className="admBtn"
                        onClick={() => void removeBanner(bn)}
                        aria-label={`Xóa banner ${bn.title}`}
                      >
                        <Trash2 size={14} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
            {!visibleList.length && <p className="emptyAdmin">Chưa có Banner nào ở vị trí này.</p>}
          </div>
        </section>

        <AdminFormDialog title={editingId ? 'Sửa banner' : 'Thêm banner'} id="banner-editor" trigger={false} size="wide" pending={savingBanner}>
          <form ref={formRef} className="adminPanel plateForm" onSubmit={submitBanner}>
            <div className="panelHeading">
              <div>
                <h2>{editingId ? 'Cập nhật Banner' : 'Thêm Banner mới'}</h2>
                <small>Tự động nén ảnh WebP chống biến dạng</small>
              </div>
            </div>

            <label>
              Vị trí hiển thị *
              <select
                value={position}
                onChange={(e) => {
                  const nextPos = e.target.value as BannerPositionKey;
                  setPosition(nextPos);
                  if (nextPos === 'HOME_SHELF') {
                    setHomeShelfId((cur) => cur || shelves[0]?.id || '');
                    setPreviewScope('shelf');
                  }
                }}
                disabled={!canCreate && !canUpdate}
              >
                {Object.entries(POSITION_META).map(([k, meta]) => (
                  <option key={k} value={k}>
                    {meta.label}
                  </option>
                ))}
              </select>
            </label>

            {position === 'HOME_SHELF' && (
              <div className="shelfBannerConfigBox">
                <div className="shelfBannerConfigHead">
                  <b>Cấu hình liên kết Khối trang chủ</b>
                  {onOpenHomeShelves && (
                    <button type="button" className="admBtn" onClick={onOpenHomeShelves}>
                      <Layers size={14} aria-hidden="true" />
                      <span>Quản lý khối trang chủ</span>
                    </button>
                  )}
                </div>

                {shelves.length > 0 ? (
                  <label>
                    Chọn khối trang chủ *
                    <select
                      required
                      value={homeShelfId}
                      onChange={(e) => setHomeShelfId(e.target.value)}
                      disabled={!canCreate && !canUpdate}
                    >
                      <option value="" disabled>
                        -- Chọn khối trang chủ --
                      </option>
                      {shelves.map((sh, idx) => (
                        <option key={sh.id} value={sh.id}>
                          {idx + 1}. {sh.title} ({shelfFilters[sh.filter]}
                          {sh.value ? `: ${sh.value}` : ''})
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <p className="bannerWarnText" role="alert">
                    <AlertCircle size={15} aria-hidden="true" />
                    <span>Chưa có khối trang chủ nào. Hãy tạo khối ở mục Khối biển số trang chủ trước.</span>
                  </p>
                )}

                <div>
                  <span style={{ display: 'block', fontWeight: 600, marginBottom: '6px', fontSize: '13px' }}>
                    Vị trí Banner đối với khối *
                  </span>
                  <div className="shelfPlacementGrid" role="radiogroup" aria-label="Chọn vị trí Banner trong khối trang chủ">
                    {(Object.keys(SHELF_PLACEMENT_META) as ShelfPlacement[]).map((placeKey) => (
                      <button
                        key={placeKey}
                        type="button"
                        role="radio"
                        aria-checked={shelfPlacement === placeKey}
                        className="shelfPlacementBtn"
                        onClick={() => setShelfPlacement(placeKey)}
                      >
                        {PLACEMENT_ICONS[placeKey]}
                        <span>{SHELF_PLACEMENT_META[placeKey].label}</span>
                      </button>
                    ))}
                  </div>
                  <small className="admHelperText" style={{ display: 'block', marginTop: '6px' }}>
                    {shelfSpec.description}
                  </small>
                </div>

                <div className="formPair">
                  <label>
                    Chế độ kích thước
                    <select
                      value={sizePreset}
                      onChange={(e) => setSizePreset(e.target.value as BannerSizePreset)}
                    >
                      {(Object.entries(BANNER_SIZE_PRESET_META) as [BannerSizePreset, { label: string }][]).map(
                        ([k, meta]) => (
                          <option key={k} value={k}>
                            {meta.label}
                          </option>
                        ),
                      )}
                    </select>
                  </label>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                    <label>
                      Rộng (px)
                      <input
                        type="number"
                        min={80}
                        max={1920}
                        value={widthText}
                        onChange={(e) => setWidthText(e.target.value)}
                        placeholder={
                          effectiveDims.width ? `Mặc định ${effectiveDims.width}` : '100% khung'
                        }
                      />
                    </label>
                    <label>
                      Cao (px)
                      <input
                        type="number"
                        min={48}
                        max={1200}
                        value={heightText}
                        onChange={(e) => setHeightText(e.target.value)}
                        placeholder={`Mặc định ${effectiveDims.height}`}
                      />
                    </label>
                  </div>
                </div>
                <small className="admHelperText">
                  Trên Tablet và Mobile, chiều rộng tự co giãn tối đa 100% khung nhìn và vị trí Trái/Phải tự chuyển xếp ngang để không tràn màn hình.
                </small>
              </div>
            )}

            <div className="bannerSizeHintCard" role="note">
              <b>Kích thước đề xuất cho vị trí này:</b>
              <small>
                <Monitor size={13} aria-hidden="true" /> Desktop:{' '}
                <b>{position === 'HOME_SHELF' ? shelfSpec.desktopHint : spec.desktopHint}</b>
              </small>
              <small>
                <Smartphone size={13} aria-hidden="true" /> Mobile:{' '}
                <b>{position === 'HOME_SHELF' ? shelfSpec.mobileHint : spec.mobileHint}</b>
              </small>
            </div>

            <label>
              Tiêu đề banner (không bắt buộc)
              <input
                ref={titleInputRef}
                maxLength={180}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Bộ sưu tập Biển Số VIP Tháng 12"
              />
            </label>

            <label>
              Nội dung mô tả ngắn
              <textarea
                rows={2}
                maxLength={300}
                value={subtitle}
                onChange={(e) => setSubtitle(e.target.value)}
                placeholder="Tuyển chọn biển ngũ quý, tứ quý, lộc phát hồ sơ minh bạch..."
              />
            </label>

            <div className="formPair">
              <label>
                Nhãn nút hành động (CTA)
                <input maxLength={80} value={ctaLabel} onChange={(e) => setCtaLabel(e.target.value)} placeholder="Khám phá ngay" />
              </label>
              <label>
                Đường dẫn khi nhấn *
                <input
                  value={linkUrl}
                  onChange={(e) => setLinkUrl(e.target.value)}
                  placeholder="/plates?vip=true"
                  aria-describedby="banner-url-help"
                />
              </label>
            </div>
            <small id="banner-url-help" className="admHelperText">
              Chỉ chấp nhận đường dẫn nội bộ bắt đầu bằng <code>/</code> hoặc liên kết bảo mật <code>https://</code>.
            </small>

            <div className="bannerUploadBox">
              <label>
                Ảnh Banner Desktop * (/ hoặc https://)
                <input required value={imageUrl} onChange={(e) => setImageUrl(e.target.value)} placeholder="/api/banners/media/..." />
              </label>
              <div className="bannerUploadActions">
                <input
                  ref={desktopFileRef}
                  type="file"
                  className="srOnly"
                  tabIndex={-1}
                  accept="image/jpeg,image/png,image/webp,image/avif"
                  disabled={uploadingDesktop || (!canCreate && !canUpdate)}
                  onChange={(e) => void handleUpload(e, 'desktop')}
                />
                <button
                  type="button"
                  className="admBtn"
                  disabled={uploadingDesktop || (!canCreate && !canUpdate)}
                  onClick={() => desktopFileRef.current?.click()}
                >
                  <Upload size={14} aria-hidden="true" />
                  <span>{uploadingDesktop ? 'Đang tối ưu…' : 'Upload ảnh Desktop'}</span>
                </button>
                <button
                  ref={desktopPickerBtnRef}
                  type="button"
                  className="admBtn"
                  aria-expanded={showMediaPicker === 'desktop'}
                  onClick={() => setShowMediaPicker(showMediaPicker === 'desktop' ? null : 'desktop')}
                >
                  <ImageIcon size={14} aria-hidden="true" />
                  <span>Thư viện ({media.length})</span>
                </button>
              </div>
            </div>

            <div className="bannerUploadBox">
              <label>
                Ảnh Banner Mobile (tùy chọn — dùng riêng cho màn nhỏ)
                <input
                  value={mobileImageUrl}
                  onChange={(e) => setMobileImageUrl(e.target.value)}
                  placeholder="Để trống sẽ dùng ảnh Desktop"
                />
              </label>
              <div className="bannerUploadActions">
                <input
                  ref={mobileFileRef}
                  type="file"
                  className="srOnly"
                  tabIndex={-1}
                  accept="image/jpeg,image/png,image/webp,image/avif"
                  disabled={uploadingMobile || (!canCreate && !canUpdate)}
                  onChange={(e) => void handleUpload(e, 'mobile')}
                />
                <button
                  type="button"
                  className="admBtn"
                  disabled={uploadingMobile || (!canCreate && !canUpdate)}
                  onClick={() => mobileFileRef.current?.click()}
                >
                  <Upload size={14} aria-hidden="true" />
                  <span>{uploadingMobile ? 'Đang tối ưu…' : 'Upload ảnh Mobile'}</span>
                </button>
                <button
                  ref={mobilePickerBtnRef}
                  type="button"
                  className="admBtn"
                  aria-expanded={showMediaPicker === 'mobile'}
                  onClick={() => setShowMediaPicker(showMediaPicker === 'mobile' ? null : 'mobile')}
                >
                  <ImageIcon size={14} aria-hidden="true" />
                  <span>Thư viện ({media.length})</span>
                </button>
              </div>
            </div>

            {uploadStats && <p className="admUploadStats" role="status">{uploadStats}</p>}

            {showMediaPicker && media.length > 0 && (
              <div className="bannerMediaPicker" role="region" aria-label="Thư viện ảnh Banner">
                <div className="panelHeading">
                  <small>Chọn ảnh cho {showMediaPicker === 'desktop' ? 'Desktop' : 'Mobile'} (Nhấn Esc để đóng)</small>
                  <button type="button" className="admBtn" onClick={() => setShowMediaPicker(null)}>
                    Đóng
                  </button>
                </div>
                <div className="bannerMediaGrid">
                  {media.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      className="bannerMediaTile"
                      onClick={() => {
                        if (showMediaPicker === 'desktop') setImageUrl(m.url);
                        else setMobileImageUrl(m.url);
                        setShowMediaPicker(null);
                      }}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={resolveBannerImageSrc(m.url)} alt={m.fileName} />
                      <small>{Math.round(m.size / 1024)} KB</small>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="formPair">
              <label>
                Bắt đầu hiển thị
                <input type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} />
              </label>
              <label>
                Kết thúc hiển thị
                <input type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} />
              </label>
            </div>

            <div className="formPair">
              <label>
                Thứ tự hiển thị
                <input type="number" min={0} value={sortOrderText} onChange={(e) => setSortOrderText(e.target.value)} />
              </label>
              <label className="checkLabel" style={{ alignSelf: 'end' }}>
                <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
                <span>Hiển thị trên website</span>
              </label>
            </div>

            <div className="bannerEditorPreviewPanel">
              <div className="shelfBannerConfigHead">
                <b>{position === 'HOME_SHELF' ? 'Xem trước bố cục Banner trong Khối' : 'Xem trước Banner trước khi lưu'}</b>
                <button
                  type="button"
                  className="admBtn"
                  aria-expanded={editorPreviewOpen}
                  onClick={() => setEditorPreviewOpen((v) => !v)}
                >
                  <Eye size={14} aria-hidden="true" />
                  <span>{editorPreviewOpen ? 'Thu gọn xem trước' : 'Mở xem trước'}</span>
                </button>
              </div>
              {editorPreviewOpen && (
                <div style={{ display: 'grid', gap: '10px' }}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }} role="group" aria-label="Kích thước màn hình xem trước">
                    <button
                      type="button"
                      aria-pressed={previewMode === 'desktop'}
                      className={previewMode === 'desktop' ? 'admBtn admBtnPrimary' : 'admBtn'}
                      onClick={() => setPreviewMode('desktop')}
                    >
                      <Monitor size={15} aria-hidden="true" />
                      <span>Desktop</span>
                    </button>
                    <button
                      type="button"
                      aria-pressed={previewMode === 'tablet'}
                      className={previewMode === 'tablet' ? 'admBtn admBtnPrimary' : 'admBtn'}
                      onClick={() => setPreviewMode('tablet')}
                    >
                      <Tablet size={15} aria-hidden="true" />
                      <span>Tablet (768px)</span>
                    </button>
                    <button
                      type="button"
                      aria-pressed={previewMode === 'mobile'}
                      className={previewMode === 'mobile' ? 'admBtn admBtnPrimary' : 'admBtn'}
                      onClick={() => setPreviewMode('mobile')}
                    >
                      <Smartphone size={15} aria-hidden="true" />
                      <span>Mobile (375px)</span>
                    </button>
                  </div>
                  {renderLayoutPreview(true)}
                </div>
              )}
            </div>

            {formError && (
              <p className="adminError" role="alert" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <AlertCircle size={16} aria-hidden="true" />
                <span>{formError}</span>
              </p>
            )}

            <button
              className="admBtn admBtnPrimary"
              type="submit"
              disabled={savingBanner || (editingId ? !canUpdate : !canCreate)}
            >
              {savingBanner ? 'Đang lưu Banner…' : editingId ? 'Lưu cập nhật Banner' : 'Tạo Banner mới'}
            </button>
          </form>
        </AdminFormDialog>
      </div>

      <section className="adminPanel">
        <div className="panelHeading">
          <div>
            <h2>Xem trước trực tiếp trước khi lưu</h2>
            <small>Kiểm tra hiển thị Desktop, Tablet, Mobile và bố cục Banner trong Khối trang chủ</small>
          </div>
          <button
            type="button"
            className={previewOpen ? 'admBtn' : 'admBtn admBtnPrimary'}
            aria-expanded={previewOpen}
            onClick={() => setPreviewOpen((open) => !open)}
          >
            {previewOpen ? 'Ẩn xem trước' : 'Mở xem trước'}
          </button>
        </div>

        {previewOpen && (
          <div style={{ display: 'grid', gap: '12px' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }} role="group" aria-label="Chế độ xem trước Banner">
              <button
                type="button"
                aria-pressed={previewScope === 'draft'}
                className={previewScope === 'draft' ? 'admBtn admBtnPrimary' : 'admBtn'}
                onClick={() => setPreviewScope('draft')}
              >
                Xem Banner đang soạn
              </button>
              <button
                type="button"
                aria-pressed={previewScope === 'slider'}
                className={previewScope === 'slider' ? 'admBtn admBtnPrimary' : 'admBtn'}
                onClick={() => setPreviewScope('slider')}
              >
                Xem Slider ({activePositionSlides.length} bật)
              </button>
              {position === 'HOME_SHELF' && previewShelfTarget && (
                <button
                  type="button"
                  aria-pressed={previewScope === 'shelf'}
                  className={previewScope === 'shelf' ? 'admBtn admBtnPrimary' : 'admBtn'}
                  onClick={() => setPreviewScope('shelf')}
                >
                  <Layers size={15} aria-hidden="true" />
                  <span>Bố cục trong khối ({previewShelfTarget.title})</span>
                </button>
              )}
              <button
                type="button"
                aria-pressed={previewMode === 'desktop'}
                className={previewMode === 'desktop' ? 'admBtn admBtnPrimary' : 'admBtn'}
                onClick={() => setPreviewMode('desktop')}
              >
                <Monitor size={15} aria-hidden="true" />
                <span>Desktop</span>
              </button>
              <button
                type="button"
                aria-pressed={previewMode === 'tablet'}
                className={previewMode === 'tablet' ? 'admBtn admBtnPrimary' : 'admBtn'}
                onClick={() => setPreviewMode('tablet')}
              >
                <Tablet size={15} aria-hidden="true" />
                <span>Tablet (768px)</span>
              </button>
              <button
                type="button"
                aria-pressed={previewMode === 'mobile'}
                className={previewMode === 'mobile' ? 'admBtn admBtnPrimary' : 'admBtn'}
                onClick={() => setPreviewMode('mobile')}
              >
                <Smartphone size={15} aria-hidden="true" />
                <span>Mobile (375px)</span>
              </button>
            </div>

            {renderLayoutPreview(previewScope === 'draft')}
          </div>
        )}
      </section>
    </div>
  );
}
