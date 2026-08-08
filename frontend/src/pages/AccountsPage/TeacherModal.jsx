import { useState, useEffect } from 'react';
import Modal from '../../components/ui/Modal.jsx';
import PasswordField from '../../components/ui/PasswordField.jsx';
import { useToast } from '../../context/ToastProvider.jsx';
import { normalizeAccountStatus } from '../../lib/accountStatus.js';

// Teacher color choices (legacy account-color-choices).
const COLORS = [
  ['#2563eb', 'Blue'],
  ['#16a34a', 'Green'],
  ['#7c3aed', 'Purple'],
  ['#ea580c', 'Orange'],
  ['#dc2626', 'Red'],
  ['#0891b2', 'Teal'],
  ['#be185d', 'Pink'],
];

export default function TeacherModal({ open, onClose, teacher, isUsernameTaken, onSave }) {
  const toast = useToast();
  const [fullname, setFullname] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [color, setColor] = useState('#2563eb');
  const [invalid, setInvalid] = useState({});
  const [busy, setBusy] = useState(false);
  const editId = teacher ? teacher.id : '';

  useEffect(() => {
    if (open) {
      setFullname(teacher?.fullname || '');
      setUsername(teacher?.username || '');
      setPassword('');
      setColor(teacher?.color || '#2563eb');
      setInvalid({});
      setBusy(false);
    }
  }, [open, teacher]);

  const mark = (k) => setInvalid((p) => ({ ...p, [k]: true }));
  const clearMark = (k) => setInvalid((p) => ({ ...p, [k]: false }));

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
      color,
      status: teacher ? normalizeAccountStatus(teacher.status) : 'Active',
    };
    if (password) payload.password = password;
    try {
      await onSave(payload, !!editId);
    } catch (e) {
      if (/username/i.test(e.message || '')) mark('username');
      toast('Error: ' + (e.message || 'Could not save teacher'));
    } finally {
      setBusy(false);
    }
  };

  const cls = (k) => 'form-control' + (invalid[k] ? ' required-error' : '');

  return (
    <Modal open={open} onClose={onClose} title={teacher ? 'Edit Teacher' : 'Add Teacher'}>
      <div className="modal-body">
        <div className="form-row">
          <div className="form-group">
            <label>Full Name</label>
            <input
              type="text"
              className={cls('fullname')}
              placeholder="e.g. Maria Santos"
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
              placeholder="e.g. msantos"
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
            placeholder={teacher ? 'Leave blank to keep unchanged' : 'Enter password'}
            className={cls('password')}
          />
        </div>
        <div className="form-group">
          <label>Color</label>
          <div className="color-choice-list">
            {COLORS.map(([hex, label]) => (
              <button
                type="button"
                key={hex}
                className={'color-choice' + (color === hex ? ' active' : '')}
                onClick={() => setColor(hex)}
              >
                <span>{label}</span>
                <span className="color-swatch" style={{ background: hex }}></span>
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="modal-footer">
        <button className="btn btn-secondary" onClick={onClose}>
          Cancel
        </button>
        <button className="btn btn-primary" onClick={save} disabled={busy}>
          {busy ? 'Saving...' : 'Save Teacher'}
        </button>
      </div>
    </Modal>
  );
}
