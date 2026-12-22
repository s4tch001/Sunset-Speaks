import { useState, useRef, useEffect } from 'react';
import { notificationBadge } from '../../lib/notificationFeed.js';
import {
  useNotifications,
  formatNotifTime,
} from '../../context/NotificationsProvider.jsx';

// Notification bell + dropdown (used in topbar and mobile nav). Mirrors the
// legacy .notif-bell-wrap markup and behavior (toggle dropdown, unread badge/
// dot, per-item read/delete, mark-all/clear-all).
export default function NotifBell() {
  const {
    notifs,
    unreadCount,
    bellVisible,
    markRead,
    markAllRead,
    deleteNotif,
    clearAll,
    reload,
  } = useNotifications();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e) => {
      if (e.target.closest?.('.readiness-tab, .readiness-dialog')) return;
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('click', onDocClick);
    return () => document.removeEventListener('click', onDocClick);
  }, [open]);

  if (!bellVisible) return null;

  return (
    <div className="notif-bell-wrap" ref={wrapRef} style={{ display: 'flex' }}>
      <button
        className="notif-bell-btn"
        aria-label={`Notifications, ${unreadCount} unread`}
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          if (!open) reload();
          setOpen((o) => !o);
        }}
      >
        <i className="fa-solid fa-bell" aria-hidden="true"></i>
        {unreadCount > 0 && <span className="bell-dot" style={{ display: 'block' }}></span>}
        {unreadCount > 0 && (
          <span className="notif-badge" style={{ display: 'flex' }}>
            {notificationBadge(unreadCount)}
          </span>
        )}
      </button>
      <div className={'notif-dropdown' + (open ? ' open' : '')}>
        <div className="notif-dropdown-header">
          <span>Notifications</span>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              className="btn btn-sm btn-secondary"
              onClick={() => {
                markAllRead();
                setOpen(false);
              }}
            >
              Mark all read
            </button>
            <button className="btn btn-sm btn-secondary" onClick={() => clearAll()}>
              Clear all
            </button>
          </div>
        </div>
        <div className="notif-dropdown-list">
          {notifs.length === 0 ? (
            <div className="notif-empty">No notifications</div>
          ) : (
            notifs.map((n) => (
              <div
                key={n.id}
                className={'notif-item' + (n.read ? '' : ' unread')}
                onClick={() => { if (!n.read) markRead(n.id); }}
              >
                <button
                  type="button"
                  className="notif-del-btn"
                  title="Delete"
                  aria-label="Delete notification"
                  onClick={(e) => {
                    e.stopPropagation();
                    deleteNotif(n.id);
                  }}
                  style={{
                    float: 'right',
                    marginLeft: 8,
                    background: 'none',
                    border: 'none',
                    color: 'var(--text3)',
                    cursor: 'pointer',
                    fontSize: 18,
                    lineHeight: 1,
                    padding: 0,
                  }}
                >
                  &times;
                </button>
                <span className="notif-msg">{n.message}</span>
                <div className="notif-time">{formatNotifTime(n.created_at)}</div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
