import { normalizeAccountStatus } from '../../lib/accountStatus.js';

// Green (Active) / yellow (End of Contract) / red (Inactive | Login Blocked) status badge —
// matches legacy renderAccountStatusBadge, plus the End-of-Contract state.
export default function StatusBadge({ account, status }) {
  const s = normalizeAccountStatus(account ? account.status : status);
  const cls = s === 'Active' ? 'badge-green' : s === 'End of Contract' ? 'badge-yellow' : 'badge-red';
  return <span className={'badge ' + cls}>{s}</span>;
}
