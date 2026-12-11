'use client';
import { useEffect, useId, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { ArrowRight, Check, Copy, Heart, Phone, Share2, ShoppingBag, Sparkles } from 'lucide-react';
import { useCart } from '../../_components/CartProvider';
import { optionalAuthFetch } from '../../_lib/apiFetch';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api';

export function PlateDescription({ description }: { description: string }) {
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const canExpand = description.length > 420 || description.split('\n').length > 7;
  const excerpt = description.split('\n').slice(0, 7).join('\n');
  const preview = excerpt.length > 420 ? excerpt.slice(0, 420).replace(/\s+\S*$/, '') : excerpt;

  return (
    <section className="plateDescription" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>Thông tin chi tiết</h2>
      <p id={id}>{canExpand && !expanded ? `${preview.trimEnd()}…` : description}</p>
      {canExpand && (
        <button type="button" className="button outline" aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded(!expanded)}>
          {expanded ? 'Thu gọn' : 'Xem tất cả'}
        </button>
      )}
    </section>
  );
}

type FengShuiSummary = {
  knots: number;
  dominantElement: { name: string };
  yinYang: { summary: string };
  referenceScore: number;
  disclaimer: string;
};

export function PlateImageViewer({ slug, number }: { slug: string; number: string }) {
  const [format, setFormat] = useState<'svg' | 'webp'>('svg');
  const [layout, setLayout] = useState<'AUTO' | 'LONG' | 'SQUARE'>('AUTO');

  const src = `${API}/plates/${encodeURIComponent(slug)}/image.${format}?layout=${layout}`;

  return (
    <div className="detailArtWrap">
      <Image
        className="generatedPlate"
        src={src}
        alt={`Ảnh minh họa biển số ${number}`}
        width={1200}
        height={560}
        unoptimized
      />
      <div className="detailArtTabs">
        <button
          type="button"
          aria-pressed={layout === 'LONG'}
          onClick={() => setLayout('LONG')}
          className={layout === 'LONG' ? 'detailTabBtn detailTabBtnActive' : 'detailTabBtn'}
        >
          Khung dài
        </button>
        <button
          type="button"
          aria-pressed={layout === 'SQUARE'}
          onClick={() => setLayout('SQUARE')}
          className={layout === 'SQUARE' ? 'detailTabBtn detailTabBtnActive' : 'detailTabBtn'}
        >
          Khung vuông
        </button>
        <button
          type="button"
          onClick={() => setFormat(format === 'svg' ? 'webp' : 'svg')}
          className="detailTabBtn"
        >
          Định dạng: {format.toUpperCase()}
        </button>
      </div>
    </div>
  );
}

export function PlateActionBar({
  slug,
  number,
  price,
  status,
  hotline,
  consultationHref,
}: {
  slug: string;
  number: string;
  price: string | number;
  status?: string;
  hotline: string;
  consultationHref?: string;
}) {
  const { hasPlate, addPlate } = useCart();
  const [copied, setCopied] = useState(false);
  const [fav, setFav] = useState(false);
  const [addingCart, setAddingCart] = useState(false);
  const [toast, setToast] = useState('');
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inCart = hasPlate(slug);
  const canCart = !status || status === 'AVAILABLE';
  const hotlineNumber = hotline.replace(/[\s().-]/g, '');

  useEffect(() => {
    try {
      const localFavs = JSON.parse(localStorage.getItem('kbs_favorites') || '[]') as string[];
      if (Array.isArray(localFavs) && localFavs.includes(slug)) setFav(true);
    } catch {
      // ignore
    }
    return () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, [slug]);

  const notify = (text: string) => {
    setToast(text);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 2800);
  };

  async function copyNumber() {
    try {
      await navigator.clipboard.writeText(number);
      setCopied(true);
      notify(`Đã sao chép biển số ${number}.`);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      notify('Không thể sao chép tự động.');
    }
  }

  async function shareUrl() {
    const url = window.location.href;
    if (navigator.share) {
      await navigator.share({ title: `Biển số ${number}`, url }).catch(() => {});
    } else {
      await navigator.clipboard.writeText(url).catch(() => {});
      notify('Đã sao chép đường dẫn biển số.');
    }
  }

  async function toggleFav() {
    const next = !fav;
    setFav(next);
    try {
      const arr = new Set<string>(JSON.parse(localStorage.getItem('kbs_favorites') || '[]'));
      if (next) arr.add(slug);
      else arr.delete(slug);
      localStorage.setItem('kbs_favorites', JSON.stringify([...arr]));
    } catch {
      // ignore
    }
    notify(next ? `Đã lưu ${number} vào yêu thích.` : `Đã bỏ ${number} khỏi yêu thích.`);
    await optionalAuthFetch(`/account/favorites/${slug}`, { method: next ? 'POST' : 'DELETE' }).catch(() => {});
  }

  async function handleAddCart() {
    if (addingCart) return;
    setAddingCart(true);
    try {
      await addPlate({ slug, number, price, status });
    } finally {
      setAddingCart(false);
    }
  }

  return (
    <>
      <div className="detailActionsRow">
        {canCart &&
          (inCart ? (
            <Link className="button gold" href="/cart">
              <Check size={16} aria-hidden="true" />
              <span>Đã trong giỏ · Xem giỏ hàng</span>
              <ArrowRight size={15} aria-hidden="true" />
            </Link>
          ) : (
            <button type="button" className="button gold" disabled={addingCart} onClick={() => void handleAddCart()}>
              <ShoppingBag size={16} aria-hidden="true" />
              <span>{addingCart ? 'Đang thêm…' : 'Thêm vào giỏ hàng'}</span>
            </button>
          ))}
        <Link className="button crimson" href={consultationHref || `/lien-he?plate=${encodeURIComponent(number)}`}>
          <span>Gửi yêu cầu tư vấn</span>
          <ArrowRight size={16} aria-hidden="true" />
        </Link>
        {/^[+]?[0-9]{8,15}$/.test(hotlineNumber) && (
          <a className="button navy" href={`tel:${hotlineNumber}`}>
            <Phone size={15} aria-hidden="true" />
            <span>Gọi {hotline}</span>
          </a>
        )}
        <button type="button" className="button outline" onClick={() => void toggleFav()} aria-pressed={fav}>
          <Heart size={16} fill={fav ? 'currentColor' : 'none'} aria-hidden="true" />
          <span>{fav ? 'Đã yêu thích' : 'Yêu thích'}</span>
        </button>
        <button type="button" className="button outline" onClick={() => void copyNumber()}>
          {copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
          <span>{copied ? 'Đã chép' : 'Sao chép số'}</span>
        </button>
        <button type="button" className="button outline" onClick={() => void shareUrl()} aria-label="Chia sẻ đường dẫn">
          <Share2 size={16} aria-hidden="true" />
          <span>Chia sẻ</span>
        </button>
      </div>
      <p className="detailCartHint">
        Lưu ý: Thêm vào giỏ hàng chỉ giúp bạn lưu chọn và theo dõi giá/trạng thái; biển số chỉ được giữ chỗ sau khi hồ sơ pháp lý được xác minh.
      </p>
      {toast && (
        <div className="toastBanner" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </>
  );
}

export function PlateFengShuiCard({ number }: { number: string }) {
  const [fs, setFs] = useState<FengShuiSummary | null>(null);

  useEffect(() => {
    fetch(`${API}/feng-shui/analyze?plate=${encodeURIComponent(number)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => data && setFs(data))
      .catch(() => {});
  }, [number]);

  if (!fs) return null;

  return (
    <div className="surfaceMuted" style={{ marginTop: '20px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
        <b style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
          <Sparkles size={16} aria-hidden="true" />
          <span>Thông tin phong thủy tham khảo</span>
        </b>
        <Link className="textLink" href="/phong-thuy">
          <span>Tra cứu theo năm sinh</span>
          <ArrowRight size={14} aria-hidden="true" />
        </Link>
      </div>
      <div className="detailFacts" style={{ margin: '10px 0' }}>
        <div>
          <small>Tổng số nút</small>
          <b>{fs.knots} nút</b>
        </div>
        <div>
          <small>Ngũ hành chủ đạo</small>
          <b>Mệnh {fs.dominantElement.name}</b>
        </div>
        <div>
          <small>Cân bằng Âm Dương</small>
          <b>{fs.yinYang.summary}</b>
        </div>
        <div>
          <small>Điểm tham khảo</small>
          <b>{fs.referenceScore} / 10</b>
        </div>
      </div>
      <small>{fs.disclaimer}</small>
    </div>
  );
}

