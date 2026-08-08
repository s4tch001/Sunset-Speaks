import { triggerDownload } from './xlsx.js';
import {
  uploadXlsxToDrive,
  getDriveAccessToken,
  saveXlsxExportToDrive,
  GOOGLE_SHEETS_EXPORT_SCOPES,
} from '../googleDrive.js';
import { getJSZip } from '../cdn.js';

// Download or upload a set of built {filename, blob} files. For >1 download we
// fire them sequentially with a small gap (no JSZip dependency).
export async function runExport(files, mode, toast) {
  if (!files.length) {
    toast('Nothing to export for this range.');
    return;
  }
  if (mode === 'drive') {
    try {
      await getDriveAccessToken(true);
    } catch (e) {
      toast('Google Drive sign-in failed: ' + (e.message || ''));
      return;
    }
    let ok = 0;
    for (const f of files) {
      try {
        await uploadXlsxToDrive(f);
        ok++;
      } catch (e) {
        toast(f.filename + ': ' + (e.message || 'upload failed'));
      }
    }
    if (ok) toast(`Saved ${ok} file(s) to Google Drive!`);
  } else {
    for (let i = 0; i < files.length; i++) {
      triggerDownload(files[i].blob, files[i].filename);
      if (i < files.length - 1) await new Promise((r) => setTimeout(r, 400));
    }
    toast('Download started!');
  }
}

// Multi-teacher export: download as a single .zip (one XLSX per teacher), or
// upload each file to Drive. Mirrors v15 executeReportExport / lesson-tracker
// export (zip.file(filename, buffer) at the zip root → `<folderName>.zip`).
export async function runExportZip(files, folderName, mode, toast) {
  if (!files.length) {
    toast('Nothing to export for this range.');
    return;
  }
  if (mode === 'drive') {
    // One Drive folder; files with report links (Reports export) become native
    // Google Sheets with clickable links, others upload as .xlsx (legacy
    // saveXlsxExportToGoogleDrive). Pre-request the Sheets scope so the link
    // batchUpdate doesn't pop a second consent mid-upload.
    try {
      await getDriveAccessToken(true, GOOGLE_SHEETS_EXPORT_SCOPES);
    } catch (e) {
      toast('Google Drive sign-in failed: ' + (e.message || ''));
      return;
    }
    try {
      await saveXlsxExportToDrive({ folderName, files }, () => {});
      toast('Saved to Google Drive!');
    } catch (e) {
      toast('Google Drive save failed: ' + (e.message || String(e)));
    }
    return;
  }
  const JSZip = getJSZip();
  if (!JSZip) {
    // CDN not ready — fall back to sequential single-file downloads.
    await runExport(files, 'download', toast);
    return;
  }
  const zip = new JSZip();
  for (const f of files) zip.file(f.filename, f.buffer || f.blob);
  const zipBlob = await zip.generateAsync({ type: 'blob' });
  triggerDownload(zipBlob, `${folderName}.zip`);
  toast('Download started!');
}

// Ensure every month spanned by [start,end] is loaded in the DataContext cache.
export async function ensureRangeLoaded(data, startStr, endStr) {
  const s = new Date(startStr);
  const e = new Date(endStr);
  if (isNaN(s) || isNaN(e) || s > e) return;
  const cur = new Date(s.getFullYear(), s.getMonth(), 1);
  const tasks = [];
  while (cur <= e) {
    tasks.push(data.ensureMonth(cur.getFullYear(), cur.getMonth()));
    cur.setMonth(cur.getMonth() + 1);
  }
  await Promise.all(tasks);
}
