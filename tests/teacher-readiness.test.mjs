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
  const sockets = [
    ['admin', 'admin:1'], ['admin', 'admin:2'], ['teacher:1'], ['teacher:2'],
  ].map((tags) => ({ tags, events: [], send(data) { this.events.push(JSON.parse(data)); } }));
  const hub = new NotifHub({ getWebSockets: () => sockets, getTags: (ws) => ws.tags });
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
  return { ...h, as, sockets, hooks };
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
  assert.deepEqual(hooks, [['/webhooks/teacher-readiness', 'POST']]);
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
  assert.equal(hooks.length, 2);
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
