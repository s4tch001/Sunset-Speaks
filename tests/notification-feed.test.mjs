import assert from 'node:assert/strict';
import test from 'node:test';
import { createWorkerHarness } from './worker-harness.mjs';
import { createNotificationFeed, notificationBadge } from '../frontend/src/lib/notificationFeed.js';

test('the badge follows all unread rows for the signed-in account beyond the history limit', async (t) => {
  const { database, success } = await createWorkerHarness(t);
  await success('GET', '/notifications');
  database.exec(`
    DELETE FROM notifications;
    INSERT INTO notifications (message, teacher_id, admin_id)
      VALUES ('Another admin', 0, 2), ('Teacher', 1, 0), ('Shared', 0, 0);
  `);
  const insert = database.prepare("INSERT INTO notifications (message, admin_id) VALUES ('Personal', 1)");
  let state;
  const feed = createNotificationFeed(
    (path, method = 'GET', body) => success(method, path, body),
    (next) => { state = next; },
    () => assert.fail('Notification write failed'),
  );
  for (let i = 1; i < 50; i++) insert.run();
  await feed.reload();
  assert.equal(notificationBadge(state.unreadCount), '50');
  for (let i = 51; i <= 100; i++) {
    const { lastInsertRowid: id } = insert.run();
    assert.equal(feed.receive({ id, message: 'Personal' }), true);
    assert.equal(feed.receive({ id, message: 'Personal' }), false);
    assert.equal(notificationBadge(state.unreadCount), i === 100 ? '99+' : String(i));
  }
  assert.equal(state.notifs.length, 99);
  await feed.reload();
  assert.equal(state.notifs.length, 99);
  assert.ok(state.notifs.every((n) => n.admin_id === 1));
  assert.equal(state.unreadCount, 100);
  const id = state.notifs[0].id;
  await feed.write('/notifications', 'POST', { id });
  assert.equal(notificationBadge(state.unreadCount), '99');
  await feed.write('/notifications/' + id, 'DELETE');
  assert.equal(state.unreadCount, 99);
  await feed.write('/notifications/' + state.notifs[0].id, 'DELETE');
  assert.equal(state.unreadCount, 98);
  await feed.write('/notifications/clear-all', 'POST');
  assert.equal(state.unreadCount, 1);
  assert.equal(state.notifs[0].message, 'Shared');
  await feed.write('/notifications/read-all', 'POST');
  assert.equal(state.unreadCount, 0);
  assert.equal(database.prepare('SELECT COUNT(*) AS n FROM notifications WHERE read=0').get().n, 2);
});

test('a late snapshot cannot erase a push, double count it, or update a closed session', async () => {
  let resolveStale;
  const stale = new Promise((resolve) => { resolveStale = resolve; });
  let delayed = true;
  let state;
  const feed = createNotificationFeed(async (path) => {
    if (delayed) await stale;
    return path === '/notifications' ? [{ id: 1, read: 0 }] : { count: 101 };
  }, (next) => { state = next; });
  const initial = feed.reload();
  delayed = false;
  feed.receive({ id: 1 });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(state.unreadCount, 101);
  feed.receive({ id: 2 });
  resolveStale();
  await initial;
  assert.equal(state.unreadCount, 102);
  assert.deepEqual(state.notifs.map((n) => n.id), [2, 1]);
  const closing = feed.reload();
  feed.dispose();
  await closing;
  assert.equal(state.unreadCount, 102);
});

test('failed updates and a temporary count outage preserve the previously synced total', async () => {
  let state;
  let failures = 0;
  let offline = false;
  const feed = createNotificationFeed(async (path, method) => {
    if (method === 'POST' || (offline && path.endsWith('unread-count'))) throw new Error('offline');
    return path === '/notifications' ? [{ id: 1, read: 0 }] : { count: 120 };
  }, (next) => { state = next; }, () => { failures++; });
  await feed.reload();
  offline = true;
  await feed.write('/notifications/read-all', 'POST');
  assert.equal(failures, 1);
  assert.equal(state.unreadCount, 120);
  assert.equal(state.notifs[0].read, 0);
});
