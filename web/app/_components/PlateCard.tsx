'use client';
import { useState } from 'react';
import Link from 'next/link';
import { Check, Crown, Heart, MapPin, ShoppingBag } from 'lucide-react';
import { useCart } from './CartProvider';

export type PlateCardItem = {
  id: string;
  slug: string;
  number: string;
  province: string;
  vehicleType: string;
  price: string | number;
  originalPrice?: string | number | null;
  status?: string;
  vip?: boolean;
  categories?: { category: { name: string } }[];
};

export function PlateCard({
  plate,
  index,
  layout = 'grid',
  variant = 'default',
  discountBesidePrice = false,
  isFavorite,
  isCompared,
  onToggleFavorite,
  onToggleCompare,
}: {
  plate: PlateCardItem;
  index: number;
  layout?: 'grid' | 'list';
  variant?: 'default' | 'compact';
  discountBesidePrice?: boolean;
  isFavorite: boolean;
  isCompared: boolean;
  onToggleFavorite: (plate: PlateCardItem) => void;
  onToggleCompare: (slug: string) => void;
}) {
  const { hasPlate, addPlate } = useCart();
  const [addingCart, setAddingCart] = useState(false);
  const inCart = hasPlate(plate.slug);
  const canCart = plate.status !== 'SOLD' && plate.status !== 'HIDDEN';

  async function handleCart() {
    if (addingCart) return;
    setAddingCart(true);
    try {
      await addPlate({
        slug: plate.slug,
        number: plate.number,
        price: plate.price,
        status: plate.status,
      });
    } finally {
      setAddingCart(false);
    }
  }

  const discount =
    plate.originalPrice && Number(plate.originalPrice) > Number(plate.price)
      ? Math.round((1 - Number(plate.price) / Number(plate.originalPrice)) * 100)
      : 0;

  const tagLabel = plate.categories?.[0]?.category.name ?? (plate.vip ? 'VIP TUYỂN CHỌN' : 'TUYỂN CHỌN');
  const detailHref = `/plates/${encodeURIComponent(plate.slug)}`;

  if (variant === 'compact' && layout === 'grid') {
    return (
      <article className="plateCard plateCardCompact">
        <div className="plateCompactTop">
          <span className={plate.vip ? 'plateCompactTag plateCompactTagVip' : 'plateCompactTag'}>
            {plate.vip && <Crown size={11} aria-hidden="true" />}
            <span>{tagLabel}</span>
          </span>
          <button
            type="button"
            className={isFavorite ? 'plateCompactHeart plateCompactHeartActive' : 'plateCompactHeart'}
            onClick={() => onToggleFavorite(plate)}
            aria-label={isFavorite ? `Bỏ ${plate.number} khỏi yêu thích` : `Lưu ${plate.number} vào yêu thích`}
            aria-pressed={isFavorite}
          >
            <Heart size={16} fill={isFavorite ? 'currentColor' : 'none'} aria-hidden="true" />
          </button>
        </div>

        <Link href={detailHref} className="plateCompactNumberFrame" aria-label={`Xem biển số ${plate.number}`}>
          <span className="plateCompactNumber">{plate.number}</span>
        </Link>

        <div className="plateCompactMeta">
          <span className="placeLocation">
            <MapPin size={13} aria-hidden="true" />
            <span>{plate.province}</span>
          </span>
          <span className="plateCompactMetaRight">
            <span className="vehicleBadge">{plate.vehicleType === 'CAR' ? 'Ô tô' : 'Xe máy'}</span>
          </span>
        </div>

        <div className="plateCompactFoot">
          <div className="plateCompactPriceRow">
            <b>{Number(plate.price).toLocaleString('vi-VN')} ₫</b>
            {discount > 0 && <span className="discountBadge">-{discount}%</span>}
            {discount > 0 && plate.originalPrice && (
              <span className="oldPrice">{Number(plate.originalPrice).toLocaleString('vi-VN')} ₫</span>
            )}
          </div>
          <div className="plateCompactActions">
            {canCart &&
              (inCart ? (
                <Link
                  href="/cart"
                  className="cartCardBtn cartCardBtnAdded"
                  aria-label={`Biển số ${plate.number} đã có trong giỏ hàng, xem giỏ hàng`}
                >
                  <Check size={14} aria-hidden="true" />
                  <span>Trong giỏ</span>
                </Link>
              ) : (
                <button
                  type="button"
                  className="cartCardBtn"
                  disabled={addingCart}
                  onClick={() => void handleCart()}
                  aria-label={`Thêm biển số ${plate.number} vào giỏ hàng`}
                >
                  <ShoppingBag size={14} aria-hidden="true" />
                  <span>{addingCart ? 'Đang thêm…' : 'Thêm giỏ'}</span>
                </button>
              ))}
            <button
              type="button"
              className="compareToggle"
              aria-pressed={isCompared}
              aria-label={isCompared ? `Bỏ so sánh ${plate.number}` : `So sánh ${plate.number}`}
              onClick={() => onToggleCompare(plate.slug)}
            >
              {isCompared ? 'Đã chọn' : 'So sánh'}
            </button>
          </div>
        </div>
      </article>
    );
  }

  return (
    <article className={layout === 'list' ? 'plateCard plateCardList' : 'plateCard'}>
      <div className={`cardVisual tone${index % 3}`}>
        <span className={plate.vip ? 'cardTag cardTagVip' : 'cardTag'}>
          {plate.vip && <Crown size={12} aria-hidden="true" />}
          <span>{tagLabel}</span>
        </span>

        <button
          type="button"
          className={isFavorite ? 'heart heartActive' : 'heart'}
          onClick={() => onToggleFavorite(plate)}
          aria-label={isFavorite ? `Bỏ ${plate.number} khỏi yêu thích` : `Lưu ${plate.number} vào yêu thích`}
          aria-pressed={isFavorite}
        >
          <Heart size={18} fill={isFavorite ? 'currentColor' : 'none'} aria-hidden="true" />
        </button>

        <Link href={detailHref} className="miniPlate" aria-label={`Xem biển số ${plate.number}`}>
          <div className="miniBrand">VIỆT NAM</div>
          <div className="miniNumber">{plate.number}</div>
          <div className="miniFoot">BIỂN SỐ ĐẸP</div>
        </Link>
      </div>

      <div className="cardInfo">
        <div className="place">
          <span className="placeLocation">
            <MapPin size={14} aria-hidden="true" />
            <span>{plate.province}</span>
          </span>
          <span className="vehicleBadge">{plate.vehicleType === 'CAR' ? 'Ô tô' : 'Xe máy'}</span>
        </div>

        <div className="cardNumberRow">
          <div className="cardNumber">{plate.number}</div>
          {!discountBesidePrice && discount > 0 && (
            <div className="cardNumberBadges">
              <span className="discountBadge">-{discount}%</span>
            </div>
          )}
        </div>

        <div className="priceLine">
          <div>
            <small>Giá niêm yết</small>
            <b>
              {Number(plate.price).toLocaleString('vi-VN')} ₫
              {discountBesidePrice && discount > 0 && (
                <span className="discountBadge">-{discount}%</span>
              )}
            </b>
            {discount > 0 && plate.originalPrice && (
              <span className="oldPrice">{Number(plate.originalPrice).toLocaleString('vi-VN')} ₫</span>
            )}
          </div>
          <div className="cardActions">
            {canCart &&
              (inCart ? (
                <Link
                  href="/cart"
                  className="cartCardBtn cartCardBtnAdded"
                  aria-label={`Biển số ${plate.number} đã có trong giỏ hàng, xem giỏ hàng`}
                >
                  <Check size={15} aria-hidden="true" />
                  <span>Trong giỏ</span>
                </Link>
              ) : (
                <button
                  type="button"
                  className="cartCardBtn"
                  disabled={addingCart}
                  onClick={() => void handleCart()}
                  aria-label={`Thêm biển số ${plate.number} vào giỏ hàng`}
                >
                  <ShoppingBag size={15} aria-hidden="true" />
                  <span>{addingCart ? 'Đang thêm…' : 'Thêm giỏ'}</span>
                </button>
              ))}
            <button
              type="button"
              className="compareToggle"
              aria-pressed={isCompared}
              aria-label={isCompared ? `Bỏ so sánh ${plate.number}` : `So sánh ${plate.number}`}
              onClick={() => onToggleCompare(plate.slug)}
            >
              {isCompared ? 'Đã chọn' : 'So sánh'}
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}
