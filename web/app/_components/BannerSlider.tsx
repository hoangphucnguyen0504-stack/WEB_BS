'use client';
import { type CSSProperties, FocusEvent, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, ChevronLeft, ChevronRight, ImageOff, Pause, Play } from 'lucide-react';
import {
  type BannerPositionKey,
  type BannerSizePreset,
  resolveShelfBannerDimensions,
  type ShelfPlacement,
} from '../_lib/bannerConfig';

import { resolveBannerImageSrc } from '../_lib/bannerImage';

export type PublicBanner = {
  id: string;
  title: string;
  subtitle?: string | null;
  ctaLabel?: string | null;
  position?: string;
  homeShelfId?: string | null;
  shelfPlacement?: ShelfPlacement | null;
  sizePreset?: BannerSizePreset | null;
  width?: number | null;
  height?: number | null;
  imageUrl: string;
  mobileImageUrl?: string | null;
  linkUrl?: string | null;
  sortOrder?: number;
};

const POSITION_ARIA_LABELS: Record<BannerPositionKey, string> = {
  HOME_TOP: 'Banner chạy đầu trang chủ',
  HOME_BACKGROUND: 'Banner nền đầu trang chủ',
  HOME_MIDDLE: 'Banner ưu đãi trang chủ',
  HOME_SHELF: 'Banner gắn khối trang chủ',
  INVENTORY_TOP: 'Banner đầu trang kho biển số',
  SIDEBAR_PROMO: 'Banner giới thiệu dịch vụ',
};

export function BannerSlider({
  banners,
  position,
  shelfPlacement,
  autoPlay = true,
  intervalMs = 5000,
  viewportPreview,
  disableNavigation = false,
  className = '',
}: {
  banners: PublicBanner[];
  position: BannerPositionKey;
  shelfPlacement?: ShelfPlacement;
  autoPlay?: boolean;
  intervalMs?: number;
  viewportPreview?: 'desktop' | 'tablet' | 'mobile';
  disableNavigation?: boolean;
  className?: string;
}) {
  const [slide, setSlide] = useState<{ index: number; direction: -1 | 0 | 1 }>({ index: 0, direction: 0 });
  const [userPaused, setUserPaused] = useState(false);
  const [hoverPaused, setHoverPaused] = useState(false);
  const [focusPaused, setFocusPaused] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [failedSrcs, setFailedSrcs] = useState<Record<string, boolean>>({});

  const pageCount = banners.length;
  const showPair = (position === 'HOME_TOP' || position === 'HOME_SHELF' || position === 'INVENTORY_TOP') && pageCount > 1;
  const safeIndex = pageCount > 0 ? slide.index % pageCount : 0;

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const canAutoAdvance = pageCount > 1 && autoPlay && !reducedMotion;
  const isAutoAdvancing = canAutoAdvance && !userPaused && !hoverPaused && !focusPaused;

  useEffect(() => {
    if (!isAutoAdvancing) return;
    const ms = Math.min(15000, Math.max(2000, intervalMs || 5000));
    const timer = setInterval(() => {
      setSlide((cur) => ({ index: (cur.index + 1) % pageCount, direction: 1 }));
    }, ms);
    return () => clearInterval(timer);
  }, [pageCount, intervalMs, isAutoAdvancing]);

  if (pageCount === 0) return null;

  const current = banners[safeIndex];
  const isHeroBanner = position === 'HOME_TOP' || position === 'HOME_BACKGROUND';
  const visibleBanners = showPair ? [current, banners[(safeIndex + 1) % pageCount]] : [current];
  const direction = showPair && !reducedMotion ? slide.direction : 0;
  const railBanners = direction === 1
    ? [banners[(safeIndex - 1 + pageCount) % pageCount], ...visibleBanners]
    : direction === -1
      ? [...visibleBanners, banners[(safeIndex + 2) % pageCount]]
      : visibleBanners;
  const posClass =
    position === 'HOME_BACKGROUND'
      ? 'bannerPosHomeBackground'
      : position === 'HOME_TOP'
        ? 'bannerPosHomeTop'
        : position === 'HOME_SHELF'
          ? 'bannerPosHomeShelf'
          : position === 'INVENTORY_TOP'
            ? 'bannerPosInventory'
            : position === 'SIDEBAR_PROMO'
              ? 'bannerPosPromo'
              : 'bannerPosHomeMiddle';

  const activePlacement = shelfPlacement ?? current.shelfPlacement ?? 'ABOVE';
  const placementClass = position === 'HOME_SHELF' ? `bannerPlace-${activePlacement.toLowerCase()}` : '';
  const shelfDims =
    position === 'HOME_SHELF'
      ? resolveShelfBannerDimensions({
          placement: activePlacement,
          sizePreset: current.sizePreset,
          width: current.width,
          height: current.height,
        })
      : null;
  const shelfStyle: CSSProperties | undefined =
    shelfDims
      ? ({
          '--banner-shelf-h': `${shelfDims.height}px`,
          ...(shelfDims.width ? { '--banner-shelf-w': `${shelfDims.width}px` } : {}),
        } as CSSProperties)
      : undefined;

  const previewClass =
    viewportPreview === 'mobile'
      ? 'bannerViewportMobile'
      : viewportPreview === 'tablet'
        ? 'bannerViewportTablet'
        : '';
  const multiClass = pageCount > 1 ? 'bannerHasControls' : '';

  const move = (direction: -1 | 1) => {
    setSlide((cur) => ({ index: ((cur.index % pageCount) + direction + pageCount) % pageCount, direction }));
  };

  const handleBlurCapture = (e: FocusEvent<HTMLElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setFocusPaused(false);
    }
  };

  return (
    <section
      className={`bannerSliderWrap ${posClass} ${placementClass} ${previewClass} ${multiClass} ${className}`.trim()}
      style={shelfStyle}
      aria-label={POSITION_ARIA_LABELS[position]}
      aria-roledescription={pageCount > 1 ? 'carousel' : undefined}
      onMouseEnter={() => setHoverPaused(true)}
      onMouseLeave={() => setHoverPaused(false)}
      onFocusCapture={() => setFocusPaused(true)}
      onBlurCapture={handleBlurCapture}
    >
      <span className="srOnly" aria-live={isAutoAdvancing ? 'off' : 'polite'}>
        {pageCount > 1
          ? `Lượt ${safeIndex + 1} trên ${pageCount}: ${visibleBanners.map((banner) => banner.title).filter(Boolean).join(', ')}`
          : visibleBanners.map((banner) => banner.title).filter(Boolean).join(', ')}
      </span>

      <div className={showPair ? 'bannerSlideTrack bannerSlideTrackPair' : 'bannerSlideTrack'}>
        <div className="bannerSlideRailViewport">
        <div
          key={showPair ? safeIndex : 'single'}
          className={showPair ? 'bannerPairRail' : 'bannerSingleRail'}
          data-direction={direction || undefined}
          data-reduced-transition={showPair && reducedMotion && slide.direction !== 0 ? 'fade' : undefined}
        >
        {railBanners.map((banner, offset) => {
          const desktopSrc = resolveBannerImageSrc(banner.imageUrl);
          const mobileSrc = resolveBannerImageSrc(banner.mobileImageUrl || banner.imageUrl);
          const activeImgSrc = viewportPreview === 'mobile' ? mobileSrc : desktopSrc;
          const hasFailedImg = !activeImgSrc || Boolean(failedSrcs[`${banner.id}:${activeImgSrc}`]);
          const hasCopy = Boolean(banner.title?.trim() || banner.subtitle?.trim());
          const offscreen = direction === 1 ? offset === 0 : direction === -1 && offset === 2;

          return (
            <div className={hasCopy ? 'bannerSlideViewport bannerSlideHasCopy' : 'bannerSlideViewport'}
              key={`${banner.id}:${offset}`} inert={offscreen} aria-hidden={offscreen || undefined}>
              {!hasFailedImg ? (
                viewportPreview === 'mobile' ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={mobileSrc}
                    alt=""
                    className="bannerSlideImg"
                    loading={showPair || (isHeroBanner && safeIndex === 0 && offset === 0) ? 'eager' : 'lazy'}
                    onError={() => setFailedSrcs((prevMap) => ({ ...prevMap, [`${banner.id}:${mobileSrc}`]: true }))}
                  />
                ) : (
                  <picture>
                    {!viewportPreview && <source media="(max-width: 767px)" srcSet={mobileSrc} />}
                    <img
                      src={desktopSrc}
                      alt=""
                      className="bannerSlideImg"
                      loading={showPair || (isHeroBanner && safeIndex === 0 && offset === 0) ? 'eager' : 'lazy'}
                      fetchPriority={isHeroBanner && safeIndex === 0 && offset === 0 ? 'high' : undefined}
                      onError={() => setFailedSrcs((prevMap) => ({ ...prevMap, [`${banner.id}:${desktopSrc}`]: true }))}
                    />
                  </picture>
                )
              ) : (
                <div className="bannerSlideFallbackBg" aria-hidden="true">
                  <ImageOff size={24} />
                </div>
              )}

              {hasCopy && <div className="bannerSlideScrim" aria-hidden="true" />}

              {hasCopy && (
                <div className="bannerSlideOverlay">
                  <div className="bannerSlideCopy">
                    <span className="bannerSlideAccent" aria-hidden="true" />
                    {banner.title && <b className="bannerSlideTitle">{banner.title}</b>}
                    {banner.subtitle && <p className="bannerSlideSubtitle">{banner.subtitle}</p>}
                  </div>
                  {banner.ctaLabel && banner.linkUrl && (
                    <span className="bannerSlideCta" aria-hidden="true">
                      <span>{banner.ctaLabel}</span>
                      <ArrowRight size={15} />
                    </span>
                  )}
                </div>
              )}

              {banner.linkUrl && !disableNavigation && (
                <Link
                  href={banner.linkUrl}
                  className="bannerSlideLink"
                  aria-label={banner.ctaLabel || banner.title || 'Mở liên kết banner'}
                />
              )}
            </div>
          );
        })}
        </div>
        </div>

        {pageCount > 1 && (
          <div className="bannerSliderControls">
            <button type="button" className="bannerCtrlBtn" onClick={() => move(-1)} aria-label="Banner trước">
              <ChevronLeft size={18} aria-hidden="true" />
            </button>
            <button type="button" className="bannerCtrlBtn" onClick={() => move(1)} aria-label="Banner tiếp theo">
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      {pageCount > 1 && position !== 'HOME_TOP' && position !== 'HOME_SHELF' && position !== 'INVENTORY_TOP' && (
        <div className="bannerDotsRow" role="group" aria-label="Điều khiển slide banner">
          {banners.map((b, i) => (
            <button
              key={b.id}
              type="button"
              aria-current={i === safeIndex ? 'true' : undefined}
              aria-label={`Hiển thị lượt banner ${i + 1}${b.title ? `: ${b.title}` : ''}`}
              className={i === safeIndex ? 'bannerDotBtn bannerDotActive' : 'bannerDotBtn'}
              onClick={() => setSlide({ index: i, direction: 0 })}
            >
              <span className="bannerDotVisual" aria-hidden="true" />
            </button>
          ))}
          {canAutoAdvance && (
            <button
              type="button"
              className="bannerPauseBtn"
              onClick={() => setUserPaused((p) => !p)}
              aria-label={userPaused ? 'Tiếp tục chuyển banner tự động' : 'Tạm dừng chuyển banner tự động'}
              aria-pressed={userPaused}
            >
              {userPaused ? <Play size={14} aria-hidden="true" /> : <Pause size={14} aria-hidden="true" />}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
