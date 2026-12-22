import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, LazyMotion, domAnimation, m, useReducedMotion } from 'framer-motion';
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

function ReadinessDialog({ onClose, rows, failed, refresh }) {
  const dialog = useRef(null);
  const reduceMotion = useReducedMotion();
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
      <EdgeToggle open onClick={onClose} />
      <LazyMotion features={domAnimation}>
        <m.div className="readiness-slide"
          initial={reduceMotion ? false : { x: '100%' }}
          animate={{ x: '0%' }}
          exit={{ x: reduceMotion ? '0%' : '100%' }}
          transition={{ duration: reduceMotion ? 0 : 0.28, ease: [0.16, 1, 0.3, 1] }}>
          <div className="readiness-panel">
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
          </div>
        </m.div>
      </LazyMotion>
    </dialog>
  );
}

export default function TeacherReadiness() {
  const { isAdmin } = useAuth();
  const [open, setOpen] = useState(false);
  const readiness = useReadinessList(isAdmin);
  if (!isAdmin) return null;
  return createPortal(
    <>
      <EdgeToggle open={false} onClick={() => setOpen(true)} />
      <AnimatePresence>
        {open && <ReadinessDialog key="readiness" {...readiness} onClose={() => setOpen(false)} />}
      </AnimatePresence>
    </>,
    document.body,
  );
}
