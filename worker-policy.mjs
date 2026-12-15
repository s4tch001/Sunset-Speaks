export const PERMISSION_KEYS = [
  'view_classes',
  'view_modify',
  'view_remaining',
  'view_receipts',
  'view_yearly',
  'view_permissions',
  'view_logs',
  'notify_low_balance',
];

export function permissionMap(value) {
  return Object.fromEntries(PERMISSION_KEYS.map((key) => [key, !!value]));
}

function readPermissionJson(rawPerms) {
  if (!rawPerms) return null;
  try {
    const parsed = JSON.parse(rawPerms);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function parseStoredPermissions(rawPerms, isMaster) {
  if (isMaster) return permissionMap(true);
  const stored = readPermissionJson(rawPerms);
  const out = permissionMap(false);
  if (!stored) return out;
  for (const key of PERMISSION_KEYS) {
    if (Object.hasOwn(stored, key)) out[key] = stored[key] === true;
  }
  return out;
}

// Existing installs historically defaulted missing keys/rows to allowed. This is
// used once by the schema migration to preserve those admins' effective access;
// normal request-time parsing above is deliberately fail-closed.
export function completeLegacyPermissions(rawPerms, isMaster, hadStoredRow) {
  if (isMaster) return permissionMap(true);
  const stored = readPermissionJson(rawPerms);
  const out = permissionMap(true);
  if (!hadStoredRow || !stored) return out;
  for (const key of PERMISSION_KEYS) {
    if (Object.hasOwn(stored, key)) out[key] = stored[key] === true;
  }
  return out;
}

export function requiredRemainingPermissions(method, path) {
  const verb = String(method || '').toUpperCase();
  const route = String(path || '');
  const policy = (all, any = []) => ({ all: ['view_classes', ...all], any });

  if (route === '/class-transactions' || /^\/class-transactions\/\d+(?:\/remove-slot)?$/.test(route)) {
    return verb === 'GET'
      ? policy([], ['view_modify', 'view_receipts', 'view_yearly'])
      : policy(['view_modify']);
  }
  if (route === '/class-balances') return policy([], ['view_modify', 'view_remaining']);
  if (route === '/annual-summary') return policy(['view_yearly']);
  if (route === '/receipts') return policy(['view_receipts']);
  if (route === '/receipts/next' || route === '/receipts/check' || route === '/receipts/delete') return policy(['view_modify']);
  if (route === '/receipts/edit') return policy([], ['view_modify', 'view_receipts']);
  if (route === '/class-usage' || /^\/class-usage\/\d+$/.test(route)) {
    return verb === 'GET'
      ? policy([], ['view_modify', 'view_receipts'])
      : policy(['view_modify']);
  }
  return null;
}

