import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { apiFetch } from '../lib/apiClient.js';
import { onRealtime } from '../lib/realtime.js';
import { useAuth } from './AuthContext.jsx';
import { useToast } from './ToastProvider.jsx';
import { useNotifications } from './NotificationsProvider.jsx';

const ReadinessContext = createContext(null);

// Teachers receive their own row. Admins receive active teachers only.
export function useReadinessList(enabled) {
  const [rows, setRows] = useState(null);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const revision = useRef(0);
  const refresh = useCallback(async () => {
    const request = ++revision.current;
    setRefreshing(true);
    try {
      const next = await apiFetch('/teacher-readiness');
      if (request !== revision.current) return;
      setRows(next);
      setFailed(false);
    } catch {
      if (request === revision.current) setFailed(true);
    } finally {
      if (request === revision.current) setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    refresh();
    const offSync = onRealtime('sync', (event) => {
      if (event.resource === 'teacher-readiness' || event.resource === 'teachers') refresh();
    });
    const offOpen = onRealtime('socket-open', refresh);
    const onVisible = () => { if (!document.hidden) refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      revision.current++;
      offSync();
      offOpen();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [enabled, refresh]);
  return { rows, failed, refreshing, refresh };
}

export function ReadinessProvider({ children }) {
  const { user } = useAuth();
  const { socketConnected } = useNotifications();
  const teacher = user?.role === 'teacher';
  const { rows, failed, refreshing, refresh } = useReadinessList(teacher);
  const [saving, setSaving] = useState(false);
  const toast = useToast();
  const offline = !socketConnected;
  const ready = !!rows?.[0]?.ready && !failed && !offline && !refreshing;
  const busy = offline || saving || refreshing || (!rows && !failed);

  async function toggle() {
    if (busy) return;
    if (failed) return refresh();
    setSaving(true);
    try {
      const status = await apiFetch('/teacher-readiness', 'PUT', { ready: !ready });
      toast(status.ready ? 'You’re Ready. Tap Ready again to check out.' : 'Your status is now Not ready.');
    } catch (error) {
      toast('Unable to update your status. ' + error.message, 'error');
    } finally {
      await refresh();
      setSaving(false);
    }
  }

  function canOpenClass() {
    if (ready && !busy) return true;
    toast(offline ? 'Connection lost. Readiness will sync when you reconnect.' : busy ? 'Checking your status…' : failed
      ? 'Please retry your status next to the bell.'
      : 'Please switch to Ready next to the bell before opening a class.', 'warning');
    return false;
  }

  return (
    <ReadinessContext.Provider value={{ teacher, ready, busy, failed, offline, toggle, canOpenClass }}>
      {children}
    </ReadinessContext.Provider>
  );
}

export const useReadiness = () => useContext(ReadinessContext);

export function ReadyToggle() {
  const { teacher, ready, busy, failed, offline, toggle } = useReadiness();
  if (!teacher) return null;
  const action = offline ? 'Connection lost. Reconnecting…' : failed ? 'Retry status' : ready ? 'Switch to Not ready' : 'Switch to Ready';
  return (
    <button type="button" className="ready-toggle" aria-pressed={ready}
      title={action} aria-label={action} disabled={busy} onClick={toggle}>
      <i className={'fa-solid ' + (ready ? 'fa-circle-check' : 'fa-circle')} aria-hidden="true" />
      {offline ? 'Offline' : busy ? 'Checking…' : failed ? 'Retry' : ready ? 'Ready' : 'Not ready'}
    </button>
  );
}
