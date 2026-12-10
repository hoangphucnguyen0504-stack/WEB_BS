export type HomeNewsLayout = 'spotlight' | 'grid' | 'compact';
export type HomeNewsFilter = 'latest' | 'featured' | 'category';

export type HomeNewsConfig = {
  enabled: boolean;
  heading: string;
  limit: number;
  layout: HomeNewsLayout;
  filter: HomeNewsFilter;
  categorySlug: string;
};

export const HOME_NEWS_LAYOUTS: Record<HomeNewsLayout, string> = {
  spotlight: 'Nổi bật lớn bên trái + Danh sách bên phải (Khuyên dùng)',
  grid: 'Lưới thẻ bài viết có ảnh (3–4 cột)',
  compact: 'Danh sách tiêu đề & tóm tắt gọn',
};

export const HOME_NEWS_FILTERS: Record<HomeNewsFilter, string> = {
  latest: 'Bài viết mới nhất',
  featured: 'Ưu tiên bài viết nổi bật',
  category: 'Lọc theo danh mục cụ thể',
};

export const DEFAULT_HOME_NEWS_CONFIG: HomeNewsConfig = {
  enabled: true,
  heading: 'Kiến thức mới nhất',
  limit: 4,
  layout: 'spotlight',
  filter: 'featured',
  categorySlug: '',
};

export function readHomeNewsConfig(raw: unknown): HomeNewsConfig {
  if (!raw || typeof raw !== 'object') return DEFAULT_HOME_NEWS_CONFIG;
  const obj = raw as Record<string, unknown>;
  const layout =
    typeof obj.layout === 'string' && obj.layout in HOME_NEWS_LAYOUTS
      ? (obj.layout as HomeNewsLayout)
      : DEFAULT_HOME_NEWS_CONFIG.layout;
  const filter =
    typeof obj.filter === 'string' && obj.filter in HOME_NEWS_FILTERS
      ? (obj.filter as HomeNewsFilter)
      : DEFAULT_HOME_NEWS_CONFIG.filter;
  const parsedLimit = Number(obj.limit);
  const limit =
    Number.isInteger(parsedLimit) && parsedLimit >= 2 && parsedLimit <= 12
      ? parsedLimit
      : DEFAULT_HOME_NEWS_CONFIG.limit;
  return {
    enabled: typeof obj.enabled === 'boolean' ? obj.enabled : DEFAULT_HOME_NEWS_CONFIG.enabled,
    heading:
      typeof obj.heading === 'string' && obj.heading.trim()
        ? obj.heading.trim().slice(0, 160)
        : DEFAULT_HOME_NEWS_CONFIG.heading,
    limit,
    layout,
    filter,
    categorySlug: typeof obj.categorySlug === 'string' ? obj.categorySlug.trim().slice(0, 100) : '',
  };
}
