import type { Metadata } from 'next';
import PlateBrowser from './Browser';
import './inventory.css';

export const metadata: Metadata = {
  title: 'Kho biển số đẹp | Tìm kiếm và lọc theo nhu cầu',
  description: 'Tìm biển số theo dãy số, tỉnh thành, loại xe, danh mục và khoảng giá.',
};

type PlatesPageProps = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function PlatesPage({ searchParams }: PlatesPageProps) {
  const query = await searchParams;
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) {
    if (typeof value === 'string') params.set(name, value);
  }
  const search = params.toString();
  return <PlateBrowser key={search} search={search} />;
}
