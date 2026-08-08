import { useEffect } from 'react';
import { createPortal } from 'react-dom';

// Fullscreen image viewer (legacy openLightbox). Click backdrop or Esc to close.
export default function Lightbox({ src, onClose }) {
  useEffect(() => {
    if (!src) return;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [src, onClose]);

  if (!src) return null;
  const root = document.getElementById('modal-root') || document.body;
  return createPortal(
    <div
      className="lightbox open"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <img className="lightbox-img" src={src} alt="" style={{ transform: 'scale(1)' }} />
      <a
        className="lightbox-download"
        href={src}
        download={'image_' + Date.now() + '.jpg'}
        onClick={(e) => e.stopPropagation()}
      >
        <i className="fa-solid fa-download" aria-hidden="true"></i>
      </a>
    </div>,
    root,
  );
}
