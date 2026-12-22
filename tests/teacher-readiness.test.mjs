import assert from 'node:assert/strict';
import test from 'node:test';
import { NotifHub } from '../worker.js';
import { createWorkerHarness } from './worker-harness.mjs';

const path = '/teacher-readiness';

async function setup(t) {
  const h = await createWorkerHarness(t);
  h.database.exec(`
    INSERT INTO teachers (id, username, password, fullname, status) VALUES
      (2, 'second', 'unused', 'Another Teacher', 'Active'),
      (3, 'third', 'unused', 'Inactive Teacher', 'Inactive'),
      (4, 'fourth', 'unused', 'Blocked Teacher', 'Login Blocked');
    INSERT INTO admins (id, username, password, fullname, status) VALUES
      (2, 'admin2', 'unused', 'Second Admin', 'Active'),
      (3, 'admin3', 'unused', 'Inactive Admin', 'Inactive');
  `);
  const as = (role) => h.database.prepare('UPDATE sessions SET role=?').run(role);
  const sockets = [];
  function addSocket(tags) {
    const socket = {
      tags, events: [], readyState: 1, attachment: { lastSeen: Date.now() },
      send(data) { this.events.push(data === 'pong' ? data : JSON.parse(data)); },
      serializeAttachment(value) { this.attachment = structuredClone(value); },
      deserializeAttachment() { return structuredClone(this.attachment); },
      close() { this.readyState = 3; },
    };
    sockets.push(socket);
    return socket;
  }
  for (const tags of [['admin', 'admin:1'], ['admin', 'admin:2'], ['teacher:1'], ['teacher:2']]) addSocket(tags);
  const stored = new Map();
  const storage = {
    alarmAt: null,
    async get(key) { return structuredClone(stored.get(key)); },
    async put(key, value) { stored.set(key, structuredClone(value)); },
    async setAlarm(time) { this.alarmAt = time; },
    async deleteAlarm() { this.alarmAt = null; },
  };
  const state = { storage, getWebSockets: (tag) => sockets.filter((ws) => !tag || ws.tags.includes(tag)), getTags: (ws) => ws.tags };
  const hub = new NotifHub(state, h.env);
  const hooks = [];
  h.env.NOTIF_HUB = {
    idFromName: (name) => name,
    get: () => ({
      fetch: (url, opts) => {
        hooks.push([new URL(url).pathname, opts.method]);
        return hub.fetch(new Request(url, opts));
      },
    }),
  };
  return { ...h, as, sockets, hooks, hub, storage, state, addSocket };
}

test('readiness upgrades legacy databases and limits reads and writes to the right accounts', async (t) => {
  const { database, request, success, as } = await setup(t);
  database.exec('DROP TABLE teacher_readiness');
  assert.equal((await request('GET', path, undefined, { authenticated: false })).status, 401);
  assert.equal((await request('PUT', path, { ready: true })).status, 403);
  const all = await success('GET', path);
  assert.deepEqual(all.map((r) => [r.id, r.ready]), [[2, 0], [1, 0]]);
  as('teacher');
  assert.deepEqual(await success('GET', path), [all[1]]);
  assert.equal((await request('PUT', path, { teacher_id: 2, ready: true })).status, 403);
  assert.equal((await request('PUT', path, { ready: 'false' })).status, 400);
  assert.equal((await request('POST', '/webhooks/teacher-readiness', { row: all[0] })).status, 404);
  assert.equal(database.prepare('SELECT COUNT(*) AS n FROM teacher_readiness').get().n, 0);
});

test('duplicate check-ins produce one dated notice per active admin and a scoped live update', async (t) => {
  const { as, database, success, sockets, hooks } = await setup(t);
  as('teacher');
  const [first, second] = await Promise.all([
    success('PUT', path, { ready: true }),
    success('PUT', path, { ready: true }),
  ]);
  assert.deepEqual(first, second);
  assert.equal(first.ready, 1);
  assert.deepEqual(await success('GET', path), [first]);
  assert.deepEqual(hooks, [['/webhooks/teacher-readiness', 'POST'], ['/webhooks/teacher-readiness', 'POST']]);
  const notices = database.prepare("SELECT * FROM notifications WHERE message LIKE '% is Ready %' ORDER BY admin_id").all();
  assert.deepEqual(notices.map((n) => n.admin_id), [1, 2]);
  const phTime = new Date(Date.parse(first.changed_at) + 8 * 3600000).toISOString().slice(0, 16).replace('T', ' ');
  for (const [i, n] of notices.entries()) {
    assert.equal(n.message, 'Test Teacher is Ready · ' + phTime + ' PHT');
    assert.deepEqual(sockets[i].events.map((e) => e.kind), ['sync', 'notif']);
    assert.equal(sockets[i].events[1].id, n.id);
    assert.deepEqual(sockets[i].events[0].row, first);
  }
  assert.deepEqual(sockets[2].events.map((e) => e.resource), ['teacher-readiness']);
  assert.deepEqual(sockets[3].events, []);
  const [out, duplicateOut] = await Promise.all([
    success('PUT', path, { ready: false }),
    success('PUT', path, { ready: false }),
  ]);
  assert.deepEqual(out, duplicateOut);
  const outNotices = database.prepare("SELECT * FROM notifications WHERE message LIKE '% is Not ready %' ORDER BY admin_id").all();
  assert.deepEqual(outNotices.map((n) => n.admin_id), [1, 2]);
  const outTime = new Date(Date.parse(out.changed_at) + 8 * 3600000).toISOString().slice(0, 16).replace('T', ' ');
  for (const [i, n] of outNotices.entries()) {
    assert.equal(n.message, 'Test Teacher is Not ready · ' + outTime + ' PHT');
    assert.deepEqual(sockets[i].events.map((e) => e.kind), ['sync', 'notif', 'sync', 'notif']);
    assert.equal(sockets[i].events[2].row.ready, 0);
    assert.equal(sockets[i].events[3].id, n.id);
    assert.equal(sockets[i].events[3].message, n.message);
  }
  assert.equal(hooks.length, 4);
  assert.deepEqual(sockets[2].events.map((e) => e.resource), ['teacher-readiness', 'teacher-readiness']);
  assert.deepEqual(sockets[3].events, []);
  as('admin');
  assert.ok((await success('GET', path)).every((r) => !r.ready));
});

test('deactivation removes a ready teacher and reactivation starts Not ready', async (t) => {
  const { as, success, sockets } = await setup(t);
  as('teacher');
  await success('PUT', path, { ready: true });
  as('admin');
  const update = (status) => success('PUT', '/teachers/1', {
    username: 'test-teacher', fullname: 'Test Teacher', status, color: '#2563eb',
  });
  await update('Inactive');
  assert.equal(sockets[0].events.at(-1).resource, 'teachers');
  assert.deepEqual((await success('GET', path)).map((r) => r.id), [2]);
  await update('Active');
  assert.equal((await success('GET', path)).find((r) => r.id === 1).ready, 0);
});

test('automatic account blocking refreshes the admin list and clears a previous check-in', async (t) => {
  const { as, database, request, success, sockets } = await setup(t);
  as('teacher');
  await success('PUT', path, { ready: true });
  as('admin');
  database.exec(`
    INSERT INTO login_rate_limits (attempt_key, failed_count, updated_at)
    VALUES ('unknown:test-teacher', 4, datetime('now'));
  `);
  const result = await request('POST', '/auth/login', {
    username: 'test-teacher', password: 'invalid',
  }, { authenticated: false });
  assert.equal(result.body.account_blocked, true);
  const event = sockets[0].events.at(-1);
  assert.equal(event.resource, 'teachers');
  assert.equal(event.row.status, 'Login Blocked');
  assert.deepEqual((await success('GET', path)).map((r) => r.id), [2]);
  await success('PUT', '/teachers/1', {
    username: 'test-teacher', fullname: 'Test Teacher', status: 'Active', color: '#2563eb',
  });
  assert.equal((await success('GET', path)).find((r) => r.id === 1).ready, 0);
});

test('heartbeats and live alarms make no D1 calls; a silent connection expires once even after hibernation', async (t) => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const { as, database, env, success, sockets, hub, storage, state } = await setup(t);
  as('teacher');
  await success('PUT', path, { ready: true });
  const originalPrepare = env.DB.prepare;
  const originalBatch = env.DB.batch;
  const calls = [];
  env.DB.prepare = (...args) => { calls.push('prepare'); return originalPrepare(...args); };
  env.DB.batch = (...args) => { calls.push('batch'); return originalBatch(...args); };

  for (let i = 0; i < 3; i++) {
    now += 30_000;
    hub.webSocketMessage(sockets[2], 'ping');
    hub.webSocketMessage(sockets[0], 'ping');
  }
  assert.equal(sockets[2].events.at(-1), 'pong');
  now += 30_000;
  // A new instance must recover both its deadline and the socket attachment.
  const restoredHub = new NotifHub(state, env);
  await restoredHub.alarm();
  assert.deepEqual(calls, []);
  assert.equal(storage.alarmAt, now + 90_000);
  assert.equal(database.prepare('SELECT ready FROM teacher_readiness WHERE teacher_id=1').get().ready, 1);

  now += 90_000;
  await restoredHub.alarm();
  assert.ok(calls.length > 0);
  assert.equal(database.prepare('SELECT ready FROM teacher_readiness WHERE teacher_id=1').get().ready, 0);
  const notices = database.prepare("SELECT * FROM notifications WHERE message LIKE '%automatically Not ready%' ORDER BY admin_id").all();
  assert.deepEqual(notices.map((n) => n.admin_id), [1, 2]);
  for (const [i, notice] of notices.entries()) {
    assert.equal(sockets[i].events.at(-1).id, notice.id);
    assert.match(notice.message, /Test Teacher is automatically Not ready \(connection lost\)/);
  }
  assert.equal(sockets[2].events.at(-1).row.ready, 0);
  assert.equal(storage.alarmAt, null);
  const count = calls.length;
  await restoredHub.alarm();
  restoredHub.webSocketMessage(sockets[2], 'ping');
  assert.equal(calls.length, count);
  assert.equal(database.prepare('SELECT ready FROM teacher_readiness WHERE teacher_id=1').get().ready, 0);
  assert.equal(database.prepare("SELECT COUNT(*) AS n FROM notifications WHERE message LIKE '%automatically Not ready%'").get().n, 2);
});

test('closing only the last tab starts a 60-second grace period, and timely reconnect preserves Ready', async (t) => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const { as, database, success, sockets, hub, storage, addSocket } = await setup(t);
  as('teacher');
  await success('PUT', path, { ready: true });
  const secondTab = addSocket(['teacher:1']);
  await hub.trackConnection(1, secondTab);
  await hub.webSocketClose(sockets[2], 1000, '', true);
  assert.equal(storage.alarmAt, now + 120_000);
  await hub.webSocketClose(secondTab, 1000, '', true);
  assert.equal(storage.alarmAt, now + 60_000);

  now += 45_000;
  const reconnected = addSocket(['teacher:1']);
  await hub.trackConnection(1, reconnected);
  now += 15_000;
  await hub.alarm();
  assert.equal(database.prepare('SELECT ready FROM teacher_readiness WHERE teacher_id=1').get().ready, 1);
  await hub.webSocketClose(reconnected, 1000, '', true);
  now += 59_000;
  await hub.alarm();
  assert.equal(database.prepare('SELECT ready FROM teacher_readiness WHERE teacher_id=1').get().ready, 1);
  now += 1000;
  await hub.alarm();
  assert.equal(database.prepare('SELECT ready FROM teacher_readiness WHERE teacher_id=1').get().ready, 0);
  const lateReconnect = addSocket(['teacher:1']);
  await hub.trackConnection(1, lateReconnect);
  hub.webSocketMessage(lateReconnect, 'ping');
  assert.equal((await success('GET', path))[0].ready, 0);
  assert.equal((await success('PUT', path, { ready: true })).ready, 1);
});

test('an abnormal disconnect uses the heartbeat deadline; legacy Ready rows are tracked without manual renewal', async (t) => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const { database, sockets, hub, storage } = await setup(t);
  database.prepare('INSERT INTO teacher_readiness (teacher_id, ready, changed_at, change_id) VALUES (1,1,?,?)').run(new Date().toISOString(), 'legacy-ready');
  await hub.trackConnection(0);
  assert.equal(storage.alarmAt, now + 120_000);
  now += 30_000;
  hub.webSocketMessage(sockets[2], 'ping');
  now += 10_000;
  await hub.webSocketClose(sockets[2], 1006, '', false);
  assert.equal(storage.alarmAt, now + 110_000);
  now += 110_000;
  await hub.alarm();
  assert.equal(database.prepare('SELECT ready FROM teacher_readiness WHERE teacher_id=1').get().ready, 0);
});

test('a delayed alarm cannot let a late reconnect or heartbeat revive the expired check-in', async (t) => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const { as, database, success, sockets, hub, storage, addSocket } = await setup(t);
  as('teacher');
  await success('PUT', path, { ready: true });
  now += 121_000;
  hub.webSocketMessage(sockets[2], 'ping');
  assert.equal(sockets[2].readyState, 3);
  const reconnected = addSocket(['teacher:1']);
  await hub.trackConnection(1, reconnected);
  assert.equal((await success('GET', path))[0].ready, 0);
  assert.equal(storage.alarmAt, null);
  assert.equal(database.prepare("SELECT COUNT(*) AS n FROM notifications WHERE message LIKE '%automatically Not ready%'").get().n, 2);
  assert.equal((await success('PUT', path, { ready: true })).ready, 1);
});
