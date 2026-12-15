# Local receipt reconciliation

Use Node 24.13+ and trusted local exports. Keep backups and audit results private. The tool has no D1 client or deployment step. Audit a SQL dump in memory or open a SQLite file read-only. Omit the student ID to inspect every student with transactions or usage.

```powershell
node scripts/receipt-reconcile.mjs audit export.sql
node scripts/receipt-reconcile.mjs audit copy.sqlite 26
```

Review each move against the original records. The transaction IDs in `from`, `to` and `balances.id` identify individual receipt lines. The tool keeps earliest scheduled usage within each receipt's signed capacity, then moves excess to later funding in issue date, creation and ID order. The receiving line must have been issued by the class date and created before that day. A missing issue date falls back to the creation date. A charged usage can exist without a report. A hold changes only its receipt link. Negative adjustments stay intact.

A `review` result withholds the entire plan. Investigate missing or conflicting links, unexplained balances, pending settlement references and uncertain funding manually. Unattributable orphan usage appears under ID 0. A `clean` result covers these receipt checks only. Audit does not reconstruct missing usage from historical reports.

For a verified `ready` plan, use a disposable existing local SQLite copy and an unused backup filename. Replace FINGERPRINT with the complete hash from that student's audit. SQL dumps cannot be apply or rollback targets.

```powershell
node scripts/receipt-reconcile.mjs apply copy.sqlite 26 FINGERPRINT before.sqlite
node scripts/receipt-reconcile.mjs audit copy.sqlite 26
```

Apply rechecks the plan under a write lock, saves a full backup, updates usage links and remaining counts, then verifies a clean result and writes a rollback map before commit. Preserve both files. To undo only that plan, run the following command. If the audited records have changed, stop and compare with the backup.

```powershell
node scripts/receipt-reconcile.mjs rollback copy.sqlite before.sqlite.rollback.json
```

The module exports `audit(databaseSync, studentId?)` returning an array, `await applyPlan(filename, reviewedPlan, backupPath)` returning the rollback map and `rollbackPlan(filename, rollbackMap)` returning the restored plan.

Run the optional regression against the December 15 project snapshot. The test applies and rolls back Ava's plan on a temporary SQLite copy.

```powershell
$env:SUNSET_RECEIPT_SNAPSHOT = '2026-12-15-ss-ots.sql'
node --test tests/receipt-reconcile.test.mjs
Remove-Item Env:SUNSET_RECEIPT_SNAPSHOT
```
