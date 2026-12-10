import { BadRequestException } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import sharp from 'sharp';

export const BANNER_POSITIONS = ['HOME_TOP', 'HOME_BACKGROUND', 'HOME_MIDDLE', 'HOME_SHELF', 'INVENTORY_TOP', 'SIDEBAR_PROMO'] as const;
export type BannerPosition = (typeof BANNER_POSITIONS)[number];

export const SHELF_PLACEMENTS = ['ABOVE', 'BELOW', 'LEFT', 'RIGHT', 'INSIDE'] as const;
export type ShelfPlacement = (typeof SHELF_PLACEMENTS)[number];

export const BANNER_SIZE_PRESETS = ['AUTO', 'COMPACT', 'MEDIUM', 'LARGE', 'CUSTOM'] as const;
export type BannerSizePreset = (typeof BANNER_SIZE_PRESETS)[number];

export const BANNER_SPECS: Record<
  BannerPosition,
  { label: string; desktop: { width: number; height: number; maxResize: number }; mobile: { width: number; height: number; maxResize: number } }
> = {
  HOME_TOP: {
    label: 'Đầu trang chủ (Slider chính)',
    desktop: { width: 1220, height: 170, maxResize: 1920 },
    mobile: { width: 750, height: 230, maxResize: 960 },
  },
  HOME_BACKGROUND: {
    label: 'Banner nền đầu trang chủ',
    desktop: { width: 1920, height: 480, maxResize: 2560 },
    mobile: { width: 750, height: 420, maxResize: 960 },
  },
  HOME_MIDDLE: {
    label: 'Giữa trang chủ (Dưới quy trình)',
    desktop: { width: 1220, height: 260, maxResize: 1600 },
    mobile: { width: 750, height: 360, maxResize: 960 },
  },
  HOME_SHELF: {
    label: 'Liên kết Khối trang chủ',
    desktop: { width: 1168, height: 100, maxResize: 1600 },
    mobile: { width: 750, height: 150, maxResize: 960 },
  },
  INVENTORY_TOP: {
    label: 'Đầu trang Kho biển số (/plates)',
    desktop: { width: 1220, height: 220, maxResize: 1600 },
    mobile: { width: 750, height: 300, maxResize: 960 },
  },
  SIDEBAR_PROMO: {
    label: 'Khối quảng bá nhỏ (Tin tức / Phong thủy)',
    desktop: { width: 600, height: 360, maxResize: 1200 },
    mobile: { width: 600, height: 360, maxResize: 960 },
  },
};

const ALLOWED_FORMATS = new Set(['jpeg', 'png', 'webp', 'avif']);

export async function optimizeAndSaveImageBuffer(
  file: { originalname: string; buffer: Buffer; size: number } | undefined,
  opts: { maxWidth: number; subDir: string; prefix: string; publicPrefix: string },
) {
  if (!file || !file.buffer?.length) {
    throw new BadRequestException('Vui lòng chọn tệp ảnh hợp lệ');
  }
  if (file.size > 10 * 1024 * 1024) {
    throw new BadRequestException('Dung lượng tệp tải lên tối đa 10 MB');
  }

  let format: string | undefined;
  try {
    const metadata = await sharp(file.buffer).metadata();
    format = metadata.format;
  } catch {
    throw new BadRequestException('Tệp không phải là hình ảnh hợp lệ');
  }
  if (!format || !ALLOWED_FORMATS.has(format)) {
    throw new BadRequestException('Chỉ hỗ trợ ảnh JPG, PNG, WebP hoặc AVIF (không hỗ trợ SVG/script)');
  }

  const { data, info } = await sharp(file.buffer)
    .rotate()
    .resize({ width: opts.maxWidth, withoutEnlargement: true, fit: 'inside' })
    .webp({ quality: 86, effort: 4 })
    .toBuffer({ resolveWithObject: true });

  const uploadDir = resolve(process.cwd(), 'uploads', opts.subDir);
  await mkdir(uploadDir, { recursive: true });
  const fileName = `${opts.prefix}-${Date.now()}-${randomBytes(4).toString('hex')}.webp`;
  const target = resolve(uploadDir, fileName);
  await writeFile(target, data);

  return {
    fileName,
    url: `${opts.publicPrefix}${fileName}`,
    mimeType: 'image/webp',
    originalSize: file.size,
    optimizedSize: data.length,
    width: info.width,
    height: info.height,
  };
}

export async function optimizeAndSaveBannerImage(
  file: { originalname: string; buffer: Buffer; size: number } | undefined,
  variant: 'desktop' | 'mobile' = 'desktop',
  position: BannerPosition = 'HOME_TOP',
) {
  const spec = BANNER_SPECS[position] ?? BANNER_SPECS.HOME_TOP;
  const maxWidth = variant === 'mobile' ? spec.mobile.maxResize : spec.desktop.maxResize;
  return optimizeAndSaveImageBuffer(file, {
    maxWidth,
    subDir: 'banners',
    prefix: 'bn',
    publicPrefix: '/api/banners/media/',
  });
}

export async function removeLocalBannerFileIfUnused(url: string | null | undefined, stillReferenced: boolean) {
  if (!url || stillReferenced || !url.startsWith('/api/banners/media/')) return;
  const fileName = url.slice('/api/banners/media/'.length);
  if (!/^[a-zA-Z0-9._-]+\.(webp|png|jpe?g)$/.test(fileName)) return;
  const uploadDir = resolve(process.cwd(), 'uploads', 'banners');
  const target = resolve(uploadDir, fileName);
  if (!target.startsWith(uploadDir)) return;
  await unlink(target).catch(() => {});
}
