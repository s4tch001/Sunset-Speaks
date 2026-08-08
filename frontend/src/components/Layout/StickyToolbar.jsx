import { useState, useEffect } from 'react';

// Floating, scroll-triggered toolbar (legacy .sticky-toolbar +
// setupToolbarScrollDetection). Appears once `.main` is scrolled past 400px:
// first as a collapsed pill ("… Tools ▾"), which expands into the full control
// row. Scrolling back to the top hides it; the expanded/collapsed choice
// persists (matches the v15 update() logic). `children` is a render prop that
// receives { collapse } so the toolbar's own "Hide" button can re-collapse it.
export default function StickyToolbar({ triggerIcon, triggerLabel, children }) {
  const [visible, setVisible] = useState(false);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    const main = document.querySelector('.main');
    if (!main) return;
    const onScroll = () => setVisible(main.scrollTop > 400);
    main.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => main.removeEventListener('scroll', onScroll);
  }, []);

  if (!visible) return null;

  return (
    <div className="sticky-toolbar" style={{ display: 'block' }}>
      {!expanded ? (
        <div className="toolbar-trigger" onClick={() => setExpanded(true)}>
          <i className={'fa-solid ' + triggerIcon}></i> {triggerLabel}{' '}
          <span className="toolbar-trigger-arrow">▾</span>
        </div>
      ) : (
        <div className="toolbar-expanded" style={{ display: 'block' }}>
          {children({ collapse: () => setExpanded(false) })}
        </div>
      )}
    </div>
  );
}
