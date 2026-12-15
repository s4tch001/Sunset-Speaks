import { DatabaseSync, backup } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, statSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';

const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const day = value => String(value || '').slice(0, 10);
function valid(date) {
  return /^\d{4}-\d\d-\d\d$/.test(date) && Number.isFinite(Date.parse(date))
    && new Date(date).toISOString().startsWith(date);
}
const order = (a,b) => a.issue.localeCompare(b.issue) || a.created.localeCompare(b.created) || a.id-b.id;
const chronological = (a,b) => a.date.localeCompare(b.date) || a.id-b.id;
const sum = (items, fn) => items.reduce((v,item) => v + fn(item), 0);

function inspect(student_id, lines, usage, scheduleMap, reports, pending, counts) {
  const issues = new Set();
  const moves = [];
  const balances = [];
  const receipts = new Map();
  const byId = new Map();
  const state = [lines, usage.map(u => [u, scheduleMap.get(u.schedule_id),
    reports.get(u.schedule_id), pending.get(u.schedule_id), counts.get(u.schedule_id)])];
  for (const t of lines) {
    if (['monthly-fee','monthly-fee-payment','cancel-monthly-fee'].includes(t.type)) continue;
    const line = { id:t.id, issue:t.date || day(t.created_at), created:t.created_at || '',
      total:t.total_classes, before:t.remaining_classes, rows:[], receipt:t.receipt_no };
    if (!line.receipt || !Number.isSafeInteger(line.total) || !Number.isSafeInteger(line.before))
      issues.add('Invalid receipt or count on line ' + t.id);
    if (!receipts.has(line.receipt)) receipts.set(line.receipt, []);
    receipts.get(line.receipt).push(line);
    byId.set(line.id, line);
  }
  for (const u of usage) {
    const line = byId.get(u.transaction_id);
    if (!line) {
      if (!lines.some(t=>t.id===u.transaction_id))
        issues.add('Missing transaction for usage ' + u.id);
      continue;
    }
    const s = scheduleMap.get(u.schedule_id);
    if (!s || s.student_id !== student_id || s.cancelled || s.trial || !valid(s.date)
        || counts.get(u.schedule_id)!==1 || (u.date && u.date!==s.date)
        || ![0,1].includes(u.charged) || (reports.get(u.schedule_id)?.length || 0)>u.charged)
      issues.add('Check schedule or charge for usage ' + u.id);
    line.rows.push({...u, date:s?.date || ''});
  }
  const groups = [];
  for (const lines of receipts.values()) {
    const funding = lines.filter(l => l.total>0).sort(order);
    for (const l of lines) {
      if (l.total-sum(l.rows,u=>u.charged)!==l.before || l.rows.length>Math.max(0,l.total))
        issues.add('Unexplained balance or excess on line ' + l.id);
    }
    if (!funding.length || funding.some(l=>!valid(l.issue) || !valid(day(l.created))))
      issues.add('Missing funding or dates for ' + lines[0].receipt);
    else groups.push({...funding[0], funding, capacity:sum(lines,l=>l.total)});
  }
  groups.sort(order);
  // Keep the earliest classes within signed capacity. Later receipts may
  // themselves overflow after receiving older classes, so process in order.
  if (!issues.size) for (const [index,g] of groups.entries()) {
    const rows = g.funding.flatMap(l=>l.rows).sort(chronological);
    if (g.capacity<0) issues.add('Negative funding for ' + g.receipt);
    for (const u of rows.slice(Math.max(0,g.capacity))) {
      const source = byId.get(u.transaction_id);
      if (pending.get(u.schedule_id)?.some(p=>p.status!=='cancelled')) {
        issues.add('Pending charge history for usage ' + u.id);
        continue;
      }
      let target;
      for (const next of groups.slice(index+1)) {
        if (next.capacity<=0) continue;
        target = next.funding.find(l=>order(source,l)<0 && l.issue<=u.date &&
          day(l.created)<u.date && l.rows.filter(r=>chronological(r,u)<0).length<l.total);
        if (target) break;
      }
      if (!target) {
        issues.add('No eligible later funding for usage ' + u.id);
        continue;
      }
      source.rows.splice(source.rows.indexOf(u),1);
      target.rows.push(u);
      moves.push({usage_id:u.id, from:source.id, to:target.id, date:u.date, charged:u.charged});
      u.transaction_id=target.id;
    }
  }
  for (const l of byId.values()) {
    if (l.rows.length>Math.max(0,l.total)) issues.add('Check allocation on line ' + l.id);
    const after = l.total-sum(l.rows,u=>u.charged);
    if (after!==l.before) balances.push({id:l.id,before:l.before,after});
  }
  if (issues.size) moves.length=balances.length=0;
  return {student_id, status:issues.size?'review':moves.length?'ready':'clean',
    issues:[...issues], moves, balances, fingerprint:hash([state,moves,balances])};
}

function group(rows,key) {
  const result = new Map();
  for (const row of rows) {
    if (!result.has(row[key])) result.set(row[key],[]);
    result.get(row[key]).push(row);
  }
  return result;
}

export function audit(db, studentId) {
  const all = sql=>db.prepare(sql).all();
  const tables = new Set(all("SELECT name FROM sqlite_schema WHERE type='table'").map(t=>t.name));
  const optional = table=>group(tables.has(table)?all('SELECT * FROM '+table+' ORDER BY rowid'):[], 'schedule_id');
  const reports = optional('reports'), pending = optional('pending_class_charges');
  const schedules = new Map(all('SELECT * FROM schedules').map(s=>[s.id,s]));
  const lines = group(all('SELECT * FROM class_transactions ORDER BY id'),'student_id');
  const rows = all('SELECT u.*, t.student_id AS owner FROM class_usage u LEFT JOIN class_transactions t ON t.id=u.transaction_id ORDER BY u.id');
  const counts = new Map();
  for (const u of rows) {
    if (u.owner==null) u.owner=schedules.get(u.schedule_id)?.student_id ?? 0;
    counts.set(u.schedule_id,(counts.get(u.schedule_id)||0)+1);
  }
  const usages = group(rows,'owner');
  return [...new Set([...lines.keys(),...usages.keys()])]
    .filter(id=>studentId===undefined || id===studentId)
    .map(id=>inspect(id,lines.get(id)||[],usages.get(id)||[],schedules,reports,pending,counts));
}

function writable(file) {
  if (!/\.(sqlite3?|db)$/i.test(file) || !statSync(file).isFile() || /^[/\\]{2}/.test(realpathSync(file)))
    throw Error('Use an existing local SQLite copy (.db, .sqlite or .sqlite3)');
  const db = new DatabaseSync(file);
  try {
    db.exec('BEGIN IMMEDIATE');
    if (db.prepare("SELECT 1 FROM sqlite_schema WHERE type='trigger' AND tbl_name IN ('class_usage','class_transactions')").get())
      throw Error('Review update triggers before reconciliation');
    return db;
  } catch (e) { db.close(); throw e; }
}

function change(db,plan,reverse=false) {
  const link = db.prepare('UPDATE class_usage SET transaction_id=? WHERE id=? AND transaction_id=? AND charged=?');
  const count = db.prepare('UPDATE class_transactions SET remaining_classes=? WHERE id=? AND remaining_classes=? AND student_id=?');
  for (const {usage_id,from,to,charged} of reverse?[...plan.moves].reverse():plan.moves) {
    if (link.run(reverse?from:to,usage_id,reverse?to:from,charged).changes!==1)
      throw Error('Stale usage');
  }
  for (const {id,before,after} of plan.balances) {
    if (count.run(reverse?before:after,id,reverse?after:before,plan.student_id).changes!==1)
      throw Error('Stale balance');
  }
}

export async function applyPlan(file, reviewed, backupPath) {
  const db = writable(file);
  try {
    const [plan] = audit(db,reviewed.student_id);
    if (!Number.isSafeInteger(reviewed.student_id) || reviewed.student_id<=0 ||
        !plan || plan.status!=='ready' || plan.fingerprint!==reviewed.fingerprint)
      throw Error('Stale fingerprint or plan is not ready');
    if (!backupPath || /-(wal|shm|journal)$/i.test(backupPath)) throw Error('Provide a new backup path');
    writeFileSync(backupPath,'',{flag:'wx',mode:0o600});
    // The writer lock keeps the separate read connection on the audited state.
    const reader = new DatabaseSync(file,{readOnly:true});
    try { await backup(reader,backupPath); } finally { reader.close(); }
    change(db,plan);
    const [after] = audit(db,plan.student_id);
    if (after.status!=='clean') throw Error('Post-apply audit failed');
    const rollback = {...plan,afterFingerprint:after.fingerprint};
    writeFileSync(backupPath+'.rollback.json',JSON.stringify(rollback,null,2),{flag:'wx',mode:0o600});
    db.exec('COMMIT');
    return rollback;
  } finally { db.close(); }
}

export function rollbackPlan(file, rollback) {
  const db = writable(file);
  try {
    const [after] = audit(db,rollback.student_id);
    if (!after || after.status!=='clean' || after.fingerprint!==rollback.afterFingerprint)
      throw Error('Stale rollback fingerprint');
    change(db,rollback,true);
    const [before] = audit(db,rollback.student_id);
    if (before.status!=='ready' || before.fingerprint!==rollback.fingerprint ||
        hash([before.moves,before.balances])!==hash([rollback.moves,rollback.balances]))
      throw Error('Rollback does not reproduce original plan');
    db.exec('COMMIT');
    return before;
  } finally { db.close(); }
}

function readAudit(file,id) {
  const sql = /\.sql$/i.test(file);
  const db = sql ? new DatabaseSync(':memory:') : new DatabaseSync(file,{readOnly:true});
  try {
    if (sql) {
      db.setAuthorizer(action=>action===24 ? 1 : 0); // SQLite ATTACH is forbidden.
      db.exec(readFileSync(file,'utf8'));
    }
    db.exec('PRAGMA query_only=ON');
    return audit(db,id);
  } finally { db.close(); }
}

if (process.argv[1] && resolve(process.argv[1])===import.meta.filename) {
  const [cmd,file,arg,fp,dest,...extra] = process.argv.slice(2);
  const id = arg===undefined?undefined:Number(arg);
  let result;
  if (cmd==='audit' && file && !fp && (arg===undefined || Number.isSafeInteger(id)))
    result = readAudit(file,id);
  else if (cmd==='apply' && id>0 && fp && dest && !extra.length)
    result = await applyPlan(file,{student_id:id,fingerprint:fp},dest);
  else if (cmd==='rollback' && file && arg && !fp)
    result = rollbackPlan(file,JSON.parse(readFileSync(arg,'utf8')));
  else throw Error('Expected audit FILE [ID], apply FILE ID FINGERPRINT BACKUP or rollback FILE ROLLBACK_JSON');
  console.log(JSON.stringify(result,null,2));
}
