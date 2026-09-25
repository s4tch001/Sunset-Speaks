import { useState, useEffect } from 'react';
import { apiFetch } from '../../lib/apiClient.js';
import { useToast } from '../../context/ToastProvider.jsx';
import { useConfirm } from '../../context/ConfirmProvider.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { DEV_TABLES } from './remainingConstants.js';

// Dev Tools — master admin only. Clear table data (legacy renderDevToolsTab +
// clearCheckedDevTables). Destructive: deletes rows only, keeps admin accounts.
export default function RemainingDevTools() {
  const toast = useToast();
  const showConfirm = useConfirm();
  const { isMasterAdmin } = useAuth();
  const [checked, setChecked] = useState(() => new Set());
  const [busy, setBusy] = useState(false);
  const [hideDev, setHideDev] = useState(false);
  const [hideDevSaving, setHideDevSaving] = useState(false);
  const [maintenance, setMaintenance] = useState(false);
  const [maintenanceSaving, setMaintenanceSaving] = useState(false);

  const master = isMasterAdmin();

  // Load the "hide dev from logs" + maintenance settings (master only).
  useEffect(() => {
    if (!master) return;
    let alive = true;
    apiFetch('/dev/log-settings')
      .then((d) => alive && setHideDev(!!(d && d.hide_dev_logs)))
      .catch(() => {});
    apiFetch('/dev/maintenance')
      .then((d) => alive && setMaintenance(!!(d && d.maintenance)))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [master]);

  const toggleMaintenance = async () => {
    const next = !maintenance;
    setMaintenanceSaving(true);
    setMaintenance(next); // optimistic
    try {
      await apiFetch('/dev/maintenance', 'POST', { on: next });
      toast(next ? 'Maintenance mode is ON — everyone except devpau is redirected.' : 'Maintenance mode is OFF — the site is back online.');
    } catch (e) {
      setMaintenance(!next); // revert on failure
      toast('Could not update maintenance mode: ' + (e.message || String(e)));
    } finally {
      setMaintenanceSaving(false);
    }
  };

  const toggleHideDev = async () => {
    const next = !hideDev;
    setHideDevSaving(true);
    setHideDev(next); // optimistic
    try {
      await apiFetch('/dev/log-settings', 'POST', { hide: next });
      toast(next ? 'Dev activity is now hidden from the logs.' : 'Dev activity is now shown in the logs.');
    } catch (e) {
      setHideDev(!next); // revert on failure
      toast('Could not update the setting: ' + (e.message || String(e)));
    } finally {
      setHideDevSaving(false);
    }
  };

  if (!master) {
    return (
      <>
        <div className="filter-bar">
          <span className="filter-label">Clear table data for a clean slate. Actions cannot be undone.</span>
        </div>
        <div className="notif-empty">Only the master admin can use Dev Tools.</div>
      </>
    );
  }

  const toggle = (table) =>
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(table)) next.delete(table);
      else next.add(table);
      return next;
    });

  const clear = async () => {
    const tables = DEV_TABLES.filter((t) => checked.has(t.table));
    if (!tables.length) {
      toast('Select at least one table to clear.');
      return;
    }
    const labels = tables.map((t) => t.label);
    const ok = await showConfirm({
      title: 'Clear the selected data?',
      message: 'This permanently deletes ALL rows in: ' + labels.join(', ') + '. This cannot be undone.',
      okText: 'Clear',
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    let okCount = 0;
    let fail = 0;
    for (const t of tables) {
      try {
        await apiFetch('/dev/clear-table', 'POST', { table: t.table });
        okCount++;
      } catch (e) {
        fail++;
      }
    }
    toast(fail ? `${okCount} cleared, ${fail} failed` : 'Cleared: ' + labels.join(', '));
    setChecked(new Set());
    setBusy(false);
  };

  return (
    <div className="remaining-devtools-stack">
      <div className="filter-bar">
        <span className="filter-label">
          Clear table data for a clean slate. Admin accounts are kept. Actions cannot be undone.
        </span>
      </div>
      <div className="card">
        <div
          style={{
            display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center',
            justifyContent: 'space-between', marginBottom: 14,
          }}
        >
          <div>
            <div className="page-title" style={{ margin: 0 }}>
              Clear Table Data
            </div>
            <p className="page-sub" style={{ margin: '4px 0 0' }}>
              Check the tables to wipe, then click Clear. Deletes rows only — admin accounts and permissions stay intact.
              Clearing <strong>Sessions</strong> signs out everyone (incl. “Remember Me”), so they must log in again.
            </p>
          </div>
          <button className="btn btn-danger" onClick={clear} disabled={busy}>
            <i className="fa-solid fa-trash-can"></i> {busy ? 'Clearing...' : 'Clear'}
          </button>
        </div>
        <div className="dev-table-list" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {DEV_TABLES.map((t) => (
            <label
              key={t.table}
              className="dev-table-row"
              style={{
                cursor: 'pointer', display: 'flex', alignItems: 'center',
                justifyContent: 'space-between', gap: 12, padding: '11px 14px',
                border: '1px solid var(--border)', borderRadius: 'var(--radius)', background: 'var(--surface)',
              }}
            >
              <span className="dev-table-name" style={{ fontWeight: 600 }}>
                <i className={'fa-solid ' + t.icon} style={{ marginRight: 8, color: 'var(--text3)' }}></i>
                {t.label}
              </span>
              <input
                type="checkbox"
                checked={checked.has(t.table)}
                onChange={() => toggle(t.table)}
                style={{ width: 18, height: 18, flexShrink: 0 }}
              />
            </label>
          ))}
        </div>
      </div>

      <div className="card">
        <div className="page-title" style={{ margin: 0 }}>
          Log Privacy
        </div>
        <p className="page-sub" style={{ margin: '4px 0 14px' }}>
          When enabled, the developer account (devpau) is hidden from the Activity Logs. Toggling this is itself never logged.
        </p>
        <label
          className="dev-table-row"
          style={{
            cursor: 'pointer', display: 'flex', alignItems: 'center',
            justifyContent: 'space-between', gap: 12, padding: '11px 14px',
            border: '1px solid var(--border)', borderRadius: 'var(--radius)', background: 'var(--surface)',
          }}
        >
          <span className="dev-table-name" style={{ fontWeight: 600 }}>
            <i className="fa-solid fa-user-secret" style={{ marginRight: 8, color: 'var(--text3)' }}></i>
            Hide developer (devpau) from Activity Logs
          </span>
          <input
            type="checkbox"
            checked={hideDev}
            onChange={toggleHideDev}
            disabled={hideDevSaving}
            style={{ width: 18, height: 18, flexShrink: 0 }}
          />
        </label>
      </div>

      <div className="card">
        <div className="page-title" style={{ margin: 0 }}>
          Maintenance Mode
        </div>
        <p className="page-sub" style={{ margin: '4px 0 14px' }}>
          When ON, everyone is redirected to the maintenance page — except you (devpau). Takes effect for all logged-in users instantly.
        </p>
        <label
          className="dev-table-row"
          style={{
            cursor: 'pointer', display: 'flex', alignItems: 'center',
            justifyContent: 'space-between', gap: 12, padding: '11px 14px',
            border: '1px solid ' + (maintenance ? 'var(--red)' : 'var(--border)'),
            borderRadius: 'var(--radius)', background: 'var(--surface)',
          }}
        >
          <span className="dev-table-name" style={{ fontWeight: 600 }}>
            <i className="fa-solid fa-screwdriver-wrench" style={{ marginRight: 8, color: maintenance ? 'var(--red)' : 'var(--text3)' }}></i>
            Put the site under maintenance
            {maintenance && <span style={{ marginLeft: 8, fontSize: 12, color: 'var(--red)', fontWeight: 700 }}>ON</span>}
          </span>
          <input
            type="checkbox"
            checked={maintenance}
            onChange={toggleMaintenance}
            disabled={maintenanceSaving}
            style={{ width: 18, height: 18, flexShrink: 0 }}
          />
        </label>
      </div>
    </div>
  );
}
