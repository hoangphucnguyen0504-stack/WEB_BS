'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { PlateCardItem } from './PlateCard';

export function HomePlateStrip({ plates }: { plates: PlateCardItem[] }) {
  const stripRef = useRef<HTMLUListElement>(null);
  const [edges, setEdges] = useState({ previous: false, next: false });

  function updateEdges(strip: HTMLUListElement) {
    const previous = strip.scrollLeft > 1;
    const next = strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 1;
    setEdges(current => current.previous === previous && current.next === next ? current : { previous, next });
  }

  useEffect(() => {
    const strip = stripRef.current;
    if (!strip) return;
    strip.scrollLeft = 0;
    updateEdges(strip);
    const observer = new ResizeObserver(() => updateEdges(strip));
    observer.observe(strip);
    return () => observer.disconnect();
  }, [plates]);

  function move(direction: -1 | 1) {
    const strip = stripRef.current;
    const first = strip?.children.item(0);
    const second = strip?.children.item(1);
    if (!strip || !first || !second) return;
    const step = second.getBoundingClientRect().left - first.getBoundingClientRect().left;
    strip.scrollBy({ left: step * direction });
  }

  return (
    <div className="homePlateStrip">
      <ul ref={stripRef} className="homeShelfGrid homePlateStripGrid" aria-label="Danh sách biển số đáng chú ý"
        onScroll={event => updateEdges(event.currentTarget)}>
        {plates.map(plate => (
          <li key={plate.id}>
            <Link href={`/plates/${encodeURIComponent(plate.slug)}`}>
              <strong>{plate.number}</strong>
              <span><b>{Number(plate.price).toLocaleString('vi-VN')} ₫</b>
                <small>{plate.vehicleType === 'CAR' ? 'Ô tô' : 'Xe máy'}</small></span>
            </Link>
          </li>
        ))}
      </ul>
      {(edges.previous || edges.next) && (
        <div className="homePlateStripControls">
          <button className="bannerCtrlBtn" type="button" aria-label="Biển số trước" disabled={!edges.previous} onClick={() => move(-1)}>
            <ChevronLeft size={18} aria-hidden="true" />
          </button>
          <button className="bannerCtrlBtn" type="button" aria-label="Biển số tiếp theo" disabled={!edges.next} onClick={() => move(1)}>
            <ChevronRight size={18} aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
