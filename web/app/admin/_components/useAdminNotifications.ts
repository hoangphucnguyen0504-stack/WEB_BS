import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '../../_lib/apiFetch';

type Notification = { id: string; type: string; title: string; message: string; read: boolean; createdAt: string };

export function useAdminNotifications(enabled: boolean) {
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [orderAlert, setOrderAlert] = useState('');
  const [soundBlocked, setSoundBlocked] = useState(false);
  const revision = useRef(0);
  const orderSound = useRef<HTMLAudioElement | null>(null);
  const refreshRef = useRef<(() => void) | null>(null);

  const playOrderSound = useCallback(async () => {
    const audio = orderSound.current ?? new Audio('/new-order.mp3');
    orderSound.current = audio;
    audio.currentTime = 0;
    try {
      await audio.play();
      if (orderSound.current === audio) setSoundBlocked(false);
    } catch (error) {
      if (orderSound.current === audio && error instanceof DOMException && error.name === 'NotAllowedError') {
        setSoundBlocked(true);
      }
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const announcedOrders = new Set<string>();
    let stopped = false;
    let pending = false;
    let refreshQueued = false;
    let alertTimer: number | undefined;
    let activeOrderIds: string[] = [];

    async function refresh() {
      if (pending) return;
      pending = true;
      const currentRevision = revision.current;
      try {
        const response = await apiFetch('/admin/notifications', { cache: 'no-store' }, '/admin/login');
        if (!response.ok) return;
        const notices: Notification[] = await response.json();
        if (stopped || currentRevision !== revision.current || !Array.isArray(notices)) return;
        setNotifications(notices);
        if (activeOrderIds.length && activeOrderIds.every(id => notices.some(notice => notice.id === id && notice.read))) {
          activeOrderIds = [];
          window.clearTimeout(alertTimer);
          setOrderAlert('');
          orderSound.current?.pause();
        }
        const newOrders = notices.filter(notice =>
          notice.type === 'CART_REQUEST' && !notice.read && !announcedOrders.has(notice.id),
        );
        if (!newOrders.length) return;
        for (const notice of newOrders) announcedOrders.add(notice.id);
        activeOrderIds = newOrders.map(notice => notice.id);
        void playOrderSound();
        setOrderAlert(newOrders.length === 1
          ? `Đơn hàng mới: ${newOrders[0].title}`
          : `Có ${newOrders.length} đơn hàng mới từ giỏ hàng.`);
        window.clearTimeout(alertTimer);
        alertTimer = window.setTimeout(() => setOrderAlert(''), 5000);
      } catch {
        // Retry on the next refresh after a transient failure.
      } finally {
        pending = false;
        if (refreshQueued && !stopped) {
          refreshQueued = false;
          void refresh();
        }
      }
    }

    void refresh();
    refreshRef.current = () => {
      revision.current += 1;
      if (pending) refreshQueued = true;
      else void refresh();
    };
    const interval = window.setInterval(refresh, 15_000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      stopped = true;
      refreshRef.current = null;
      window.clearInterval(interval);
      window.clearTimeout(alertTimer);
      document.removeEventListener('visibilitychange', refresh);
      orderSound.current?.pause();
      orderSound.current = null;
    };
  }, [enabled, playOrderSound]);

  return {
    notifications,
    orderAlert,
    soundBlocked,
    playOrderSound,
    refreshNotifications: () => refreshRef.current?.(),
    unreadCount: notifications.filter(notice => !notice.read).length,
    markAllRead() {
      revision.current += 1;
      setNotifications(current => current.map(notice => ({ ...notice, read: true })));
      setOrderAlert('');
      orderSound.current?.pause();
    },
  };
}
