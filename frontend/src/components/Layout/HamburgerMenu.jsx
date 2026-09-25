import { useRef, useState } from 'react';
import { useAuth } from '../../context/AuthContext.jsx';
import { useToast } from '../../context/ToastProvider.jsx';
import { useConfirm } from '../../context/ConfirmProvider.jsx';
import { apiFetch } from '../../lib/apiClient.js';
import { useTheme } from '../../context/ThemeProvider.jsx';
import DataBackupModal from './DataBackupModal.jsx';
import LogsModal from './LogsModal.jsx';
import { isNotifSoundEnabled, setNotifSoundEnabled, playNotifSound } from '../../lib/notifSound.js';

// Account drawer: existing preferences and permission-gated tools.
export default function HamburgerMenu({ open, onClose }) {
  const { user, logout, canBackupDatabase, canManageDatabase, myPerm } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const toast = useToast();
  const confirm = useConfirm();
  const fileRef = useRef(null);
  const [backup, setBackup] = useState(null); // null | 'cloud' | 'download'
  const [restoring, setRestoring] = useState(false);
  const [logsOpen, setLogsOpen] = useState(false);
  const [soundOn, setSoundOn] = useState(() => isNotifSoundEnabled());

  const toggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    setNotifSoundEnabled(next);
    if (next) playNotifSound(); // little preview chime when turning it on
    toast(next ? 'Notification sound on' : 'Notification sound off');
  };

  if (!user) return null;
  const initial = (user.fullname || '').charAt(0).toUpperCase();
  const avatarBg = `linear-gradient(135deg,${user.color || '#2563eb'},#0ea5e9)`;
  const showBackup = canBackupDatabase();
  const showManage = canManageDatabase();
  const showLogs = user.role === 'admin' && myPerm('view_logs');
  const isDark = theme === 'dark';
  const roleLabel = user.role === 'admin' ? 'Administrator' : 'Teacher';
  const hasTools = showBackup || showManage || showLogs;

  const handleRestoreFile = async (input) => {
    const files = Array.from(input.files || []);
    input.value = '';
    if (!files.length) return;
    const ok = await confirm({
      title: 'Restore data?',
      message: `Restore ${files.length} SQL file${files.length === 1 ? '' : 's'}? This will merge imported data into the current database.`,
      lines: [
        { label: 'Files Selected', value: String(files.length) },
        { label: 'Restore Mode', value: 'Merge imported data into current database' },
      ],
      okText: 'Restore',
      danger: true,
    });
    if (!ok) return;
    setRestoring(true);
    try {
      const sqlFiles = await Promise.all(files.map((file) => file.text()));
      await apiFetch('/backup/restore', 'POST', { files: sqlFiles });
      onClose();
      toast('Database restored. The app will reload in 7 seconds.');
      setTimeout(() => window.location.reload(), 7000);
    } catch (e) {
      toast('Restore failed: ' + (e.message || String(e)));
    } finally {
      setRestoring(false);
    }
  };

  const chevron = <i className="fa-solid fa-chevron-right ham-row-chevron" aria-hidden="true"></i>;

  return (
    <div
      className={'hamburger-menu' + (open ? ' open' : '')}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="ham-panel" role="dialog" aria-modal="true" aria-label="Account menu">
        <div className="ham-header">
          <div className="ham-avatar" style={{ background: avatarBg }}>
            {initial}
          </div>
          <div className="ham-id">
            <div className="ham-name">{user.fullname}</div>
            {user.username && <div className="ham-username">{user.username}</div>}
            <span className="ham-role">{roleLabel}</span>
          </div>
          <button className="ham-close" onClick={onClose} aria-label="Close">
            <i className="fa-solid fa-xmark" aria-hidden="true"></i>
          </button>
        </div>

        <div className="ham-scroll">
          {/* Preferences */}
          <div className="ham-section">
            <div className="ham-section-label">Preferences</div>
            <button className="ham-row" onClick={() => { toggleTheme(); onClose(); }}>
              <span className="ham-row-icon">
                <i className={'fa-solid ' + (isDark ? 'fa-sun' : 'fa-moon')} aria-hidden="true"></i>
              </span>
              <span className="ham-row-label">Theme</span>
              <span className="ham-row-state">{isDark ? "Dark" : "Light"}</span>
            </button>
            <button className="ham-row" onClick={toggleSound} aria-pressed={soundOn}>
              <span className="ham-row-icon">
                <i className={'fa-solid ' + (soundOn ? 'fa-volume-high' : 'fa-volume-xmark')} aria-hidden="true"></i>
              </span>
              <span className="ham-row-label">Notification Sound</span>
              <span className="ham-row-state">{soundOn ? "On" : "Off"}</span>
            </button>
          </div>

          {/* Master / admin tools */}
          {hasTools && (
            <div className="ham-section">
              <div className="ham-section-label">Tools</div>
              {showBackup && (
                <button className="ham-row" onClick={() => setBackup('cloud')}>
                  <span className="ham-row-icon">
                    <i className="fa-solid fa-cloud-arrow-up" aria-hidden="true"></i>
                  </span>
                  <span className="ham-row-label">Backup Data to Cloud</span>
                  {chevron}
                </button>
              )}
              {showManage && (
                <button className="ham-row" onClick={() => setBackup('download')}>
                  <span className="ham-row-icon">
                    <i className="fa-solid fa-download" aria-hidden="true"></i>
                  </span>
                  <span className="ham-row-label">Download Data</span>
                  {chevron}
                </button>
              )}
              {showManage && (
                <button className="ham-row" onClick={() => fileRef.current?.click()} disabled={restoring}>
                  <span className="ham-row-icon">
                    <i className="fa-solid fa-rotate-left" aria-hidden="true"></i>
                  </span>
                  <span className="ham-row-label">{restoring ? "Restoring..." : "Restore Data"}</span>
                  {restoring ? <span className="spinner"></span> : chevron}
                </button>
              )}
              {showLogs && (
                <button className="ham-row" onClick={() => setLogsOpen(true)}>
                  <span className="ham-row-icon">
                    <i className="fa-solid fa-clock-rotate-left" aria-hidden="true"></i>
                  </span>
                  <span className="ham-row-label">View Activity Logs</span>
                  {chevron}
                </button>
              )}
            </div>
          )}
        </div>

        {showManage && (
          <input
            ref={fileRef}
            type="file"
            multiple
            accept=".sql,application/sql,text/plain"
            onChange={(e) => handleRestoreFile(e.target)}
            style={{ display: 'none' }}
          />
        )}

        <div className="ham-footer">
          <button
            className="ham-signout"
            onClick={() => {
              onClose();
              logout();
            }}
          >
            <i className="fa-solid fa-arrow-right-from-bracket" aria-hidden="true"></i>
            Sign Out
          </button>
        </div>
      </div>

      <DataBackupModal open={!!backup} mode={backup || 'download'} onClose={() => setBackup(null)} />
      {showLogs && <LogsModal open={logsOpen} onClose={() => setLogsOpen(false)} />}
    </div>
  );
}
