import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createWorkerHarness } from './worker-harness.mjs';
import { reportImageEntries, reportImageFields } from '../frontend/src/lib/reportImages.js';

const start = 'https://worker.test/files/reports/start.webp';
const end = 'reports/end.png';
const general = 'https://pub-c35adffb9f7e4748afc1fb60d8ab4c78.r2.dev/reports/old.jpg';
const complete = { images: [start, end], image_groups: ['start', 'end'] };

async function setup(t) {
  const h = await createWorkerHarness(t);
  const date = '2026-04-02';
  await h.success('POST', '/class-transactions', {
    student_id: 1, type: 'purchase', receipt_no: '2026-001', total_classes: 3, date,
  });
  const { id } = await h.success('POST', '/schedules', {
    teacher_id: 1, student_id: 1, date, timeslot: '14:00 - 14:25',
  });
  h.database.exec("UPDATE sessions SET role='teacher'");
  h.env.BUCKET = { head: async (key) => ['reports/start.webp', end].includes(key) ? { key } : null };
  return { ...h, body: { teacher_id: 1, schedule_id: id, date, content: 'Lesson completed.' } };
}

test('incomplete drafts survive rejected submissions, valid submissions and edits preserve categories', async (t) => {
  const { body, request, success, database } = await setup(t);
  await success('POST', '/report-drafts', { ...body, images: [start], image_groups: ['start'] });
  for (const invalid of [
    {}, { images: [general] }, { images: [start], image_groups: ['start'] },
    { images: [end], image_groups: ['end'], absent: true },
    { images: [start, end], image_groups: ['start', 'others'] },
    { images: [start, 'reports/start.webp'], image_groups: ['start', 'end'] },
    { ...complete, images: [start, 'reports/not-uploaded.png'] },
  ]) {
    assert.equal((await request('POST', '/reports', { ...body, ...invalid })).status, 400);
  }
  assert.deepEqual(await success('GET', '/reports'), []);
  assert.equal(database.prepare('SELECT COUNT(*) AS n FROM pending_class_charges').get().n, 0);
  assert.equal(database.prepare('SELECT charged FROM class_usage WHERE schedule_id=?').get(body.schedule_id).charged, 0);
  const [draft] = await success('GET', '/report-drafts');
  assert.deepEqual(reportImageEntries(draft), [{ url: start, group: 'start' }]);
  const { id } = await success('POST', '/reports', { ...body, ...complete });
  assert.deepEqual(await success('GET', '/report-drafts'), []);
  const [original] = await success('GET', '/reports');
  assert.deepEqual(reportImageFields(reportImageEntries(original)), complete);
  assert.equal((await request('PUT', '/reports/' + id, { ...body, images: [general] })).status, 400);
  assert.deepEqual((await success('GET', '/reports'))[0], original);
  const edited = { images: [general, end, start, 'reports/other.jpg'], image_groups: ['general', 'end', 'start', 'others'] };
  await success('PUT', '/reports/' + id, { ...body, ...edited });
  database.exec("UPDATE sessions SET role='admin'");
  assert.deepEqual(reportImageFields(reportImageEntries((await success('GET', '/reports'))[0])), edited);
});

test('legacy report and draft URLs remain general images through a categorized edit', async (t) => {
  const { body, database, success } = await setup(t);
  const { lastInsertRowid: id } = database.prepare(
    'INSERT INTO reports (teacher_id, schedule_id, date, images) VALUES (1, ?, ?, ?)',
  ).run(body.schedule_id, body.date, JSON.stringify([general]));
  await success('POST', '/report-drafts', { ...body, images: [general] });
  for (const path of ['/reports', '/report-drafts']) {
    const [row] = await success('GET', path);
    assert.deepEqual(row.images, [general]);
    assert.deepEqual(reportImageEntries(row), [{ url: general, group: 'general' }]);
  }
  const entries = [...reportImageEntries({ images: [general] }), ...reportImageEntries(complete)];
  await success('PUT', '/reports/' + id, { ...body, ...reportImageFields(entries) });
  assert.deepEqual(reportImageEntries((await success('GET', '/reports'))[0]), entries);
});

test('invalid references, mismatched categories and oversized drafts are rejected without truncation', async (t) => {
  const { body, request, success } = await setup(t);
  for (const bad of [
    { images: ['javascript:alert(1)'] }, { images: ['https://example.org/reports/a.jpg'] },
    { images: ['reports/../other.png'] }, { images: ['reports/unsafe.svg'] },
    { images: [start], image_groups: ['unknown'] }, { images: [start], image_groups: [] },
    { images: Array(31).fill(start) },
  ]) {
    assert.equal((await request('POST', '/report-drafts', { ...body, ...bad })).status, 400);
  }
  const images = Array.from({ length: 30 }, (_, i) => 'reports/image-' + i + '.webp');
  await success('POST', '/report-drafts', { ...body, images });
  assert.deepEqual((await success('GET', '/report-drafts'))[0].images, images);
});

test('teacher deletion cleans up orphan draft uploads but keeps files still referenced elsewhere', async (t) => {
  const { database, success, env } = await createWorkerHarness(t);
  await success('GET', '/report-drafts');
  database.exec("INSERT INTO teachers (id, username, fullname, password) VALUES (2, 'second', 'Second', 'unused')");
  const seed = database.prepare(`INSERT INTO report_drafts (schedule_id, teacher_id, updated_at, images)
    VALUES (?, ?, datetime('now'), ?)`);
  seed.run(101, 1, JSON.stringify([general, { url: start, group: 'start' }, { url: end, group: 'end' }]));
  seed.run(102, 2, JSON.stringify([end]));
  const removed = [];
  env.BUCKET = { delete: async (key) => removed.push(key) };
  await success('DELETE', '/teachers/1');
  assert.deepEqual(removed.sort(), ['reports/old.jpg', 'reports/start.webp']);
});

test('admin preview renders legacy images and only the populated screenshot groups', async (t) => {
  const frontend = createRequire(new URL('../frontend/package.json', import.meta.url));
  const { createServer } = await import(pathToFileURL(frontend.resolve('vite')));
  const { createElement } = frontend('react');
  const { renderToStaticMarkup } = frontend('react-dom/server');
  const previous = globalThis.window;
  globalThis.window = { location: { hostname: 'localhost', search: '' } };
  t.after(() => { globalThis.window = previous; });
  const server = await createServer({
    root: fileURLToPath(new URL('../frontend/', import.meta.url)), logLevel: 'error',
    server: { middlewareMode: true, hmr: false }, appType: 'custom',
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  t.after(() => server.close());
  const { default: Report } = await server.ssrLoadModule('/src/pages/ReportsPage/ClassReportContent.jsx');
  const render = (report) => renderToStaticMarkup(createElement(Report, { schedule: {}, report }));
  const legacy = render({ images: [general] });
  assert.match(legacy, /General images/);
  assert.ok(legacy.includes(general));
  assert.doesNotMatch(legacy, /Start of the Class|End of the Class|Others/);
  const grouped = render(complete);
  assert.match(grouped, /Start of the Class/);
  assert.match(grouped, /End of the Class/);
  assert.doesNotMatch(grouped, /Others|General images/);
  assert.match(render({ images: [general], image_groups: ['others'] }), /Others/);
});
