export const shelfFilters = {
  all: 'Tất cả biển số',
  province: 'Tỉnh / mã tỉnh',
  vip: 'Biển VIP',
  car: 'Ô tô',
  motorbike: 'Xe máy',
  category: 'Mã danh mục',
} as const;

export const shelfBackgroundDirections = {
  'left-to-right': 'Tối dần từ trái sang phải',
  'right-to-left': 'Tối dần từ phải sang trái',
  'top-to-bottom': 'Tối dần từ trên xuống dưới',
  'bottom-to-top': 'Tối dần từ dưới lên trên',
} as const;

export type HomeShelf = {
  id?: string;
  title: string;
  filter: keyof typeof shelfFilters;
  value: string;
  backgroundColor?: string;
  backgroundDirection?: keyof typeof shelfBackgroundDirections;
  columns?: number;
};

export const maxHomeShelfColumns = 6;

export type NormalizedHomeShelf = HomeShelf & { id: string };

const defaults: NormalizedHomeShelf[] = [
  { id: 'shelf-hcm', title: 'Biển số TP. Hồ Chí Minh', filter: 'province', value: '51' },
  { id: 'shelf-vip', title: 'Biển số VIP', filter: 'vip', value: '' },
  { id: 'shelf-hanoi', title: 'Biển số Hà Nội', filter: 'province', value: 'Hà Nội' },
  { id: 'shelf-motorbike', title: 'Biển số xe máy', filter: 'motorbike', value: '' },
];

function slugifyShelfPart(input: string): string {
  return input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
}

export function createShelfId(title?: string): string {
  const base = title ? slugifyShelfPart(title) : '';
  const suffix = Math.random().toString(36).slice(2, 6);
  return base ? `shelf-${base}-${suffix}` : `shelf-${Date.now().toString(36)}-${suffix}`;
}

export function readHomeShelves(value: unknown): NormalizedHomeShelf[] {
  let raw = value;
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      return defaults;
    }
  }
  if (!Array.isArray(raw)) return defaults;
  const seen = new Set<string>();
  const list: NormalizedHomeShelf[] = [];
  for (const item of raw) {
    if (
      !item ||
      typeof item.title !== 'string' ||
      !item.title.trim() ||
      typeof item.value !== 'string' ||
      !Object.prototype.hasOwnProperty.call(shelfFilters, item.filter)
    ) {
      continue;
    }
    const rawId = typeof item.id === 'string' && item.id.trim() ? item.id.trim() : '';
    const baseId =
      rawId ||
      (() => {
        const part = slugifyShelfPart(item.value || item.title) || 'khoi';
        return `shelf-${item.filter}-${part}`;
      })();
    let id = baseId;
    let counter = 2;
    while (seen.has(id)) {
      id = `${baseId}-${counter++}`;
    }
    seen.add(id);
    list.push({
      id,
      title: item.title.trim(),
      filter: item.filter,
      value: item.value.trim(),
      ...(Number.isInteger(item.columns) && item.columns >= 1 && item.columns <= maxHomeShelfColumns
        ? { columns: item.columns }
        : {}),
      ...(typeof item.backgroundColor === 'string' && /^#[0-9a-f]{6}$/i.test(item.backgroundColor)
        ? {
          backgroundColor: item.backgroundColor,
          ...(Object.prototype.hasOwnProperty.call(shelfBackgroundDirections, item.backgroundDirection)
            ? { backgroundDirection: item.backgroundDirection }
            : {}),
        }
        : {}),
    });
  }
  return list;
}

export function shelfQuery({ filter, value }: HomeShelf) {
  const params = new URLSearchParams();
  if (filter === 'province' || filter === 'category') params.set(filter, value.trim());
  if (filter === 'vip') params.set('vip', 'true');
  if (filter === 'car' || filter === 'motorbike') params.set('vehicleType', filter.toUpperCase());
  return params.toString();
}
