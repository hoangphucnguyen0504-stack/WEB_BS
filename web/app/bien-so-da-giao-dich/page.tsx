import Link from 'next/link';
import { ArrowLeft, ArrowRight, BadgeCheck, MapPin, Search } from 'lucide-react';
import { SiteFooter, SiteHeader } from '../_components/SiteChrome';
import { SOLD_PLATES_PATH, SOLD_PLATES_TITLE, SoldPlateImage, plateVehicleLabel, type SoldPlateEntry } from '../_components/SoldPlateArticle';

const API = process.env.INTERNAL_API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api';

export const metadata = { title: SOLD_PLATES_TITLE, description: 'Xem thông tin và bài viết về các biển số đã giao dịch.' };

type ArchiveQuery = { q?: string; vehicleType?: string; page?: string };
type ArchiveResult = { items: SoldPlateEntry[]; total: number; pages: number };

export default async function SoldPlatesPage({ searchParams }: { searchParams: Promise<ArchiveQuery> }) {
  const input = await searchParams;
  const q = typeof input.q === 'string' ? input.q.trim().slice(0, 100) : '';
  const vehicleType = input.vehicleType === 'CAR' || input.vehicleType === 'MOTORBIKE' ? input.vehicleType : '';
  const requestedPage = Number(input.page);
  const page = Number.isInteger(requestedPage) && requestedPage > 0 ? Math.min(requestedPage, 100_000) : 1;
  const params = new URLSearchParams();
  if (q) params.set('q', q);
  if (vehicleType) params.set('vehicleType', vehicleType);
  const pageUrl = (nextPage: number) => {
    const next = new URLSearchParams(params);
    if (nextPage > 1) next.set('page', String(nextPage));
    return next.size ? `${SOLD_PLATES_PATH}?${next}` : SOLD_PLATES_PATH;
  };
  const response = await fetch(`${API}/sold-plates?${params}&page=${page}`, { cache: 'no-store' }).catch(() => null);
  const data: ArchiveResult | null = response?.ok ? await response.json() : null;

  return (
    <>
      <SiteHeader activeHref={SOLD_PLATES_PATH} />
      <main id="main-content" className="wrap soldArchive" tabIndex={-1}>
        <header className="soldArchiveHeading">
          <h1>{SOLD_PLATES_TITLE}</h1>
          <p>Tra cứu biển số và xem bài viết về các biển số đã giao dịch.</p>
        </header>
        <form action={SOLD_PLATES_PATH} role="search" aria-label="Tìm biển số đã giao dịch" className="soldFilters">
          <label>Tìm kiếm<input type="search" name="q" defaultValue={q} maxLength={100} placeholder="Nhập biển số hoặc tiêu đề" /></label>
          <label>Loại xe<select name="vehicleType" defaultValue={vehicleType}><option value="">Tất cả loại xe</option><option value="CAR">Ô tô</option><option value="MOTORBIKE">Xe máy</option></select></label>
          <button className="button" type="submit"><Search size={17} aria-hidden="true" /> Tìm kiếm</button>
          {(q || vehicleType) && <Link className="button outline" href={SOLD_PLATES_PATH}>Xóa bộ lọc</Link>}
        </form>
        {data ? (
          <>
            <p className="soldResults">{data.total} biển số</p>
            {data.items.length > 0 ? (
              <ul className="soldGrid">
                {data.items.map(entry => (
                  <li key={entry.plate.slug}>
                    <Link className="soldCard" href={`${SOLD_PLATES_PATH}/${encodeURIComponent(entry.plate.slug)}`}>
                      <SoldPlateImage plate={entry.plate} />
                      <div className="soldCardText">
                        <span className="soldBadge"><BadgeCheck size={15} aria-hidden="true" /> Đã giao dịch</span>
                        <h2>{entry.plate.number}</h2>
                        <p>{entry.title}</p>
                        <div className="soldCardMeta"><span><MapPin size={15} aria-hidden="true" />{entry.plate.province}</span><span>{plateVehicleLabel(entry.plate.vehicleType)}</span></div>
                        <span className="soldCardAction">Xem chi tiết <ArrowRight size={17} aria-hidden="true" /></span>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : <p className="soldEmpty">{q || vehicleType ? 'Không tìm thấy biển số phù hợp.' : page > data.pages ? 'Trang này không có kết quả.' : 'Chưa có bài viết về biển số đã giao dịch.'}</p>}
            {(data.pages > 1 || page > data.pages) && (
              <nav aria-label="Phân trang biển số đã giao dịch" className="soldPagination">
                {page > 1 && <Link className="button outline" href={pageUrl(Math.min(page - 1, data.pages))}><ArrowLeft size={16} aria-hidden="true" /> Trang trước</Link>}
                <span>Trang {page} / {data.pages}</span>
                {page < data.pages && <Link className="button outline" href={pageUrl(page + 1)}>Trang sau <ArrowRight size={16} aria-hidden="true" /></Link>}
              </nav>
            )}
          </>
        ) : <p className="soldEmpty" role="alert">Không tải được danh sách. <Link href={pageUrl(page)}>Thử lại</Link></p>}
      </main>
      <SiteFooter />
    </>
  );
}
