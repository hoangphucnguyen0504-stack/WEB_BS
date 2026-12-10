import { BadgeCheck, CalendarDays, MapPin } from 'lucide-react';
import { resolveBannerImageSrc } from '../_lib/bannerImage';

export const SOLD_PLATES_PATH = '/bien-so-da-giao-dich';
export const SOLD_PLATES_TITLE = 'Biển số đã giao dịch';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api';

export type SoldPlate = {
  slug: string;
  number: string;
  province: string;
  vehicleType: string;
};

export type SoldPlateEntry = {
  title: string;
  publishedAt: string | null;
  plate: SoldPlate;
};

export function plateVehicleLabel(vehicleType: string) {
  return vehicleType === 'MOTORBIKE' ? 'Xe máy' : vehicleType === 'CAR' ? 'Ô tô' : vehicleType;
}

export function SoldPlateImage({ plate, eager = false }: { plate: SoldPlate; eager?: boolean }) {
  return (
    <div className="soldPlateImage">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`${API}/plates/${encodeURIComponent(plate.slug)}/image.svg`} alt={`Biển số ${plate.number}`} loading={eager ? 'eager' : 'lazy'} />
    </div>
  );
}

export function SoldPlateArticle({ article, preview = false }: { article: SoldPlateEntry & { content: string }; preview?: boolean }) {
  const { plate, title, publishedAt, content } = article;
  const Heading = preview ? 'h2' : 'h1';
  const richHtml = content.replace(/\bsrc="(\/api\/[^"]+)"/g, (_, url: string) => `src="${resolveBannerImageSrc(url)}"`);
  return (
    <article className="soldArticle">
      <header className="soldArticleHeader">
        <SoldPlateImage plate={plate} eager />
        <div>
          <span className="soldBadge"><BadgeCheck size={16} aria-hidden="true" /> Đã giao dịch</span>
          <Heading>{title}</Heading>
          <dl className="soldArticleFacts">
            <div><dt>Biển số</dt><dd>{plate.number}</dd></div>
            <div><dt>Loại xe</dt><dd>{plateVehicleLabel(plate.vehicleType)}</dd></div>
            <div><dt>Tỉnh / Thành phố</dt><dd><MapPin size={15} aria-hidden="true" />{plate.province}</dd></div>
          </dl>
          {publishedAt && <p className="soldArticleDate"><CalendarDays size={16} aria-hidden="true" /> <time dateTime={publishedAt}>{new Date(publishedAt).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}</time></p>}
        </div>
      </header>
      <div className="newsRichBody soldArticleBody" dangerouslySetInnerHTML={{ __html: richHtml }} />
    </article>
  );
}
