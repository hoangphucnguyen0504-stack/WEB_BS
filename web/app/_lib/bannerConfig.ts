export type SliderConfig = {
  autoPlay: boolean;
  intervalMs: number;
};

export type BannerPositionKey =
  | 'HOME_TOP'
  | 'HOME_BACKGROUND'
  | 'HOME_MIDDLE'
  | 'HOME_SHELF'
  | 'INVENTORY_TOP'
  | 'SIDEBAR_PROMO';

export type ShelfPlacement = 'ABOVE' | 'BELOW' | 'LEFT' | 'RIGHT' | 'INSIDE';
export type BannerSizePreset = 'AUTO' | 'COMPACT' | 'MEDIUM' | 'LARGE' | 'CUSTOM';

export const SHELF_PLACEMENT_META: Record<
  ShelfPlacement,
  { label: string; shortLabel: string; description: string; desktopHint: string; mobileHint: string; isSide: boolean }
> = {
  ABOVE: {
    label: 'Phía trên khối',
    shortLabel: 'Trên khối',
    description: 'Hiển thị ngang ở phần trên bên trong khung khối trang chủ',
    desktopHint: '1168 × 100 px (chiều cao 100 px — tỷ lệ ~11.7:1)',
    mobileHint: '750 × 150 px (tỷ lệ 5:1 — hiển thị ~75–118 px trên di động)',
    isSide: false,
  },
  BELOW: {
    label: 'Phía dưới khối',
    shortLabel: 'Dưới khối',
    description: 'Hiển thị ngang ở phần dưới bên trong khung khối trang chủ',
    desktopHint: '1168 × 100 px (chiều cao 100 px — tỷ lệ ~11.7:1)',
    mobileHint: '750 × 150 px (tỷ lệ 5:1 — hiển thị ~75–118 px trên di động)',
    isSide: false,
  },
  LEFT: {
    label: 'Bên trái khối',
    shortLabel: 'Trái khối',
    description: 'Cột quảng bá bên trái bên trong khối trên Desktop/Tablet, tự xếp ngang gọn ở Mobile',
    desktopHint: '140 × 360 px (chiều rộng 140 px, cột dọc gọn)',
    mobileHint: '750 × 150 px (tự xếp ngang trên Mobile)',
    isSide: true,
  },
  RIGHT: {
    label: 'Bên phải khối',
    shortLabel: 'Phải khối',
    description: 'Cột quảng bá bên phải bên trong khối trên Desktop/Tablet, tự xếp ngang gọn ở Mobile',
    desktopHint: '140 × 360 px (chiều rộng 140 px, cột dọc gọn)',
    mobileHint: '750 × 150 px (tự xếp ngang trên Mobile)',
    isSide: true,
  },
  INSIDE: {
    label: 'Bên trong khối',
    shortLabel: 'Trong khối',
    description: 'Nằm gọn bên trong khung khối, giữa tiêu đề và lưới biển số',
    desktopHint: '1168 × 155 px (ngang gọn giữa tiêu đề và lưới biển số)',
    mobileHint: '750 × 150 px (gọn ~118 px trên di động)',
    isSide: false,
  },
};

export const BANNER_SIZE_PRESET_META: Record<
  BannerSizePreset,
  { label: string; horizontalHeight: number; insideHeight: number; sideWidth: number; sideHeight: number }
> = {
  AUTO: { label: 'Tự động theo vị trí', horizontalHeight: 100, insideHeight: 155, sideWidth: 140, sideHeight: 360 },
  COMPACT: { label: 'Nhỏ gọn', horizontalHeight: 68, insideHeight: 120, sideWidth: 110, sideHeight: 280 },
  MEDIUM: { label: 'Tiêu chuẩn (Vừa)', horizontalHeight: 100, insideHeight: 165, sideWidth: 140, sideHeight: 360 },
  LARGE: { label: 'Lớn / Nổi bật', horizontalHeight: 140, insideHeight: 220, sideWidth: 170, sideHeight: 440 },
  CUSTOM: { label: 'Tùy chỉnh px', horizontalHeight: 100, insideHeight: 165, sideWidth: 140, sideHeight: 360 },
};

export function resolveShelfBannerDimensions(opts: {
  placement?: ShelfPlacement | string | null;
  sizePreset?: BannerSizePreset | string | null;
  width?: number | null;
  height?: number | null;
}) {
  const placement = (
    opts.placement && opts.placement in SHELF_PLACEMENT_META ? opts.placement : 'ABOVE'
  ) as ShelfPlacement;
  const presetKey = (
    opts.sizePreset && opts.sizePreset in BANNER_SIZE_PRESET_META ? opts.sizePreset : 'AUTO'
  ) as BannerSizePreset;
  const preset = BANNER_SIZE_PRESET_META[presetKey];
  const isSide = SHELF_PLACEMENT_META[placement].isSide;
  const defaultHeight = placement === 'INSIDE' ? preset.insideHeight : isSide ? preset.sideHeight : preset.horizontalHeight;
  const effectiveHeight = opts.height && opts.height >= 48 ? Math.min(1200, opts.height) : defaultHeight;
  const effectiveWidth =
    opts.width && opts.width >= 80
      ? Math.min(1920, opts.width)
      : isSide
        ? preset.sideWidth
        : null;
  return {
    placement,
    presetKey,
    isSide,
    width: effectiveWidth,
    height: effectiveHeight,
  };
}

export function parseSliderConfig(settings?: Record<string, string> | null): SliderConfig {
  const autoPlay = settings?.bannerSliderAutoPlay !== 'false';
  const rawInterval = Number(settings?.bannerSliderIntervalMs);
  const intervalMs =
    Number.isFinite(rawInterval) && rawInterval > 0 ? Math.min(15000, Math.max(2000, rawInterval)) : 5000;
  return { autoPlay, intervalMs };
}
