-- Public schema only: data and credentials intentionally excluded.
-- Populate production data through the application or a secured deployment process.
CREATE TABLE IF NOT EXISTS teachers(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  fullname TEXT NOT NULL,
  password TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#2563eb',
  created_at TEXT DEFAULT(datetime('now'))
  ,
  status TEXT DEFAULT 'Active'
);

CREATE TABLE IF NOT EXISTS teacher_readiness(
  teacher_id INTEGER PRIMARY KEY REFERENCES teachers(id) ON DELETE CASCADE,
  ready INTEGER NOT NULL DEFAULT 0,
  changed_at TEXT NOT NULL,
  change_id TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS schedules(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  teacher_id INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
  date TEXT NOT NULL, -- YYYY-MM-DD
  timeslot TEXT NOT NULL, -- e.g. "19:00 - 19:25"
  student TEXT NOT NULL,
  note TEXT DEFAULT '',
  created_at TEXT DEFAULT(datetime('now'))
);

CREATE TABLE IF NOT EXISTS reports(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  schedule_id INTEGER NOT NULL REFERENCES schedules(id) ON DELETE CASCADE,
  teacher_id INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
  content TEXT DEFAULT '', -- HTML rich text from editor
  absent INTEGER DEFAULT 0, -- 0 = present, 1 = absent
  images TEXT DEFAULT '[]', -- JSON array of R2 URLs
  date TEXT NOT NULL,
  created_at TEXT DEFAULT(datetime('now'))
  ,
  submitted_at TEXT,
  link TEXT DEFAULT '',
  book TEXT DEFAULT '',
  pages TEXT DEFAULT '',
  class_duration TEXT DEFAULT '',
  absent_reason TEXT DEFAULT '',
  absent_other TEXT DEFAULT '',
  tracker_remarks TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS admins(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password TEXT NOT NULL,
  fullname TEXT NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  ,
  status TEXT DEFAULT 'Active',
  is_master INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS students(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS sessions(
  token TEXT PRIMARY KEY,
  role TEXT NOT NULL,
  user_id INTEGER NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS login_attempts(
  attempt_key TEXT PRIMARY KEY,
  failed_count INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS login_rate_limits(
  attempt_key TEXT PRIMARY KEY,
  failed_count INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  updated_at TEXT NOT NULL,
  day_key TEXT DEFAULT '',
  lock_count INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS ai_rate_limits(
  rate_key TEXT PRIMARY KEY,
  request_count INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS report_drafts(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  schedule_id INTEGER NOT NULL,
  teacher_id INTEGER NOT NULL,
  content TEXT DEFAULT '',
  absent INTEGER DEFAULT 0,
  images TEXT DEFAULT '[]', date TEXT DEFAULT '', link TEXT DEFAULT '', book TEXT DEFAULT '', pages TEXT DEFAULT '', class_duration TEXT DEFAULT '', absent_reason TEXT DEFAULT '', absent_other TEXT DEFAULT '', tracker_remarks TEXT DEFAULT '', updated_at TEXT NOT NULL, UNIQUE(schedule_id, teacher_id)
);

CREATE INDEX IF NOT EXISTS idx_schedules_teacher ON schedules(teacher_id);

CREATE INDEX IF NOT EXISTS idx_schedules_date ON schedules(date);

CREATE INDEX IF NOT EXISTS idx_reports_schedule ON reports(schedule_id);

CREATE INDEX IF NOT EXISTS idx_reports_teacher ON reports(teacher_id);

CREATE INDEX IF NOT EXISTS idx_schedules_teacher_date ON schedules(teacher_id, date);

CREATE INDEX IF NOT EXISTS idx_students_name ON students(name);

CREATE INDEX IF NOT EXISTS idx_reports_date ON reports(date);

CREATE INDEX IF NOT EXISTS idx_reports_teacher_date ON reports(teacher_id, date);

CREATE INDEX IF NOT EXISTS idx_report_drafts_date ON report_drafts(date);

CREATE INDEX IF NOT EXISTS idx_report_drafts_teacher_date ON report_drafts(teacher_id, date);

CREATE INDEX IF NOT EXISTS idx_report_drafts_schedule ON report_drafts(schedule_id);

CREATE INDEX IF NOT EXISTS idx_schedules_student ON schedules(student);
