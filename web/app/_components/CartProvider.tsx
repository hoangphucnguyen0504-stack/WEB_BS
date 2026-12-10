'use client';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { apiFetch, clearAccessToken, getAccessToken, refreshAccessToken } from '../_lib/apiFetch';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api';
const STORAGE_KEY = 'kbs_cart_v1';

export type GuestStoredCartItem = {
  slug: string;
  addedPrice: string;
  selected: boolean;
  note?: string | null;
};

export type CartSnapshotItem = {
  id: string;
  slug: string;
  sku: string;
  number: string;
  province: string;
  vehicleType: string;
  currentPrice: string;
  originalPrice: string | null;
  addedPrice: string;
  priceChanged: boolean;
  status: string;
  published: boolean;
  vip: boolean;
  available: boolean;
  reasonCode: 'AVAILABLE' | 'LOCKED' | 'CONSULTING' | 'SOLD' | 'HIDDEN';
  reasonLabel: string;
  selected: boolean;
  note: string | null;
  categories: string[];
  addedAt: string;
};

export type CartSnapshot = {
  items: CartSnapshotItem[];
  count: number;
  availableCount: number;
  unavailableCount: number;
  selectedCount: number;
  priceChangedCount: number;
  selectedTotal: string;
  availableTotal: string;
  legalNotice: string;
};

const EMPTY_SNAPSHOT: CartSnapshot = {
  items: [],
  count: 0,
  availableCount: 0,
  unavailableCount: 0,
  selectedCount: 0,
  priceChangedCount: 0,
  selectedTotal: '0',
  availableTotal: '0',
  legalNotice:
    'Thêm biển số vào giỏ hàng không đồng nghĩa với việc giữ chỗ thành công. Biển số chỉ được giữ chỗ sau khi hồ sơ và điều kiện giao dịch được xác minh hợp lệ.',
};

type CartContextValue = {
  snapshot: CartSnapshot;
  loading: boolean;
  authenticated: boolean;
  hasPlate: (slug: string) => boolean;
  addPlate: (plate: {
    slug: string;
    number: string;
    price: string | number;
    status?: string;
  }) => Promise<{ ok: boolean; duplicate?: boolean; message: string }>;
  removePlate: (slug: string) => Promise<void>;
  toggleSelect: (slug: string, selected?: boolean) => Promise<void>;
  selectAll: (selected: boolean) => Promise<void>;
  removeUnavailable: () => Promise<void>;
  clearAfterCheckout: (slugs: string[]) => Promise<void>;
  refreshCart: () => Promise<void>;
};

const CartContext = createContext<CartContextValue | null>(null);

function readGuestStorage(): GuestStoredCartItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]') as unknown;
    if (!Array.isArray(raw)) return [];
    const seen = new Set<string>();
    const out: GuestStoredCartItem[] = [];
    for (const item of raw) {
      if (!item || typeof item !== 'object') continue;
      const slug = String((item as { slug?: unknown }).slug ?? '').trim().toLowerCase();
      if (!slug || seen.has(slug)) continue;
      seen.add(slug);
      out.push({
        slug,
        addedPrice: String((item as { addedPrice?: unknown }).addedPrice ?? '0').replace(/\D/g, '') || '0',
        selected: (item as { selected?: unknown }).selected !== false,
        note: typeof (item as { note?: unknown }).note === 'string' ? (item as { note: string }).note : null,
      });
    }
    return out;
  } catch {
    return [];
  }
}

function writeGuestStorage(items: GuestStoredCartItem[]) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    // ignore storage quota errors
  }
}

export function CartProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [snapshot, setSnapshot] = useState<CartSnapshot>(EMPTY_SNAPSHOT);
  const [loading, setLoading] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const [toast, setToast] = useState('');
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 3400);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, []);

  const resolveGuestList = useCallback(
    async (list: GuestStoredCartItem[]) => {
      if (!list.length) {
        setSnapshot(EMPTY_SNAPSHOT);
        return;
      }
      try {
        const r = await fetch(`${API}/cart/resolve`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ items: list }),
          cache: 'no-store',
        });
        if (!r.ok) {
          showToast('Không thể cập nhật trạng thái giỏ hàng lúc này.');
          return;
        }
        setSnapshot((await r.json()) as CartSnapshot);
      } catch {
        showToast('Mất kết nối máy chủ khi kiểm tra giỏ hàng.');
      }
    },
    [showToast],
  );

  const checkSignedIn = useCallback(async () => {
    const fetchMe = () => {
      const headers = new Headers();
      const token = getAccessToken();
      if (token) headers.set('Authorization', `Bearer ${token}`);
      return fetch(`${API}/auth/me`, { credentials: 'include', headers, cache: 'no-store' });
    };
    try {
      let r = await fetchMe();
      if (r.status === 401) {
        const refreshed = await refreshAccessToken();
        if (refreshed) {
          r = await fetchMe();
        }
      }
      if (r.status === 401) {
        clearAccessToken();
      }
      return r.ok;
    } catch {
      return false;
    }
  }, []);

  const refreshCart = useCallback(async () => {
    if (pathname?.startsWith('/admin')) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const guestItems = readGuestStorage();
      const signedIn = await checkSignedIn();
      if (signedIn) {
        setAuthenticated(true);
        if (guestItems.length > 0) {
          const syncRes = await apiFetch('/cart/sync', {
            method: 'POST',
            body: JSON.stringify({ items: guestItems }),
          });
          if (syncRes.ok) {
            writeGuestStorage([]);
            setSnapshot((await syncRes.json()) as CartSnapshot);
            return;
          }
        }
        const cartRes = await apiFetch('/cart');
        if (cartRes.ok) {
          setSnapshot((await cartRes.json()) as CartSnapshot);
          return;
        }
      }
      setAuthenticated(false);
      await resolveGuestList(guestItems);
    } catch {
      setAuthenticated(false);
      await resolveGuestList(readGuestStorage());
    } finally {
      setLoading(false);
    }
  }, [checkSignedIn, pathname, resolveGuestList]);

  useEffect(() => {
    void refreshCart();
  }, [refreshCart]);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) void refreshCart();
    };
    const onAuthChanged = () => {
      void refreshCart();
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener('kbs:auth-changed', onAuthChanged);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('kbs:auth-changed', onAuthChanged);
    };
  }, [refreshCart]);

  const hasPlate = useCallback(
    (slug: string) => snapshot.items.some((x) => x.slug.toLowerCase() === slug.toLowerCase()),
    [snapshot.items],
  );

  const addPlate = useCallback(
    async (plate: { slug: string; number: string; price: string | number; status?: string }) => {
      const slug = plate.slug.trim().toLowerCase();
      if (plate.status === 'SOLD' || plate.status === 'HIDDEN' || plate.status === 'RESERVED' || plate.status === 'TRANSACTING') {
        const msg = `Biển số ${plate.number} hiện không còn khả dụng để thêm vào giỏ.`;
        showToast(msg);
        return { ok: false, message: msg };
      }

      if (snapshot.items.some((i) => i.slug.toLowerCase() === slug)) {
        const msg = `Biển số ${plate.number} đã có trong giỏ hàng.`;
        showToast(msg);
        return { ok: false, duplicate: true, message: msg };
      }

      if (authenticated) {
        try {
          const res = await apiFetch('/cart/items', {
            method: 'POST',
            body: JSON.stringify({ slug }),
          });
          const data = (await res.json()) as { added?: boolean; alreadyInCart?: boolean; message?: string; snapshot?: CartSnapshot };
          if (!res.ok) {
            const errMsg = Array.isArray(data.message) ? data.message.join(', ') : data.message ?? 'Không thêm được vào giỏ hàng.';
            showToast(errMsg);
            return { ok: false, message: errMsg };
          }
          if (data.snapshot) setSnapshot(data.snapshot);
          const okMsg = data.alreadyInCart
            ? `Biển số ${plate.number} đã có trong giỏ hàng.`
            : `Đã thêm ${plate.number} vào giỏ hàng (chưa giữ chỗ).`;
          showToast(okMsg);
          return { ok: !data.alreadyInCart, duplicate: data.alreadyInCart, message: okMsg };
        } catch {
          const errMsg = 'Lỗi kết nối khi lưu giỏ hàng.';
          showToast(errMsg);
          return { ok: false, message: errMsg };
        }
      }

      const current = readGuestStorage();
      if (current.some((x) => x.slug === slug)) {
        const msg = `Biển số ${plate.number} đã có trong giỏ hàng.`;
        showToast(msg);
        return { ok: false, duplicate: true, message: msg };
      }
      const nextList: GuestStoredCartItem[] = [
        { slug, addedPrice: String(plate.price).replace(/\D/g, '') || '0', selected: true },
        ...current,
      ];
      writeGuestStorage(nextList);
      await resolveGuestList(nextList);
      const okMsg = `Đã thêm ${plate.number} vào giỏ hàng (chưa giữ chỗ).`;
      showToast(okMsg);
      return { ok: true, message: okMsg };
    },
    [authenticated, resolveGuestList, showToast, snapshot.items],
  );

  const removePlate = useCallback(
    async (slug: string) => {
      const target = slug.trim().toLowerCase();
      if (authenticated) {
        try {
          const res = await apiFetch(`/cart/items/${encodeURIComponent(target)}`, { method: 'DELETE' });
          if (!res.ok) {
            showToast('Không thể xóa biển số khỏi giỏ hàng.');
            return;
          }
          setSnapshot((await res.json()) as CartSnapshot);
          showToast('Đã xóa biển số khỏi giỏ hàng.');
        } catch {
          showToast('Lỗi kết nối khi xóa biển số khỏi giỏ hàng.');
        }
        return;
      }
      const next = readGuestStorage().filter((x) => x.slug !== target);
      writeGuestStorage(next);
      await resolveGuestList(next);
      showToast('Đã xóa biển số khỏi giỏ hàng.');
    },
    [authenticated, resolveGuestList, showToast],
  );

  const toggleSelect = useCallback(
    async (slug: string, nextSelected?: boolean) => {
      const target = slug.trim().toLowerCase();
      const item = snapshot.items.find((x) => x.slug.toLowerCase() === target);
      if (!item || !item.available) return;
      const val = nextSelected ?? !item.selected;

      if (authenticated) {
        try {
          const res = await apiFetch(`/cart/items/${encodeURIComponent(target)}`, {
            method: 'PATCH',
            body: JSON.stringify({ selected: val }),
          });
          if (!res.ok) {
            showToast('Không cập nhật được lựa chọn.');
            return;
          }
          setSnapshot((await res.json()) as CartSnapshot);
        } catch {
          showToast('Lỗi kết nối khi cập nhật giỏ hàng.');
        }
        return;
      }
      const next = readGuestStorage().map((x) => (x.slug === target ? { ...x, selected: val } : x));
      writeGuestStorage(next);
      await resolveGuestList(next);
    },
    [authenticated, resolveGuestList, showToast, snapshot.items],
  );

  const selectAll = useCallback(
    async (selected: boolean) => {
      if (authenticated) {
        try {
          const res = await apiFetch('/cart/select-all', {
            method: 'PATCH',
            body: JSON.stringify({ selected }),
          });
          if (!res.ok) {
            showToast('Không cập nhật được lựa chọn hàng loạt.');
            return;
          }
          setSnapshot((await res.json()) as CartSnapshot);
        } catch {
          showToast('Lỗi kết nối khi cập nhật lựa chọn.');
        }
        return;
      }
      const next = readGuestStorage().map((x) => ({ ...x, selected }));
      writeGuestStorage(next);
      await resolveGuestList(next);
    },
    [authenticated, resolveGuestList, showToast],
  );

  const removeUnavailable = useCallback(async () => {
    if (authenticated) {
      try {
        const res = await apiFetch('/cart/unavailable', { method: 'DELETE' });
        if (!res.ok) {
          showToast('Không thể dọn các mục hết khả dụng.');
          return;
        }
        setSnapshot((await res.json()) as CartSnapshot);
        showToast('Đã dọn các biển số không còn khả dụng.');
      } catch {
        showToast('Lỗi kết nối khi dọn giỏ hàng.');
      }
      return;
    }
    const unavailableSlugs = new Set(snapshot.items.filter((i) => !i.available).map((i) => i.slug.toLowerCase()));
    const next = readGuestStorage().filter((x) => !unavailableSlugs.has(x.slug));
    writeGuestStorage(next);
    await resolveGuestList(next);
    showToast('Đã dọn các biển số không còn khả dụng.');
  }, [authenticated, resolveGuestList, showToast, snapshot.items]);

  const clearAfterCheckout = useCallback(
    async (slugs: string[]) => {
      const removeSet = new Set(slugs.map((s) => s.trim().toLowerCase()));
      if (!authenticated) {
        const next = readGuestStorage().filter((x) => !removeSet.has(x.slug));
        writeGuestStorage(next);
      }
      await refreshCart();
    },
    [authenticated, refreshCart],
  );

  const value = useMemo<CartContextValue>(
    () => ({
      snapshot,
      loading,
      authenticated,
      hasPlate,
      addPlate,
      removePlate,
      toggleSelect,
      selectAll,
      removeUnavailable,
      clearAfterCheckout,
      refreshCart,
    }),
    [
      snapshot,
      loading,
      authenticated,
      hasPlate,
      addPlate,
      removePlate,
      toggleSelect,
      selectAll,
      removeUnavailable,
      clearAfterCheckout,
      refreshCart,
    ],
  );

  return (
    <CartContext.Provider value={value}>
      {children}
      {toast && (
        <div className="toastBanner" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </CartContext.Provider>
  );
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) {
    throw new Error('useCart must be used within CartProvider');
  }
  return ctx;
}
