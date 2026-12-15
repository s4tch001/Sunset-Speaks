import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import worker from '../worker.js';

const schema = await readFile(new URL('../schema.sql', import.meta.url), 'utf8');
const token = 'worker-test-admin';

function prepared(database, sql, params = []) {
  const statement = {
    bind: (...values) => prepared(database, sql, values),
    async first(column) {
      const row = database.prepare(sql).get(...params);
      return row === undefined ? null : column === undefined ? { ...row } : row[column];
    },
    async all() {
      return statement.execute();
    },
    async run() {
      return statement.execute();
    },
    execute() {
      const query = database.prepare(sql);
      if (query.columns().length) {
        return { success: true, results: query.all(...params).map((row) => ({ ...row })), meta: {} };
      }
      const { changes, lastInsertRowid } = query.run(...params);
      return { success: true, results: [], meta: { changes, last_row_id: lastInsertRowid } };
    },
  };
  return statement;
}

export function sqliteD1(database) {
  return {
    prepare: (sql) => prepared(database, sql),
    async batch(statements) {
      database.exec('SAVEPOINT d1_batch');
      try {
        const results = statements.map((statement) => statement.execute());
        database.exec('RELEASE d1_batch');
        return results;
      } catch (error) {
        database.exec('ROLLBACK TO d1_batch');
        database.exec('RELEASE d1_batch');
        throw error;
      }
    },
  };
}

export async function createWorkerHarness(t) {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  database.exec(schema);
  database.exec(`
    INSERT INTO admins (id, username, password, fullname, is_master)
      VALUES (1, 'test-admin', 'unused', 'Test Admin', 1);
    INSERT INTO teachers (id, username, password, fullname)
      VALUES (1, 'test-teacher', 'unused', 'Test Teacher');
    INSERT INTO students (id, name) VALUES (1, 'Test Student');
  `);
  database.prepare(`
    INSERT INTO sessions (token, role, user_id, expires_at)
    VALUES (?, 'admin', 1, datetime('now', '+1 day'))
  `).run(token);
  const env = { DB: sqliteD1(database) };

  async function request(method, path, body, { authenticated = true } = {}) {
    const headers = {};
    if (authenticated) headers.Authorization = `Bearer ${token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const background = [];
    const response = await worker.fetch(
      new Request(new URL(path, 'https://worker.test'), {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
      env,
      { waitUntil: (promise) => background.push(promise) },
    );
    await Promise.all(background);
    return { status: response.status, body: await response.json() };
  }

  async function success(method, path, body) {
    const result = await request(method, path, body);
    assert.ok(result.status >= 200 && result.status < 300, JSON.stringify(result));
    return result.body;
  }

  // Exercise the Worker migrations before inserting fixtures for historical rows.
  await success('GET', '/class-transactions');
  const bootstrap = await success('POST', '/schedules', {
    teacher_id: 1,
    student: 'Test Trial',
    date: '2026-01-01',
    timeslot: '12:00 - 12:25',
    trial: true,
  });
  await success('DELETE', `/schedules/${bootstrap.id}`);

  return { database, env, request, success };
}
