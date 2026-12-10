'use client';
import { FormEvent, useEffect, useState } from 'react';
import { AlertCircle, Sparkles } from 'lucide-react';
import { SiteFooter, SiteHeader } from '../_components/SiteChrome';
import { BannerSlider, PublicBanner } from '../_components/BannerSlider';
import { parseSliderConfig, SliderConfig } from '../_lib/bannerConfig';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api';

type FengShuiResult = {
  plate: string;
  totalSum: number;
  knots: number;
  yinYang: { even: number; odd: number; summary: string };
  dominantElement: { code: string; name: string };
  referenceScore: number;
  digitMeanings: { digit: string; title: string; element: string; weight: number; description: string }[];
  pairMeanings: { title: string; weight: number; description: string }[];
  compatibility?: { birthYear: number; userElement: string; plateElement: string; status: string; note: string };
  disclaimer: string;
};

export default function FengShuiPage() {
  const [plate, setPlate] = useState('51K-888.88');
  const [birthYear, setBirthYear] = useState('');
  const [result, setResult] = useState<FengShuiResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [promoBanners, setPromoBanners] = useState<PublicBanner[]>([]);
  const [sliderConfig, setSliderConfig] = useState<SliderConfig>({ autoPlay: true, intervalMs: 5000 });

  useEffect(() => {
    void Promise.allSettled([
      fetch(`${API}/banners?position=SIDEBAR_PROMO`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : [])),
      fetch(`${API}/public/settings`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : {})),
    ]).then(([bRes, stRes]) => {
      if (bRes.status === 'fulfilled' && Array.isArray(bRes.value)) setPromoBanners(bRes.value);
      if (stRes.status === 'fulfilled' && stRes.value && typeof stRes.value === 'object') {
        setSliderConfig(parseSliderConfig(stRes.value as Record<string, string>));
      }
    });
  }, []);

  async function onAnalyze(e: FormEvent) {
    e.preventDefault();
    if (!plate.trim()) return;
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams({ plate: plate.trim() });
      if (birthYear.trim()) qs.set('birthYear', birthYear.trim());
      const res = await fetch(`${API}/feng-shui/analyze?${qs}`);
      if (!res.ok) throw new Error('Không phân tích được biển số này.');
      setResult(await res.json());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Có lỗi xảy ra.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <SiteHeader />
      <main id="main-content" tabIndex={-1}>
        <section className="wrap pageSection">
          <div className="eyebrow">
            <span /> TRA CỨU PHONG THỦY THAM KHẢO
          </div>
          <h1>
            Phân tích <em>ý nghĩa dãy số</em>
          </h1>
          <p className="pageLead">
            Tra cứu tổng số nút, cân bằng Âm Dương, ngũ hành và ý nghĩa cặp số theo quan niệm dân gian.
          </p>

          <form onSubmit={onAnalyze} className="surfaceCard" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: '12px', marginBottom: '28px' }}>
            <label className="fieldGroup" style={{ flex: '1 1 240px' }}>
              <span>Biển số cần tra cứu</span>
              <input
                className="fieldControl"
                value={plate}
                onChange={(e) => setPlate(e.target.value)}
                placeholder="VD: 51K-888.88"
                required
              />
            </label>
            <label className="fieldGroup" style={{ flex: '0 1 240px' }}>
              <span>Năm sinh (tùy chọn)</span>
              <input
                className="fieldControl"
                value={birthYear}
                onChange={(e) => setBirthYear(e.target.value)}
                type="number"
                min={1940}
                max={2030}
                placeholder="VD: 1990"
              />
            </label>
            <button className="button crimson" type="submit" disabled={loading}>
              <Sparkles size={16} aria-hidden="true" />
              <span>{loading ? 'Đang phân tích…' : 'Xem phân tích'}</span>
            </button>
          </form>

          {error && <p className="alertError" role="alert">{error}</p>}

          {result && (
            <div style={{ display: 'grid', gap: '20px' }}>
              <div className="autoGrid">
                <div className="surfaceCard">
                  <small>Tổng số nút</small>
                  <b className="statNum">{result.knots} nút</b>
                  <small>Tổng các chữ số: {result.totalSum}</small>
                </div>
                <div className="surfaceCard">
                  <small>Ngũ hành chủ đạo</small>
                  <b className="statNum">Mệnh {result.dominantElement.name}</b>
                </div>
                <div className="surfaceCard">
                  <small>Âm Dương</small>
                  <b className="statNum">{result.yinYang.summary}</b>
                  <small>{result.yinYang.even} chẵn · {result.yinYang.odd} lẻ</small>
                </div>
                <div className="surfaceCard">
                  <small>Điểm tham khảo</small>
                  <b className="statNum statGold">{result.referenceScore} / 10</b>
                </div>
              </div>

              {result.compatibility && (
                <div className={result.compatibility.status === 'TƯƠNG HỢP' ? 'alertSuccess' : 'surfaceMuted'}>
                  <b>
                    Tương hợp năm sinh {result.compatibility.birthYear} ({result.compatibility.userElement}): {result.compatibility.status}
                  </b>
                  <p style={{ margin: '6px 0 0' }}>{result.compatibility.note}</p>
                </div>
              )}

              {result.pairMeanings.length > 0 && (
                <div className="surfaceCard">
                  <h2 style={{ fontSize: '20px', marginBottom: '12px' }}>Cặp số nổi bật</h2>
                  <div style={{ display: 'grid', gap: '10px' }}>
                    {result.pairMeanings.map((pm) => (
                      <div key={pm.title} className="surfaceMuted">
                        <b>{pm.title}</b>
                        <p style={{ margin: '4px 0 0' }}>{pm.description}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="surfaceCard">
                <h2 style={{ fontSize: '20px', marginBottom: '12px' }}>Ý nghĩa từng con số</h2>
                <div className="autoGrid">
                  {result.digitMeanings.map((dm) => (
                    <div key={dm.digit} className="surfaceMuted">
                      <b>{dm.title}</b> <small>({dm.element})</small>
                      <p style={{ margin: '6px 0 0', fontSize: '13.5px' }}>{dm.description}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="legalNote">
                <AlertCircle size={18} aria-hidden="true" />
                <span>{result.disclaimer}</span>
              </div>
            </div>
          )}

          {promoBanners.length > 0 && (
            <div style={{ marginTop: '28px' }}>
              <BannerSlider
                banners={promoBanners}
                position="SIDEBAR_PROMO"
                autoPlay={sliderConfig.autoPlay}
                intervalMs={sliderConfig.intervalMs}
              />
            </div>
          )}
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
