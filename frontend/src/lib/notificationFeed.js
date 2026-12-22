const HISTORY_LIMIT = 99;

export function notificationBadge(count) {
  return count > 99 ? '99+' : String(count);
}

// One feed per signed-in session. The dropdown is a window into the history,
// so its length can never be used as an upper bound for the unread badge.
export function createNotificationFeed(request, publish, onWriteError) {
  let notifs = [];
  let unreadCount = 0;
  let revision = 0;
  let loading = false;
  let synced = false;
  let disposed = false;

  async function reload() {
    if (disposed) return;
    const version = ++revision;
    loading = true;
    const [list, unread] = await Promise.allSettled([
      request('/notifications'),
      request('/notifications/unread-count'),
    ]);
    if (disposed || version !== revision) return;
    loading = false;
    if (Array.isArray(list.value)) notifs = list.value;
    synced = Number.isSafeInteger(unread.value?.count) && Array.isArray(list.value);
    if (Number.isSafeInteger(unread.value?.count)) {
      unreadCount = unread.value.count;
    } else {
      // On a partial network failure keep a known total, or at least show
      // the unread items we have until the next successful refresh.
      unreadCount = Math.max(unreadCount, notifs.filter((item) => !item.read).length);
    }
    publish({ notifs, unreadCount });
  }

  function receive(data) {
    if (disposed) return false;
    if (data.id == null) {
      reload();
    } else {
      if (notifs.some((item) => item.id === data.id)) return false;
      notifs = [{ ...data, read: 0, created_at: data.created_at || new Date().toISOString() }, ...notifs].slice(0, HISTORY_LIMIT);
      unreadCount++;
      publish({ notifs, unreadCount });
      // A snapshot already in flight may or may not include this push.
      if (loading || !synced) reload();
    }
    return true;
  }

  async function write(path, method, body) {
    if (disposed) return;
    try {
      await request(path, method, body);
    } catch {
      if (!disposed) onWriteError();
    }
    // This also refills the visible list after deletion and accounts for
    // legacy shared admin rows that clear-all leaves in place.
    await reload();
  }

  return { reload, receive, write, dispose: () => { disposed = true; } };
}
