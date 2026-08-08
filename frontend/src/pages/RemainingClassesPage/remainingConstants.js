// Remaining Classes constants — ported from legacy app.js.

export const PERM_LABELS = {
  view_classes: 'Access Classes Tab',
  view_modify: 'Access Modify Remaining Classes',
  view_remaining: 'Access Remaining Classes',
  view_receipts: 'Access Receipts',
  view_yearly: 'Access Annual Report',
  view_permissions: 'Access Permissions',
  view_logs: 'Access Activity Logs',
  notify_low_balance: 'Receive Low Balance Alerts',
};

export const DEV_TABLES = [
  { table: 'students', label: 'Students', icon: 'fa-user-graduate' },
  { table: 'teachers', label: 'Teachers (Accounts)', icon: 'fa-chalkboard-user' },
  { table: 'schedules', label: 'Schedules', icon: 'fa-calendar-days' },
  { table: 'reports', label: 'Class Reports', icon: 'fa-file-lines' },
  { table: 'report_drafts', label: 'Report Drafts', icon: 'fa-pen' },
  { table: 'class_transactions', label: 'Class Transactions (Receipts)', icon: 'fa-receipt' },
  { table: 'class_usage', label: 'Class Usage', icon: 'fa-list-check' },
  { table: 'notifications', label: 'Notifications', icon: 'fa-bell' },
  { table: 'logs', label: 'Activity Logs', icon: 'fa-clipboard-list' },
  { table: 'sessions', label: 'Sessions (Logins / Remember Me)', icon: 'fa-key' },
];

// Sub-tabs in display order, each gated by a permission key (devtools = master).
// Mirrors the legacy ensureAllowedRemainingTab order.
export const REMAINING_TABS = [
  { id: 'modify', label: 'Modify Remaining Classes', perm: 'view_modify', icon: 'fa-pen-to-square' },
  { id: 'view', label: 'View Remaining Classes', perm: 'view_remaining', icon: 'fa-list-check' },
  { id: 'receipts', label: 'View Receipts', perm: 'view_receipts', icon: 'fa-receipt' },
  { id: 'yearly', label: 'Annual Report', perm: 'view_yearly', icon: 'fa-chart-line' },
  { id: 'permissions', label: 'Permissions', perm: 'view_permissions', icon: 'fa-user-shield' },
  { id: 'devtools', label: 'Dev Tools', master: true, icon: 'fa-screwdriver-wrench' },
];
