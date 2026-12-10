'use client';

import { type CSSProperties, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import type { PlateCardItem } from './PlateCard';
import { BannerSlider, type PublicBanner } from './BannerSlider';
import { resolveShelfBannerDimensions, type ShelfPlacement, type SliderConfig } from '../_lib/bannerConfig';
import { shelfQuery, type NormalizedHomeShelf } from '../_lib/homeShelves';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api';

function sortSlotBanners(list: PublicBanner[]): PublicBanner[] {
  return [...list].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
}

function shelfTextColor(background: string) {
  const [red, green, blue] = [1, 3, 5].map(offset => {
    const channel = Number.parseInt(background.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  return luminance > 0.179 ? '#000000' : '#ffffff';
}

export function ShelfBannerSlots({
  shelf,
  theme,
  banners = [],
  sliderConfig = { autoPlay: true, intervalMs: 5000 },
  viewportPreview,
  disableNavigation = false,
  children,
}: {
  shelf: NormalizedHomeShelf;
  theme: string;
  banners?: PublicBanner[];
  sliderConfig?: SliderConfig;
  viewportPreview?: 'desktop' | 'tablet' | 'mobile';
  disableNavigation?: boolean;
  children: React.ReactNode;
}) {
  const matched = banners.filter((b) => b.position === 'HOME_SHELF' && b.homeShelfId === shelf.id);
  const byPlace = (place: ShelfPlacement) => sortSlotBanners(matched.filter((b) => (b.shelfPlacement ?? 'ABOVE') === place));

  const above = byPlace('ABOVE');
  const below = byPlace('BELOW');
  const left = byPlace('LEFT');
  const right = byPlace('RIGHT');
  const inside = byPlace('INSIDE');
  const query = shelfQuery(shelf);
  const { backgroundColor, backgroundDirection, columns } = shelf;
  const gradientDirections = {
    'left-to-right': 'to right',
    'right-to-left': 'to left',
    'top-to-bottom': 'to bottom',
    'bottom-to-top': 'to top',
  };
  const backgroundImage = backgroundDirection
    ? `linear-gradient(${gradientDirections[backgroundDirection]}, transparent, rgb(0 0 0 / 75%))`
    : undefined;
  const shelfStyle: CSSProperties = {
    ...(backgroundColor ? { backgroundColor, backgroundImage, color: shelfTextColor(backgroundColor) } : {}),
    ...(columns ? { '--home-shelf-columns': columns, '--home-shelf-mobile-columns': Math.min(columns, 2) } : {}),
  };

  const hasSide = left.length > 0 || right.length > 0;
  const sideModeClass =
    left.length > 0 && right.length > 0
      ? 'homeShelfMainRow-both'
      : left.length > 0
        ? 'homeShelfMainRow-left'
        : 'homeShelfMainRow-right';
  const leftDims = left.length > 0 ? resolveShelfBannerDimensions({ placement: 'LEFT', sizePreset: left[0].sizePreset, width: left[0].width, height: left[0].height }) : null;
  const rightDims = right.length > 0 ? resolveShelfBannerDimensions({ placement: 'RIGHT', sizePreset: right[0].sizePreset, width: right[0].width, height: right[0].height }) : null;
  const rowStyle: CSSProperties | undefined = hasSide
    ? ({
        ...(leftDims?.width ? { '--shelf-left-w': `${leftDims.width}px` } : {}),
        ...(rightDims?.width ? { '--shelf-right-w': `${rightDims.width}px` } : {}),
      } as CSSProperties)
    : undefined;

  return (
    <section className={`homeShelf homeShelf-${theme}${backgroundColor ? ' homeShelfCustomBackground' : ''}${columns ? ' homeShelfCustomColumns' : ''}`}
      style={shelfStyle}>
      {above.length > 0 && (
        <div className="homeShelfSlotAbove">
          <BannerSlider
            banners={above}
            position="HOME_SHELF"
            shelfPlacement="ABOVE"
            autoPlay={sliderConfig.autoPlay}
            intervalMs={sliderConfig.intervalMs}
            viewportPreview={viewportPreview}
            disableNavigation={disableNavigation}
          />
        </div>
      )}

      <div className="homeShelfHead">
        <h2>{shelf.title}</h2>
        <Link href={disableNavigation ? '#preview' : query ? `/plates?${query}` : '/plates'} aria-label={`Xem tất cả ${shelf.title}`}>
          <span>Xem tất cả</span>
          <ArrowRight size={14} aria-hidden="true" />
        </Link>
      </div>

      {inside.length > 0 && (
        <div className="homeShelfSlotInside">
          <BannerSlider
            banners={inside}
            position="HOME_SHELF"
            shelfPlacement="INSIDE"
            autoPlay={sliderConfig.autoPlay}
            intervalMs={sliderConfig.intervalMs}
            viewportPreview={viewportPreview}
            disableNavigation={disableNavigation}
          />
        </div>
      )}

      {hasSide ? (
        <div className={`homeShelfMainRow ${sideModeClass}`} style={rowStyle}>
          {left.length > 0 && (
            <aside className="homeShelfSlotSide homeShelfSlotLeft" aria-label={`Banner bên trái ${shelf.title}`}>
              <BannerSlider
                banners={left}
                position="HOME_SHELF"
                shelfPlacement="LEFT"
                autoPlay={sliderConfig.autoPlay}
                intervalMs={sliderConfig.intervalMs}
                viewportPreview={viewportPreview}
                disableNavigation={disableNavigation}
              />
            </aside>
          )}
          <div className="homeShelfMainCenter">{children}</div>
          {right.length > 0 && (
            <aside className="homeShelfSlotSide homeShelfSlotRight" aria-label={`Banner bên phải ${shelf.title}`}>
              <BannerSlider
                banners={right}
                position="HOME_SHELF"
                shelfPlacement="RIGHT"
                autoPlay={sliderConfig.autoPlay}
                intervalMs={sliderConfig.intervalMs}
                viewportPreview={viewportPreview}
                disableNavigation={disableNavigation}
              />
            </aside>
          )}
        </div>
      ) : (
        children
      )}

      {below.length > 0 && (
        <div className="homeShelfSlotBelow">
          <BannerSlider
            banners={below}
            position="HOME_SHELF"
            shelfPlacement="BELOW"
            autoPlay={sliderConfig.autoPlay}
            intervalMs={sliderConfig.intervalMs}
            viewportPreview={viewportPreview}
            disableNavigation={disableNavigation}
          />
        </div>
      )}
    </section>
  );
}

export function HomePlateShelves({
  shelves,
  banners = [],
  sliderConfig = { autoPlay: true, intervalMs: 5000 },
}: {
  shelves: NormalizedHomeShelf[];
  banners?: PublicBanner[];
  sliderConfig?: SliderConfig;
}) {
  const [results, setResults] = useState<Record<string, PlateCardItem[] | null>>({});

  useEffect(() => {
    const controller = new AbortController();
    for (const query of new Set(shelves.map(shelfQuery))) {
      fetch(`${API}/plates?${query}&limit=12`, { signal: controller.signal, cache: 'no-store' })
        .then(async response => {
          if (!response.ok) throw new Error();
          const data: { items: PlateCardItem[] } = await response.json();
          setResults(previous => ({ ...previous, [query]: data.items }));
        })
        .catch(() => {
          if (!controller.signal.aborted) setResults(previous => ({ ...previous, [query]: null }));
        });
    }
    return () => controller.abort();
  }, [shelves]);

  if (!shelves.length) return null;

  return (
    <div className="wrap homeShelves">
      {shelves.map((shelf) => {
        const { id, filter } = shelf;
        const query = shelfQuery(shelf);
        const theme = filter === 'vip' ? 'ruby' : filter === 'motorbike' ? 'navy' : 'wine';
        const items = results[query];
        return (
          <ShelfBannerSlots
            key={id}
            shelf={shelf}
            theme={theme}
            banners={banners}
            sliderConfig={sliderConfig}
          >
            {items === undefined ? <p role="status">Đang tải biển số…</p>
              : items === null ? <p role="alert">Không tải được nhóm biển số này.</p>
              : !items.length ? <p>Hiện chưa có biển số trong nhóm này.</p>
              : (
                <ul className="homeShelfGrid">
                   {items.map(plate => {
                     const price = Number(plate.price);
                     const priceSize = price < 100_000_000 ? 'short' : price < 1_000_000_000 ? 'medium' : undefined;
                     return (
                       <li key={plate.id}>
                         <Link href={`/plates/${encodeURIComponent(plate.slug)}`}>
                           <strong>{plate.number}</strong>
                           <span>
                             <b data-price-size={priceSize}>{price.toLocaleString('vi-VN')} ₫</b>
                             <small>{plate.vehicleType === 'CAR' ? 'Ô tô' : 'Xe máy'}</small>
                           </span>
                         </Link>
                       </li>
                     );
                   })}
                </ul>
              )}
          </ShelfBannerSlots>
        );
      })}
    </div>
  );
}
