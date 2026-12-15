import { useState, useEffect, useCallback, useRef } from 'react';
import { apiFetch, queryPath } from '../../lib/apiClient.js';
import { onRealtime } from '../../lib/realtime.js';
import { useReceiptModal } from './ReceiptModalContext.jsx';
import ReceiptDownloadModal from './ReceiptDownloadModal.jsx';

const YEARS = [];
for (let y = 2026; y <= 2099; y++) YEARS.push(y);

const PAGE_SIZE = 30;

// View Receipts: the chosen year's receipts, searchable, loaded a page at a time
// (infinite scroll) so a busy year never pulls every receipt at once — easier on
// D1 rows read. Click opens the receipt card. Faithful port of renderReceiptsTab.
export default function RemainingReceipts() {
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [search, setSearch] = useState('');
  const [list, setList] = useState([]);
  const [loading, setLoading] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [err, setErr] = useState('');
  const [dlOpen, setDlOpen] = useState(false);
  const { openCard } = useReceiptModal();

  const beforeRef = useRef(null); // cursor: receipt_no to fetch before
  const yearRef = useRef(year);
  const searchRef = useRef('');
  const sentinelRef = useRef(null);
  const loadingRef = useRef(false);
  const didMountRef = useRef(false);

  const fetchPage = useCallback(async (reset) => {
    if (loadingRef.current) return;
    if (!yearRef.current) {
      setList([]);
      setHasMore(false);
      return;
    }
    loadingRef.current = true;
    setLoading(true);
    setErr('');
    try {
      const data = await apiFetch(
        queryPath('/receipts', {
          year: yearRef.current,
          search: searchRef.current,
          before: reset ? '' : beforeRef.current || '',
          limit: PAGE_SIZE,
        }),
      );
      const page = (data && data.receipts) || [];
      beforeRef.current = data ? data.nextBefore : null;
      setHasMore(!!(data && data.hasMore));
      setList((prev) => (reset ? page : [...prev, ...page]));
    } catch (e) {
      setErr(e.message || '');
      setHasMore(false);
      if (reset) setList([]);
    } finally {
      loadingRef.current = false;
      setLoading(false);
    }
  }, []);

  // (Re)load when the year changes.
  useEffect(() => {
    yearRef.current = year;
    beforeRef.current = null;
    fetchPage(true);
  }, [year, fetchPage]);

  // Debounced search. Skipped on first mount — the year effect already did the
  // initial load, so we avoid a duplicate fetch.
  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true;
      return undefined;
    }
    const t = setTimeout(() => {
      searchRef.current = search.trim();
      beforeRef.current = null;
      fetchPage(true);
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  // Live: a receipt/transaction changed elsewhere → reload from the first page.
  useEffect(
    () =>
      onRealtime('sync', (msg) => {
        if (msg && ['transactions', 'schedules', 'reports'].includes(msg.resource)) {
          beforeRef.current = null;
          fetchPage(true);
        }
      }),
    [fetchPage],
  );

  // Infinite scroll: load the next page when the sentinel scrolls into view.
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el) return undefined;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && hasMore && !loadingRef.current) {
          fetchPage(false);
        }
      },
      { rootMargin: '300px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, fetchPage]);

  return (
    <div className="tab-pane active" id="tab-remaining-receipts">
      <div className="filter-bar">
        <label style={{ fontWeight: 600, fontSize: 14, color: 'var(--text2)', marginRight: 8 }}>
          Select Year:
        </label>
        <select
          className="form-control"
          value={year}
          onChange={(e) => setYear(e.target.value)}
          style={{ maxWidth: 160 }}
        >
          {YEARS.map((y) => (
            <option key={y} value={y}>{y}</option>
          ))}
        </select>
        <input
          type="search"
          className="form-control"
          placeholder="Search receipt no. or student..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ maxWidth: 320 }}
        />
        <button
          type="button"
          className="btn btn-secondary"
          style={{ marginLeft: 'auto' }}
          onClick={() => setDlOpen(true)}
          disabled={!year}
        >
          <i className="fa-solid fa-file-excel"></i> Download Receipts
        </button>
      </div>
      <ReceiptDownloadModal
        open={dlOpen}
        onClose={() => setDlOpen(false)}
        year={year}
        search={search}
      />
      <div className="remaining-view-grid" id="receipts-body">
        {!year ? (
          <div className="notif-empty">Select a year to view receipts.</div>
        ) : err ? (
          <div className="notif-empty">Failed to load: {err}</div>
        ) : loading && !list.length ? (
          <div className="notif-empty">Loading...</div>
        ) : !list.length ? (
          <div className="notif-empty">No receipts found.</div>
        ) : (
          list.map((r) => {
            const monthly = !!r.has_monthly;
            const rem = monthly ? '∞' : r.remaining || 0;
            const cls = monthly ? 'bal-monthly' : r.remaining > 0 ? 'bal-ok' : 'bal-empty';
            return (
              <button
                type="button"
                key={r.receipt_no + '|' + (r.student_id || 0)}
                className={'remaining-balance-card ' + cls}
                onClick={() => openCard(r.receipt_no, r.student_id || 0, r.student_name || '')}
              >
                <span className="rbc-avatar"><i className="fa-solid fa-receipt"></i></span>
                <span className="rbc-main">
                  <span className="rbc-name">{r.receipt_no}</span>
                  {!!r.needs_review && <span className="bal-badge badge-empty">Needs review</span>}
                  {monthly ? (
                    <span className="bal-badge badge-monthly">Monthly Fee</span>
                  ) : r.remaining > 0 ? (
                    <span className="bal-badge badge-ok">Active</span>
                  ) : (
                    <span className="bal-badge badge-empty">Used up</span>
                  )}
                  <span style={{ fontSize: 12, color: 'var(--text3)' }}>{r.student_name || ''}</span>
                </span>
                <span className="rbc-count">
                  {String(rem)}
                  <small>{monthly ? 'unlimited' : 'left'}</small>
                </span>
              </button>
            );
          })
        )}
        {loading && list.length > 0 && (
          <div className="notif-empty" style={{ gridColumn: '1 / -1' }}>
            <span className="spinner"></span> Loading…
          </div>
        )}
        <div ref={sentinelRef} aria-hidden="true" style={{ gridColumn: '1 / -1', height: 1 }}></div>
      </div>
    </div>
  );
}
