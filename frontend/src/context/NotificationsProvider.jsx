import {
  createContext,
  useContext,
  useState,
  useRef,
  useEffect,
  useCallback,
} from 'react';
import { apiFetch } from '../lib/apiClient.js';
import { WS_BASE } from '../lib/workerUrl.js';
import { emitRealtime } from '../lib/realtime.js';
import { playNotifSound } from '../lib/notifSound.js';
import { createNotificationFeed } from '../lib/notificationFeed.js';
import { useAuth } from './AuthContext.jsx';
import { useToast } from './ToastProvider.jsx';
import { useConfirm } from './ConfirmProvider.jsx';

const NotifCtx = createContext(null);

// Live pushes over WebSocket, with a snapshot on login, reconnect and writes.
export function NotificationsProvider({ children }) {
  const { user, token } = useAuth();
  const toast = useToast();
  const showConfirm = useConfirm();

  const [{ notifs, unreadCount }, setFeed] = useState({ notifs: [], unreadCount: 0 });
  const [socketConnected, setSocketConnected] = useState(false);
  const feedRef = useRef(null);

  const socketRef = useRef(null);
  const pingTimerRef = useRef(null);
  const reconnectTimerRef = useRef(null);
  const reconnectDelayRef = useRef(2000);
  const connectedBeforeRef = useRef(false);
  const closedByUsRef = useRef(false);

  const loadNotifs = useCallback(() => feedRef.current?.reload(), []);

  useEffect(() => {
    setFeed({ notifs: [], unreadCount: 0 });
    setSocketConnected(false);
    connectedBeforeRef.current = false;
    if (!user || !token) return;
    const feed = createNotificationFeed(apiFetch, setFeed, () => toast('Unable to update notifications.'));
    feedRef.current = feed;

    closedByUsRef.current = false;

    const stopPing = () => {
      if (pingTimerRef.current) {
        clearInterval(pingTimerRef.current);
        pingTimerRef.current = null;
      }
    };
    let pendingPingAt = 0;
    const startPing = () => {
      stopPing();
      pendingPingAt = 0;
      pingTimerRef.current = setInterval(() => {
        try {
          const ws = socketRef.current;
          if (ws?.readyState !== 1) return;
          if (pendingPingAt && Date.now() - pendingPingAt >= 60_000) {
            setSocketConnected(false);
            ws.close();
          } else {
            pendingPingAt ||= Date.now();
            ws.send('ping');
          }
        } catch (e) {}
      }, 30000);
    };
    const closeSocket = () => {
      stopPing();
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (socketRef.current) {
        try {
          socketRef.current.onclose = null;
          socketRef.current.close();
        } catch (e) {}
        socketRef.current = null;
      }
    };
    const scheduleReconnect = () => {
      if (closedByUsRef.current || reconnectTimerRef.current || !navigator.onLine) return;
      reconnectTimerRef.current = setTimeout(() => {
        reconnectTimerRef.current = null;
        connect();
      }, reconnectDelayRef.current);
      reconnectDelayRef.current = Math.min(reconnectDelayRef.current * 2, 60000);
    };
    const connect = () => {
      closeSocket();
      if (closedByUsRef.current || !navigator.onLine) return;
      try {
        const ws = new WebSocket(
          WS_BASE + '/ws?token=' + encodeURIComponent(token),
        );
        socketRef.current = ws;
        ws.onopen = () => {
          reconnectDelayRef.current = 2000;
          startPing();
          // Readiness may have loaded before the first socket was listening.
          emitRealtime('socket-open');
          setSocketConnected(true);
          // Only re-read D1 on a RECONNECT (catch anything missed offline).
          if (connectedBeforeRef.current) {
            loadNotifs();
            emitRealtime('reconnect'); // let the data cache re-validate loaded months
          }
          connectedBeforeRef.current = true;
        };
        ws.onmessage = (ev) => {
          if (ev.data === 'pong') {
            pendingPingAt = 0;
            return;
          }
          let data;
          try {
            data = JSON.parse(ev.data);
          } catch (e) {
            return;
          }
          // Live data-change push — hand off to the cache/view subscribers and stop.
          if (data && data.kind === 'sync') {
            emitRealtime('sync', data);
            return;
          }
          if (data && data.kind === 'notif' && feed.receive(data)) {
            toast(data.message || 'New notification');
            // One chime per push; throttled inside so a burst won't stack.
            playNotifSound();
          }
        };
        ws.onclose = () => {
          setSocketConnected(false);
          stopPing();
          scheduleReconnect();
        };
        ws.onerror = () => {
          try {
            ws.close();
          } catch (e) {}
        };
      } catch (e) {
        scheduleReconnect();
      }
    };

    // initNotifications: single load, then open socket.
    const onOffline = () => {
      setSocketConnected(false);
      stopPing();
    };
    const onOnline = () => {
      reconnectDelayRef.current = 2000;
      connect();
    };
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    loadNotifs();
    connect();

    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
      feed.dispose();
      feedRef.current = null;
      closedByUsRef.current = true;
      closeSocket();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user && user.id, token]);

  const markRead = useCallback((id) => feedRef.current?.write('/notifications', 'POST', { id }), []);
  const markAllRead = useCallback(() => feedRef.current?.write('/notifications/read-all', 'POST'), []);
  const deleteNotif = useCallback((id) => feedRef.current?.write('/notifications/' + id, 'DELETE'), []);

  const clearAll = useCallback(async () => {
    const feed = feedRef.current;
    const ok = await showConfirm({
      title: 'Clear all notifications?',
      message:
        'All your notifications will be permanently deleted. This cannot be undone.',
      okText: 'Clear all',
      danger: true,
      hideCancel: true,
    });
    if (ok) await feed?.write('/notifications/clear-all', 'POST');
  }, [showConfirm]);

  const value = {
    notifs,
    unreadCount,
    socketConnected,
    bellVisible: !!user,
    markRead,
    markAllRead,
    deleteNotif,
    clearAll,
    reload: loadNotifs,
  };
  return <NotifCtx.Provider value={value}>{children}</NotifCtx.Provider>;
}

export function useNotifications() {
  const ctx = useContext(NotifCtx);
  if (!ctx) throw new Error('useNotifications must be used within NotificationsProvider');
  return ctx;
}

// Shared time formatter for notification timestamps (legacy formatNotifTime).
export function formatNotifTime(raw) {
  if (!raw) return '';
  const s = String(raw).trim();
  let d;
  if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(s) && !/[zZ]|[+-]\d{2}:?\d{2}$/.test(s)) {
    d = new Date(s.replace(' ', 'T') + 'Z');
  } else {
    d = new Date(s);
  }
  if (isNaN(d.getTime())) return s;
  const months = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];
  let h = d.getHours();
  const ampm = h >= 12 ? 'PM' : 'AM';
  h = h % 12;
  if (h === 0) h = 12;
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${months[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()} | ${h}:${mm} ${ampm}`;
}
