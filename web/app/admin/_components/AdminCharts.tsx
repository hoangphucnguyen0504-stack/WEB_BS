'use client';
import { useEffect, useState } from 'react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, Legend } from 'recharts';

const CHART_PALETTE = [
  'var(--adm-accent)',
  'var(--adm-gold)',
  'var(--adm-ink)',
  'var(--adm-muted)',
];

export function AdminCharts({
  byProvince,
  byVehicle,
}: {
  byProvince: { name: string; count: number }[];
  byVehicle: { name: string; count: number }[];
}) {
  const [reducedMotion, setReducedMotion] = useState(true);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return (
    <div className="adminChartsGrid">
      <div className="adminPanel">
        <h2>Phân bố theo tỉnh thành</h2>
        {byProvince.length === 0 ? (
          <p className="emptyAdmin">Chưa có dữ liệu phân bố theo tỉnh thành.</p>
        ) : (
          <div className="adminChartBox">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={byProvince}>
                <XAxis dataKey="name" tick={{ fontSize: 12, fill: 'var(--adm-ink)' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: 'var(--adm-ink)' }} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: 'var(--adm-surface)',
                    borderColor: 'var(--adm-border)',
                    color: 'var(--adm-ink)',
                    borderRadius: '8px',
                  }}
                />
                <Bar dataKey="count" name="Số lượng" fill="var(--adm-accent)" radius={[6, 6, 0, 0]} isAnimationActive={!reducedMotion} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      <div className="adminPanel">
        <h2>Phân bố loại phương tiện</h2>
        {byVehicle.length === 0 ? (
          <p className="emptyAdmin">Chưa có dữ liệu phương tiện.</p>
        ) : (
          <div className="adminChartBox">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={byVehicle}
                  dataKey="count"
                  nameKey="name"
                  cx="50%"
                  cy="48%"
                  outerRadius={70}
                  label={{ fill: 'var(--adm-ink)', fontSize: 12 }}
                  isAnimationActive={!reducedMotion}
                >
                  {byVehicle.map((_, idx) => (
                    <Cell key={idx} fill={CHART_PALETTE[idx % CHART_PALETTE.length]} />
                  ))}
                </Pie>
                <Legend wrapperStyle={{ color: 'var(--adm-ink)', fontSize: '12px' }} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: 'var(--adm-surface)',
                    borderColor: 'var(--adm-border)',
                    color: 'var(--adm-ink)',
                    borderRadius: '8px',
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </div>
  );
}
