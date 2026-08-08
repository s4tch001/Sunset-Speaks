import { sanitizeReportHtml } from '../../lib/format.js';
import { getReportAbsentLabel, getTrackerRemarks, formatSubmittedAt } from '../../lib/reportHelpers.js';

const labelStyle = {
  fontSize: 11,
  fontWeight: 700,
  textTransform: 'uppercase',
  letterSpacing: '0.5px',
  color: 'var(--text2)',
  marginBottom: 3,
};
const valueStyle = { fontWeight: 600, fontSize: 14 };

function Field({ label, children }) {
  return (
    <div>
      <div style={labelStyle}>{label}</div>
      <div style={valueStyle}>{children}</div>
    </div>
  );
}

// Shared report-detail view (legacy classReportContentHtml). Used by the Reports
// drill-down and (later) the schedule-tab report viewer.
export default function ClassReportContent({ schedule: s, report: r, teacherName, dateLabel, onImageClick }) {
  return (
    <>
      <div
        style={{
          background: 'var(--surface2)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius-sm)',
          padding: '14px 16px',
          marginBottom: 16,
        }}
      >
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <Field label="Teacher">{teacherName}</Field>
          <Field label="Time of Class">{s.timeslot}</Field>
          <Field label="Date of Class">{dateLabel}</Field>
          <Field label="Student">
            {s.student}
            {s.trial ? (
              <span className="badge" style={{ background: '#2563eb', color: '#fff', marginLeft: 6 }}>
                Trial Class
              </span>
            ) : null}
          </Field>
          <Field label="Material">{r.book || '-'}</Field>
          <Field label="Page/s">{r.pages || '-'}</Field>
          <Field label="Class Duration">{r.class_duration || '-'}</Field>
          <div>
            <div style={labelStyle}>The Student is</div>
            <span className={'badge ' + (r.absent ? 'badge-red' : 'badge-green')}>
              {getReportAbsentLabel(r)}
            </span>
          </div>
          <Field label="Remarks">{getTrackerRemarks(r) || '-'}</Field>
          <Field label="Date Report Submitted">
            {r.submitted_at ? formatSubmittedAt(r.submitted_at) : '—'}
          </Field>
        </div>
        {r.link && (
          <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
            <div style={labelStyle}>Link</div>
            <a
              href={r.link}
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: 'var(--accent)', fontWeight: 600, fontSize: 14, wordBreak: 'break-all' }}
            >
              {r.link}
            </a>
          </div>
        )}
      </div>
      {s.note && (
        <div
          style={{
            background: 'var(--yellow-light)',
            border: '1px solid #fde68a',
            borderRadius: 8,
            padding: '10px 14px',
            marginBottom: 14,
            fontSize: 14,
          }}
        >
          <strong>Schedule Note:</strong> {s.note}
        </div>
      )}
      <div
        style={{
          marginBottom: 8,
          fontSize: 12,
          fontWeight: 700,
          textTransform: 'uppercase',
          letterSpacing: '0.5px',
          color: 'var(--text2)',
        }}
      >
        Lesson Memo &amp; Feedback
      </div>
      {r.content ? (
        <div
          style={{ fontSize: 15, lineHeight: 1.75 }}
          dangerouslySetInnerHTML={{ __html: sanitizeReportHtml(r.content) }}
        />
      ) : (
        <div style={{ fontSize: 15, lineHeight: 1.75 }}>
          <span style={{ color: 'var(--text3)' }}>No report text.</span>
        </div>
      )}
      {r.images && r.images.length > 0 && (
        <div className="upload-preview" style={{ marginTop: 16 }}>
          {r.images.map((img, i) => (
            <img
              key={i}
              className="upload-thumb"
              src={img}
              style={{ width: 100, height: 100, cursor: 'pointer' }}
              onClick={() => onImageClick(img)}
              alt=""
            />
          ))}
        </div>
      )}
    </>
  );
}
