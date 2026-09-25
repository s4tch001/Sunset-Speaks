import { useState, useEffect, useRef } from 'react';
import Modal from '../../components/ui/Modal.jsx';
import Lightbox from '../../components/ui/Lightbox.jsx';
import { useData } from '../../context/DataContext.jsx';
import { useToast } from '../../context/ToastProvider.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { uploadFile } from '../../lib/apiClient.js';
import { apiFetch } from '../../lib/apiClient.js';
import { sanitizeReportHtml, imageToWebP } from '../../lib/format.js';
import { stripReportHtml, normalizeSafeUrl } from '../../lib/reportHelpers.js';
import { getDefaultClassDuration } from '../../lib/scheduleHelpers.js';
import { getHistory, pushHistory } from '../../lib/inputHistory.js';

// Free-text report fields that remember past entries (browser-like autofill via
// <datalist>). Excludes Link and the Lesson Memo & Feedback editor by design.
const HISTORY_FIELDS = ['book', 'pages', 'classDuration', 'absentOther'];

const ABSENT_REASONS = ['Late Notice', 'No Notice', 'Other'];

// Compose / edit a class report (legacy modal-report + submitReport + drafts).
// The rich-text editor is an UNCONTROLLED contentEditable (ref) — React must not
// re-render its children, or the caret/selection breaks.
export default function ReportFilingModal({ open, onClose, session }) {
  const data = useData();
  const toast = useToast();
  const { user } = useAuth();
  const editorRef = useRef(null);
  const fileRef = useRef(null);
  const aiRequestInFlightRef = useRef(false);
  const aiRequestVersionRef = useRef(0);

  const [absent, setAbsent] = useState(false);
  const [absentReason, setAbsentReason] = useState('');
  const [absentOther, setAbsentOther] = useState('');
  const [book, setBook] = useState('');
  const [pages, setPages] = useState('');
  const [classDuration, setClassDuration] = useState('');
  const [link, setLink] = useState('');
  const [images, setImages] = useState([]);
  const [uploadStatus, setUploadStatus] = useState('');
  const [uploadOpen, setUploadOpen] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  // Per-field autofill suggestions (localStorage), refreshed on open and after submit.
  const [history, setHistory] = useState({});
  const loadHistory = () => {
    const uid = user?.id;
    const next = {};
    for (const f of HISTORY_FIELDS) next[f] = getHistory(uid, f);
    setHistory(next);
  };
  // Remember the current free-text inputs (browser-like autofill) and refresh the
  // suggestions. Called on both Submit and Save Draft.
  const saveInputHistory = () => {
    const uid = user?.id;
    pushHistory(uid, 'book', book);
    pushHistory(uid, 'pages', pages);
    pushHistory(uid, 'classDuration', classDuration);
    if (absent && absentReason === 'Other') pushHistory(uid, 'absentOther', absentOther);
    loadHistory();
  };
  const [busy, setBusy] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiPreviewOpen, setAiPreviewOpen] = useState(false);
  const [aiPreview, setAiPreview] = useState('');
  const [aiUsage, setAiUsage] = useState({
    remaining: 20,
    limit: 20,
    window_minutes: 1440,
    period: 'day',
    resets_at: '',
  });
  const [aiUsageLoading, setAiUsageLoading] = useState(true);
  const [lightbox, setLightbox] = useState(null);
  const [draftNote, setDraftNote] = useState(null);
  // Which required fields are missing (drives the red highlight on submit).
  const [errors, setErrors] = useState({});
  const clearErr = (k) => setErrors((e) => (e[k] ? { ...e, [k]: false } : e));

  const existingReport = session ? data.getReportForSchedule(session.id) : null;
  const aiResetTime = aiUsage.resets_at
    ? new Date(aiUsage.resets_at).toLocaleTimeString('en-US', {
        timeZone: 'Asia/Manila',
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      })
    : '';
  const aiLimitReached = !aiUsageLoading && Number(aiUsage.remaining) <= 0;

  // Populate the form on open (draft takes precedence over a filed report).
  useEffect(() => {
    if (!open || !session) return;
    aiRequestVersionRef.current += 1;
    aiRequestInFlightRef.current = false;
    const draft = data.getDraftForSchedule(session.id);
    const src = draft || existingReport || {};
    setAbsent(!!src.absent);
    setAbsentReason(src.absent_reason || '');
    setAbsentOther(src.absent_other || '');
    setBook(src.book || '');
    setPages(src.pages || '');
    setClassDuration(src.class_duration || getDefaultClassDuration(session.timeslot));
    setLink(src.link || '');
    setImages(Array.isArray(src.images) ? src.images.slice() : []);
    setUploadStatus('');
    setBusy(false);
    setSavingDraft(false);
    setAiBusy(false);
    setAiPreviewOpen(false);
    setAiPreview('');
    setErrors({});
    setDraftNote(draft ? 'Draft loaded' : null);
    loadHistory();
    if (editorRef.current) {
      editorRef.current.innerHTML = sanitizeReportHtml(src.content || '');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, session]);

  useEffect(() => {
    if (open) return;
    aiRequestVersionRef.current += 1;
    aiRequestInFlightRef.current = false;
    setAiBusy(false);
    setAiPreviewOpen(false);
  }, [open]);

  useEffect(() => {
    if (!open || !session) return undefined;
    let active = true;
    setAiUsageLoading(true);
    apiFetch('/ai/compose-report/usage')
      .then((result) => {
        if (active && result?.usage) setAiUsage(result.usage);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setAiUsageLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, session]);

  // If the report window stays open across the daily reset, refresh the count
  // automatically so the button becomes available again without a page reload.
  useEffect(() => {
    if (!open || !aiUsage.resets_at) return undefined;
    const delay = new Date(aiUsage.resets_at).getTime() - Date.now() + 1000;
    if (!Number.isFinite(delay) || delay <= 0) return undefined;
    const timer = window.setTimeout(() => {
      setAiUsageLoading(true);
      apiFetch('/ai/compose-report/usage')
        .then((result) => {
          if (result?.usage) setAiUsage(result.usage);
        })
        .catch(() => {})
        .finally(() => setAiUsageLoading(false));
    }, delay);
    return () => window.clearTimeout(timer);
  }, [open, aiUsage.resets_at]);

  const onPaste = (e) => {
    // Paste as plain text, preserving line breaks (legacy editor paste handler).
    e.preventDefault();
    const text = (e.clipboardData || window.clipboardData).getData('text/plain');
    const sel = window.getSelection();
    if (!sel.rangeCount) return;
    const range = sel.getRangeAt(0);
    range.deleteContents();
    const frag = document.createDocumentFragment();
    let last = null;
    text.replace(/\r\n?/g, '\n').split('\n').forEach((line, i) => {
      if (i > 0) {
        last = document.createElement('br');
        frag.appendChild(last);
      }
      if (line) {
        last = document.createTextNode(line);
        frag.appendChild(last);
      }
    });
    if (!last) return;
    range.insertNode(frag);
    range.setStartAfter(last);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
  };

  const handleFiles = async (fileList) => {
    const files = Array.from(fileList || []).filter((f) => /^image\//i.test(f.type) || /\.(png|jpe?g|gif|webp|bmp|avif|heic|heif)$/i.test(f.name || ''));
    if (!files.length) {
      toast('Please choose image files.');
      return;
    }
    setUploadStatus(`Converting and uploading ${files.length} image(s)...`);
    let uploaded = 0;
    for (const f of files) {
      try {
        const webp = await imageToWebP(f);
        const url = await uploadFile(webp);
        setImages((prev) => [...prev, url]);
        uploaded++;
        setUploadStatus(`Uploaded ${uploaded}/${files.length}...`);
      } catch (err) {
        toast((f.name || 'image') + ': ' + (err.message || 'upload failed'));
      }
    }
    setUploadStatus(`${uploaded} image(s) uploaded`);
    if (uploaded) {
      toast(`${uploaded} image(s) uploaded`);
      clearErr('images');
    }
  };

  const removeImage = (idx) => {
    setImages((prev) => prev.filter((_, i) => i !== idx));
    toast('Image removed');
  };

  // Drag-and-drop onto the upload dropzone (ported from v12 handleImageDrag*).
  const onDropZoneDragOver = (e) => {
    e.preventDefault();
    setDragActive(true);
  };
  const onDropZoneDragLeave = (e) => {
    // Ignore leaves into a child element of the dropzone.
    if (e.currentTarget.contains(e.relatedTarget)) return;
    setDragActive(false);
  };
  const onDropZoneDrop = (e) => {
    e.preventDefault();
    setDragActive(false);
    handleFiles(e.dataTransfer?.files);
  };

  // Paste a copied image with Ctrl+V while the upload window is open (ported from
  // v12 handleImagePaste). Gated on uploadOpen so it never steals the report
  // editor's text paste.
  useEffect(() => {
    if (!uploadOpen) return undefined;
    const onDocPaste = (e) => {
      const items = Array.from(e.clipboardData?.items || [])
        .filter((it) => it.kind === 'file')
        .map((it) => it.getAsFile())
        .filter(Boolean);
      const files = items.length ? items : Array.from(e.clipboardData?.files || []);
      if (!files.length) return;
      e.preventDefault();
      handleFiles(files);
    };
    document.addEventListener('paste', onDocPaste);
    return () => document.removeEventListener('paste', onDocPaste);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uploadOpen]);

  // Keep Escape scoped to the AI preview so it does not also close the report
  // composer underneath it.
  useEffect(() => {
    if (!aiPreviewOpen) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation();
        setAiPreviewOpen(false);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [aiPreviewOpen]);

  // While the upload modal is open, Escape closes only it (not the whole report).
  // Capture phase + stopImmediatePropagation pre-empts the report Modal's handler.
  useEffect(() => {
    if (!uploadOpen) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation();
        setUploadOpen(false);
        setDragActive(false);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [uploadOpen]);

  const collectPayload = (normalizedLink) => ({
    schedule_id: session.id,
    teacher_id: session.teacher_id || user.id,
    content: editorRef.current ? editorRef.current.innerHTML : '',
    absent,
    book: book.trim(),
    pages: pages.trim(),
    class_duration: classDuration.trim(),
    absent_reason: absent ? absentReason : '',
    absent_other: absent && absentReason === 'Other' ? absentOther.trim() : '',
    images: images.slice(),
    link: normalizedLink,
    tracker_remarks: absent ? '50' : '100',
    date: session.date,
  });

  const saveDraft = async () => {
    setSavingDraft(true);
    const payload = collectPayload(link.trim());
    try {
      const res = await apiFetch('/report-drafts', 'POST', payload);
      const draft = {
        ...payload,
        id: data.getDraftForSchedule(session.id)?.id || Date.now(),
        updated_at: res?.updated_at || new Date().toISOString(),
      };
      data.upsertDraft(draft);
      saveInputHistory();
      setDraftNote('Draft saved');
      toast('Draft saved.');
    } catch (e) {
      toast('Failed to save draft: ' + (e.message || 'Server error'));
    } finally {
      setSavingDraft(false);
    }
  };

  const composeWithAi = async () => {
    if (aiRequestInFlightRef.current) return;
    if (aiLimitReached) {
      toast(`Daily AI Composer limit reached. Try again after ${aiResetTime || 'the daily reset'}.`);
      return;
    }
    const notes = String(
      editorRef.current?.innerText || stripReportHtml(editorRef.current?.innerHTML || ''),
    ).trim();
    if (!notes) {
      toast('Write some rough lesson notes first. Tagalog, Taglish, or English is okay.');
      editorRef.current?.focus();
      return;
    }
    if (notes.length > 8000) {
      toast('Please shorten the lesson notes to 8,000 characters or fewer.');
      return;
    }

    aiRequestInFlightRef.current = true;
    const requestVersion = ++aiRequestVersionRef.current;
    setAiBusy(true);
    try {
      const result = await apiFetch('/ai/compose-report', 'POST', {
        schedule_id: session.id,
        notes,
        material: book.trim(),
        pages: pages.trim(),
        class_duration: classDuration.trim(),
      });
      if (requestVersion !== aiRequestVersionRef.current) return;
      if (!result?.report) throw new Error('No report was generated');
      if (result.usage) setAiUsage(result.usage);
      setAiPreview(result.report);
      setAiPreviewOpen(true);
    } catch (e) {
      if (requestVersion === aiRequestVersionRef.current) {
        if (e.data?.usage) setAiUsage(e.data.usage);
        toast(e.message || 'AI Composer is temporarily unavailable.');
      }
    } finally {
      if (requestVersion === aiRequestVersionRef.current) {
        aiRequestInFlightRef.current = false;
        setAiBusy(false);
      }
    }
  };

  const useAiReport = () => {
    if (!editorRef.current || !aiPreview.trim()) return;
    // Build text nodes + <br> elements so the structured report keeps its line
    // breaks without ever interpreting model output as HTML.
    const fragment = document.createDocumentFragment();
    aiPreview.trim().replace(/\r\n?/g, '\n').split('\n').forEach((line, index) => {
      if (index > 0) fragment.appendChild(document.createElement('br'));
      if (line) fragment.appendChild(document.createTextNode(line));
    });
    editorRef.current.replaceChildren(fragment);
    clearErr('content');
    setDraftNote('AI draft added — please review it before submitting.');
    setAiPreviewOpen(false);
    editorRef.current.focus();
  };

  const submit = async () => {
    const content = editorRef.current ? editorRef.current.innerHTML : '';
    const reportText = stripReportHtml(content);
    const rawLink = link.trim();
    const normLink = rawLink ? normalizeSafeUrl(rawLink) : '';
    if (rawLink && !normLink) {
      toast('Only http:// and https:// links are allowed in the link field.');
      return;
    }
    // Validation (legacy validateReportBeforeSubmit) — highlight every missing
    // required field at once, then point the user at the first one.
    const err = {
      book: !book.trim(),
      pages: !pages.trim(),
      classDuration: !classDuration.trim(),
      images: !images.length,
      content: !absent && !reportText,
      absentReason: absent && !absentReason,
      absentOther: absent && absentReason === 'Other' && !absentOther.trim(),
    };
    setErrors(err);
    if (err.book || err.pages || err.classDuration) {
      toast('Please complete the highlighted required fields.');
      return;
    }
    if (err.images) {
      toast('Please upload at least one image.');
      return;
    }
    if (err.content) {
      toast('Please write the lesson memo & feedback.');
      return;
    }
    if (err.absentReason) {
      toast('Please choose an absence reason.');
      return;
    }
    if (err.absentOther) {
      toast('Please type the absence reason.');
      return;
    }

    setBusy(true);
    const payload = collectPayload(normLink);
    try {
      if (existingReport) {
        const res = await apiFetch(`/reports/${existingReport.id}`, 'PUT', payload);
        data.upsertReport({
          ...existingReport,
          ...payload,
          submitted_at: res?.submitted_at || existingReport.submitted_at,
        });
      } else {
        const res = await apiFetch('/reports', 'POST', payload);
        data.upsertReport({
          ...payload,
          id: res && res.id ? res.id : Date.now(),
          submitted_at: res?.submitted_at || new Date().toISOString(),
        });
      }
      await apiFetch(`/report-drafts/${session.id}`, 'DELETE').catch(() => {});
      data.removeDraft(session.id);
      saveInputHistory();
      toast('Report submitted!');
      onClose();
    } catch (e) {
      toast('Failed to save report: ' + (e.message || 'Server error'));
    } finally {
      setBusy(false);
    }
  };

  if (!session) return null;

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title={existingReport ? 'Edit Class Report' : 'Compose Class Report'}
        maxWidth="680px"
        closeOnOverlay={false}
      >
        <div className="modal-body">
          {draftNote && <div className="draft-note">{draftNote}</div>}
          <div className="form-group">
            <label>Link</label>
            <input
              type="url"
              className="form-control"
              placeholder="https://example.com/class-recording"
              value={link}
              onChange={(e) => setLink(e.target.value)}
            />
          </div>
          <div className="report-form-grid">
            <div className="form-group">
              <label>Material</label>
              <input
                type="text"
                className={'form-control' + (errors.book ? ' required-error' : '')}
                placeholder="e.g. Everybody Up 1"
                list="report-hist-book"
                value={book}
                onChange={(e) => { setBook(e.target.value); clearErr('book'); }}
              />
              <DatalistOptions id="report-hist-book" values={history.book} />
            </div>
            <div className="form-group">
              <label>Page/s</label>
              <input
                type="text"
                className={'form-control' + (errors.pages ? ' required-error' : '')}
                placeholder="e.g. 14-17"
                list="report-hist-pages"
                value={pages}
                onChange={(e) => { setPages(e.target.value); clearErr('pages'); }}
              />
              <DatalistOptions id="report-hist-pages" values={history.pages} />
            </div>
          </div>
          <div className="form-group">
            <label>Class Duration</label>
            <input
              type="text"
              className={'form-control' + (errors.classDuration ? ' required-error' : '')}
              placeholder="e.g. 25 mins"
              list="report-hist-classDuration"
              value={classDuration}
              onChange={(e) => { setClassDuration(e.target.value); clearErr('classDuration'); }}
            />
            <DatalistOptions id="report-hist-classDuration" values={history.classDuration} />
          </div>
          <div className="form-group">
            <div className="report-memo-heading">
              <label>Lesson Memo &amp; Feedback</label>
              <button
                type="button"
                className={'btn btn-outline btn-sm ai-compose-btn' + (aiLimitReached ? ' limit-reached' : '')}
                onClick={composeWithAi}
                disabled={aiBusy || aiLimitReached}
                aria-busy={aiBusy}
                title={aiLimitReached ? `Daily limit reached. Resets at ${aiResetTime}.` : 'Generate an English class report'}
              >
                <i className={aiBusy ? 'fa-solid fa-spinner fa-spin' : aiLimitReached ? 'fa-solid fa-ban' : 'fa-solid fa-wand-magic-sparkles'} aria-hidden="true"></i>
                {aiBusy ? ' Composing...' : aiLimitReached ? ' Daily Limit Reached' : ' AI Composer'}
              </button>
            </div>
            <div
              ref={editorRef}
              className={'report-editor' + (errors.content ? ' required-error' : '')}
              contentEditable
              suppressContentEditableWarning
              onPaste={onPaste}
              onInput={() => clearErr('content')}
              data-placeholder="Write your class report here…"
            ></div>
            <div className="ai-composer-hint">
              Write rough notes in Tagalog, Taglish, or English, then generate an editable English draft.
            </div>
            <div className={'ai-usage' + (aiUsage.remaining === 0 ? ' exhausted' : '')}>
              <div className="ai-usage-count">
                <i className="fa-solid fa-bolt" aria-hidden="true"></i>
                <strong>{aiUsageLoading ? '—' : `${aiUsage.remaining}/${aiUsage.limit}`}</strong>
                <span>generations remaining</span>
              </div>
              <div className="ai-usage-info">
                {aiResetTime ? `Resets at ${aiResetTime}.` : 'Daily limit'}
              </div>
            </div>
          </div>
          <div className="form-group">
            <label>Images</label>
            {uploadStatus && (
              <div style={{ fontSize: 13, color: 'var(--text2)', marginBottom: 6 }}>{uploadStatus}</div>
            )}
            <div className="upload-action-row">
              <button type="button" className={'btn btn-secondary' + (errors.images ? ' required-error' : '')} onClick={() => setUploadOpen(true)}>
                <i className="fa-solid fa-images" aria-hidden="true"></i> Upload Images
              </button>
              <span className="upload-action-hint">Drop, choose, or paste — PNG, JPG, GIF, WebP</span>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                multiple
                style={{ display: 'none' }}
                onChange={(e) => {
                  handleFiles(e.target.files);
                  e.target.value = '';
                }}
              />
            </div>
            <div className="upload-preview">
              {images.map((url, idx) => (
                <div className="upload-thumb-wrap" key={idx}>
                  <img className="upload-thumb" src={url} alt={`Report image ${idx + 1}`} onClick={() => setLightbox(url)} />
                  <button
                    type="button"
                    className="upload-thumb-remove"
                    aria-label="Remove image"
                    onClick={(e) => {
                      e.stopPropagation();
                      removeImage(idx);
                    }}
                  >
                    <i className="fa-solid fa-xmark" aria-hidden="true"></i>
                  </button>
                </div>
              ))}
            </div>
          </div>
          <div className="form-group">
            <label>Mark Student as Absent?</label>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <input
                type="checkbox"
                checked={absent}
                onChange={(e) => {
                  setAbsent(e.target.checked);
                  if (!e.target.checked) {
                    setAbsentReason('');
                    setAbsentOther('');
                  }
                }}
                style={{ width: 18, height: 18, cursor: 'pointer' }}
              />
              <span style={{ fontSize: 14, color: 'var(--text2)' }}>
                Check if student was absent for this class
              </span>
            </div>
            <div className={'absent-reason-box' + (absent ? ' open' : '') + ((errors.absentReason || errors.absentOther) ? ' required-error' : '')}>
              <div className="radio-stack">
                {ABSENT_REASONS.map((reason) => (
                  <label className="radio-item" key={reason}>
                    <input
                      type="radio"
                      name="report-absent-reason"
                      value={reason}
                      checked={absentReason === reason}
                      onChange={() => { setAbsentReason(reason); clearErr('absentReason'); }}
                    />
                    <span>{reason === 'Other' ? 'Other:' : `Absent: ${reason}`}</span>
                  </label>
                ))}
              </div>
              {absent && absentReason === 'Other' && (
                <>
                  <input
                    type="text"
                    className={'form-control' + (errors.absentOther ? ' required-error' : '')}
                    placeholder="Type reason"
                    style={{ marginTop: 8 }}
                    list="report-hist-absentOther"
                    value={absentOther}
                    onChange={(e) => { setAbsentOther(e.target.value); clearErr('absentOther'); }}
                  />
                  <DatalistOptions id="report-hist-absentOther" values={history.absentOther} />
                </>
              )}
            </div>
          </div>
        </div>
        <div className="modal-footer">
          <button className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-outline" onClick={saveDraft} disabled={savingDraft}>
            {savingDraft ? 'Saving...' : 'Save Draft'}
          </button>
          <button className="btn btn-primary" onClick={submit} disabled={busy}>
            {busy ? 'Submitting...' : 'Submit Report'}
          </button>
        </div>
      </Modal>
      <Modal
        open={uploadOpen}
        onClose={() => { setUploadOpen(false); setDragActive(false); }}
        title="Upload Images"
        maxWidth="560px"
      >
        <div className="modal-body">
          <div
            className={'image-upload-dropzone' + (dragActive ? ' dragover' : '')}
            tabIndex={0}
            role="button"
            aria-label="Choose, drop, or paste images"
            onClick={() => fileRef.current?.click()}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                fileRef.current?.click();
              }
            }}
            onDragEnter={onDropZoneDragOver}
            onDragOver={onDropZoneDragOver}
            onDragLeave={onDropZoneDragLeave}
            onDrop={onDropZoneDrop}
          >
            <i className="fa-solid fa-cloud-arrow-up" aria-hidden="true"></i>
            <div className="image-upload-title">Choose or drop images here</div>
            <div className="image-upload-sub">
              You can upload multiple images at once, or paste copied images while this window is open.
            </div>
          </div>
          {uploadStatus && <div className="image-upload-status show">{uploadStatus}</div>}
          <div className="upload-preview image-upload-preview">
            {images.map((url, idx) => (
              <div className="upload-thumb-wrap" key={idx}>
                <img className="upload-thumb" src={url} alt={`Report image ${idx + 1}`} onClick={() => setLightbox(url)} />
                <button
                  type="button"
                  className="upload-thumb-remove"
                  aria-label="Remove image"
                  onClick={(e) => {
                    e.stopPropagation();
                    removeImage(idx);
                  }}
                >
                  <i className="fa-solid fa-xmark" aria-hidden="true"></i>
                </button>
              </div>
            ))}
          </div>
        </div>
        <div className="modal-footer">
          <button className="btn btn-secondary" onClick={() => { setUploadOpen(false); setDragActive(false); }}>
            Done
          </button>
        </div>
      </Modal>
      <Modal
        open={open && aiPreviewOpen}
        onClose={() => setAiPreviewOpen(false)}
        title="AI Composer Preview"
        maxWidth="900px"
        closeOnOverlay={false}
      >
        <div className="modal-body ai-preview-body">
          <p className="ai-preview-note">
            Review and edit this draft before adding it to the report. AI can make mistakes.
          </p>
          <textarea
            className="form-control ai-preview-text"
            value={aiPreview}
            onChange={(e) => setAiPreview(e.target.value)}
            maxLength={8000}
            aria-label="Generated English class report"
          />
        </div>
        <div className="modal-footer ai-preview-actions">
          <button type="button" className="btn btn-secondary" onClick={() => setAiPreviewOpen(false)}>
            Keep Original
          </button>
          <button type="button" className="btn btn-primary" onClick={useAiReport} disabled={!aiPreview.trim()}>
            Use This Report
          </button>
        </div>
      </Modal>
      <Lightbox src={lightbox} onClose={() => setLightbox(null)} />
    </>
  );
}

// Native <datalist> of past values for an input's autofill suggestions.
function DatalistOptions({ id, values }) {
  const opts = Array.isArray(values) ? values : [];
  if (!opts.length) return null;
  return (
    <datalist id={id}>
      {opts.map((v, i) => (
        <option key={i} value={v} />
      ))}
    </datalist>
  );
}
