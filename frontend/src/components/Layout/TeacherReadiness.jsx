import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { LazyMotion, domAnimation, m, useReducedMotion } from 'framer-motion';
import { useAuth } from '../../context/AuthContext.jsx';
import { useReadinessList } from '../../context/ReadinessProvider.jsx';

const timestamp = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Manila', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
});

function EdgeToggle({ open, onClick }) {
  const label = open ? 'Hide teacher readiness' : 'Show teacher readiness';
  return (
    <button className="readiness-tab" type="button" title={label}
      aria-label={label} aria-expanded={open} aria-haspopup="dialog" onClick={onClick}>
      <i className={'fa-solid fa-chevron-' + (open ? 'right' : 'left')} aria-hidden="true" />
    </button>
  );
}

function TeacherGroup({ title, teachers, ready }) {
  return (
    <section className="readiness-group">
      <h3><span className={ready ? 'is-ready' : ''} />{title} ({teachers.length})</h3>
      {!teachers.length && <p>None</p>}
      <ul>
        {teachers.map((teacher) => (
          <li key={teacher.id}>
            <span>{teacher.fullname}</span>
            {ready && teacher.changed_at && (
              <time dateTime={teacher.changed_at}>{timestamp.format(new Date(teacher.changed_at))} PHT</time>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function ReadinessDialog({ onClose }) {
  const dialog = useRef(null);
  const reduceMotion = useReducedMotion();
  const { rows, failed, refresh } = useReadinessList(true);
  useEffect(() => {
    const node = dialog.current;
    // Use the browser's top layer, including when another app modal is open.
    node.showModal();
    return () => node.close();
  }, []);

  return (
    <dialog ref={dialog} className="readiness-dialog" aria-labelledby="readiness-title"
      onKeyDown={(e) => { if (e.key === 'Escape') e.stopPropagation(); }}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <LazyMotion features={domAnimation}>
        <m.div className="readiness-panel"
          initial={reduceMotion ? false : { x: '110%', opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          transition={{ duration: 0.3, ease: 'easeOut' }}>
          <header>
            <h2 id="readiness-title">Teacher readiness</h2>
            <button type="button" className="modal-close" onClick={onClose} aria-label="Close teacher readiness">
              <i className="fa-solid fa-xmark" aria-hidden="true" />
            </button>
          </header>
          <div className="readiness-list" aria-live="polite">
            {failed ? (
              <p>Could not load teachers. <button type="button" className="btn btn-sm btn-secondary" onClick={refresh}>Retry</button></p>
            ) : !rows ? <p>Loading teachers…</p> : (
              <>
                <TeacherGroup title="Ready" teachers={rows.filter((t) => t.ready)} ready />
                <TeacherGroup title="Not ready" teachers={rows.filter((t) => !t.ready)} />
              </>
            )}
          </div>
        </m.div>
      </LazyMotion>
      <EdgeToggle open onClick={onClose} />
    </dialog>
  );
}

export default function TeacherReadiness() {
  const { isAdmin } = useAuth();
  const [open, setOpen] = useState(false);
  if (!isAdmin) return null;
  return createPortal(
    <>
      <EdgeToggle open={false} onClick={() => setOpen(true)} />
      {open && <ReadinessDialog onClose={() => setOpen(false)} />}
    </>,
    document.body,
  );
}
