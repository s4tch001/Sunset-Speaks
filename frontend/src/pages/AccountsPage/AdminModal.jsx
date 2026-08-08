import { useState, useEffect } from 'react';
import Modal from '../../components/ui/Modal.jsx';
import PasswordField from '../../components/ui/PasswordField.jsx';
import { useToast } from '../../context/ToastProvider.jsx';
import { normalizeAccountStatus } from '../../lib/accountStatus.js';

export default function AdminModal({ open, onClose, admin, isUsernameTaken, onSave }) {
  const toast = useToast();
  const [fullname, setFullname] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [invalid, setInvalid] = useState({});
  const [busy, setBusy] = useState(false);
  const editId = admin ? admin.id : '';

  useEffect(() => {
    if (open) {
      setFullname(admin?.fullname || '');
      setUsername(admin?.username || '');
      setPassword('');
      setInvalid({});
      setBusy(false);
    }
  }, [open, admin]);

  const clearMark = (k) => setInvalid((p) => ({ ...p, [k]: false }));
  const mark = (k) => setInvalid((p) => ({ ...p, [k]: true }));

  const save = async () => {
    const inv = {};
    if (!fullname.trim()) inv.fullname = true;
    if (!username.trim()) inv.username = true;
    if (!editId && !password.trim()) inv.password = true;
    let usernameMsgShown = false;
    if (username.trim() && isUsernameTaken(username, editId) && !inv.username) {
      inv.username = true;
      toast('Username already exists in teacher/admin accounts.');
      usernameMsgShown = true;
    }
    setInvalid(inv);
    if (Object.keys(inv).length) {
      if (!usernameMsgShown) toast('Please complete the highlighted required fields.');
      return;
    }
    setBusy(true);
    const payload = {
      fullname: fullname.trim(),
      username: username.trim(),
      status: admin ? normalizeAccountStatus(admin.status) : 'Active',
    };
    if (password) payload.password = password;
    try {
      await onSave(payload, !!editId);
    } catch (e) {
      if (/username/i.test(e.message || '')) mark('username');
      toast('Error: ' + (e.message || 'Could not save admin'));
    } finally {
      setBusy(false);
    }
  };

  const cls = (k) => 'form-control' + (invalid[k] ? ' required-error' : '');

  return (
    <Modal open={open} onClose={onClose} title={admin ? 'Edit Admin' : 'Add Admin'}>
      <div className="modal-body">
        <div className="form-row">
          <div className="form-group">
            <label>Full Name</label>
            <input
              type="text"
              className={cls('fullname')}
              placeholder="e.g. Admin User"
              value={fullname}
              onChange={(e) => {
                setFullname(e.target.value);
                clearMark('fullname');
              }}
            />
          </div>
          <div className="form-group">
            <label>Username</label>
            <input
              type="text"
              className={cls('username')}
              placeholder="e.g. admin2"
              value={username}
              onChange={(e) => {
                setUsername(e.target.value);
                clearMark('username');
              }}
            />
          </div>
        </div>
        <div className="form-group">
          <label>Password</label>
          <PasswordField
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              clearMark('password');
            }}
            placeholder={admin ? 'Leave blank to keep unchanged' : 'Enter password'}
            className={cls('password')}
          />
        </div>
      </div>
      <div className="modal-footer">
        <button className="btn btn-secondary" onClick={onClose}>
          Cancel
        </button>
        <button className="btn btn-primary" onClick={save} disabled={busy}>
          {busy ? 'Saving...' : 'Save Admin'}
        </button>
      </div>
    </Modal>
  );
}
