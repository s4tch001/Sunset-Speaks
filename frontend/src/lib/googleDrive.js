// Google Drive upload via GSI OAuth — faithful port of the legacy Drive helpers.
// NOTE: this path REQUIRES a configured Google client ID (served by GET /config)
// AND an interactive Google sign-in popup, so it can only be verified with a real
// Google account in a real browser — not in automated/headless testing.
import { WORKER_URL } from './workerUrl.js';
import { XLSX_MIME } from './exporters/xlsx.js';

const GOOGLE_DRIVE_SCOPES = 'https://www.googleapis.com/auth/drive.file';
// Adds the Sheets scope so we can re-apply the schedule→report hyperlinks after
// Drive converts the uploaded .xlsx into a native Google Sheet.
export const GOOGLE_SHEETS_EXPORT_SCOPES = [
  GOOGLE_DRIVE_SCOPES,
  'https://www.googleapis.com/auth/spreadsheets',
].join(' ');
const GOOGLE_SHEETS_MIME = 'application/vnd.google-apps.spreadsheet';

let cachedClientId = null;
let token = '';
let tokenExpiresAt = 0;
let tokenScopes = '';

async function getClientId() {
  if (cachedClientId !== null) return cachedClientId;
  try {
    const res = await fetch(WORKER_URL + '/config');
    const data = res.ok ? await res.json() : {};
    cachedClientId = String(data.google_drive_client_id || '').trim();
  } catch (e) {
    cachedClientId = '';
  }
  return cachedClientId;
}

function waitForGSI() {
  return new Promise((resolve, reject) => {
    if (window.google?.accounts?.oauth2) return resolve();
    const start = Date.now();
    const t = setInterval(() => {
      if (window.google?.accounts?.oauth2) {
        clearInterval(t);
        resolve();
      } else if (Date.now() - start > 8000) {
        clearInterval(t);
        reject(new Error('Google sign-in library did not load.'));
      }
    }, 100);
  });
}

const scopesCovered = (req) => {
  const active = new Set(String(tokenScopes || '').split(/\s+/));
  return String(req || '').split(/\s+/).filter(Boolean).every((s) => active.has(s));
};

export async function getDriveAccessToken(forceAccountSelection = false, scopes = GOOGLE_DRIVE_SCOPES) {
  const requested = String(scopes || GOOGLE_DRIVE_SCOPES).trim();
  const clientId = await getClientId();
  if (!clientId) throw new Error('Google Drive client ID is not configured.');
  if (!forceAccountSelection && token && Date.now() < tokenExpiresAt && scopesCovered(requested)) {
    return token;
  }
  await waitForGSI();
  return new Promise((resolve, reject) => {
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: requested,
      callback: (response) => {
        if (response.error) {
          reject(new Error(response.error_description || response.error));
          return;
        }
        token = response.access_token;
        tokenExpiresAt = Date.now() + (Number(response.expires_in || 3600) - 60) * 1000;
        tokenScopes = requested;
        resolve(token);
      },
      error_callback: (err) => reject(new Error(err?.message || err?.type || 'Sign-in failed.')),
    });
    client.requestAccessToken(forceAccountSelection ? { prompt: 'select_account' } : {});
  });
}

async function driveFetch(url, options = {}, scopes = GOOGLE_DRIVE_SCOPES) {
  const t = await getDriveAccessToken(false, scopes);
  const headers = new Headers(options.headers || {});
  headers.set('Authorization', `Bearer ${t}`);
  const res = await fetch(url, { ...options, headers });
  if (!res.ok) {
    let msg = res.statusText || 'Google Drive request failed';
    try {
      const data = await res.json();
      msg = data.error?.message || msg;
    } catch (e) {}
    throw new Error(msg);
  }
  return res.json();
}

const getGoogleSheetExportName = (filename) =>
  String(filename || 'EduConnect export').replace(/\.xlsx$/i, '');

function getColumnLetter(col) {
  let n = Number(col);
  let letters = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters || 'A';
}

// Upload an .xlsx file (from the xlsx exporters) to the user's Google Drive.
// With { convertToGoogleSheet: true } Drive converts it to a native Google Sheet.
export async function uploadXlsxToDrive(file, folderId, options = {}) {
  const convertToGoogleSheet = !!options.convertToGoogleSheet;
  const metadata = {
    name: convertToGoogleSheet ? getGoogleSheetExportName(file.filename) : file.filename,
    mimeType: convertToGoogleSheet ? GOOGLE_SHEETS_MIME : XLSX_MIME,
  };
  if (folderId) metadata.parents = [folderId];
  const formData = new FormData();
  formData.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  formData.append('file', file.blob, file.filename);
  return driveFetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,webViewLink',
    { method: 'POST', body: formData },
    convertToGoogleSheet ? GOOGLE_SHEETS_EXPORT_SCOPES : GOOGLE_DRIVE_SCOPES,
  );
}

// Create a Drive folder to hold a multi-teacher export (legacy createGoogleDriveFolder).
export async function createDriveFolder(folderName) {
  return driveFetch(
    'https://www.googleapis.com/drive/v3/files?fields=id,name,webViewLink',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: folderName, mimeType: 'application/vnd.google-apps.folder' }),
    },
  );
}

// Map sheet title → sheetId for a converted spreadsheet (needed for the link batchUpdate).
async function getSheetIdMap(spreadsheetId) {
  const data = await driveFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=sheets(properties(sheetId,title))`,
    {},
    GOOGLE_SHEETS_EXPORT_SCOPES,
  );
  const map = {};
  (data.sheets || []).forEach((sheet) => {
    const props = sheet.properties || {};
    map[props.title] = props.sheetId;
  });
  return map;
}

// Turn the exporter's linkSpecs into Sheets API updateCells requests that make the
// schedule cell a clickable link to its report row (legacy buildGoogleSheetLinkRequests).
function buildGoogleSheetLinkRequests(spreadsheetId, linkSpecs, sheetIds) {
  const baseUrl = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`;
  return (linkSpecs || [])
    .map((spec) => {
      const sourceSheetId = sheetIds[spec.sourceSheetName];
      const targetSheetId = sheetIds[spec.targetSheetName];
      if (sourceSheetId === undefined || targetSheetId === undefined) return null;
      const displayText = String(spec.displayText || '');
      if (!displayText) return null;
      const targetA1 = spec.targetA1 || `${getColumnLetter(spec.targetCol || 1)}${spec.targetRow || 1}`;
      const linkUrl = `${baseUrl}#gid=${targetSheetId}&range=${encodeURIComponent(targetA1)}`;
      return {
        updateCells: {
          range: {
            sheetId: sourceSheetId,
            startRowIndex: spec.sourceRow - 1,
            endRowIndex: spec.sourceRow,
            startColumnIndex: spec.sourceCol - 1,
            endColumnIndex: spec.sourceCol,
          },
          rows: [
            {
              values: [
                {
                  userEnteredValue: { stringValue: displayText },
                  textFormatRuns: [{ startIndex: 0, format: { link: { uri: linkUrl } } }],
                  userEnteredFormat: {
                    textFormat: {
                      foregroundColor: { red: 0.0667, green: 0.3333, blue: 0.8 },
                      underline: true,
                    },
                  },
                },
              ],
            },
          ],
          fields:
            'userEnteredValue,textFormatRuns,userEnteredFormat.textFormat.foregroundColor,userEnteredFormat.textFormat.underline',
        },
      };
    })
    .filter(Boolean);
}

// Re-apply the report hyperlinks on a converted Google Sheet (legacy applyGoogleSheetReportLinks).
async function applyGoogleSheetReportLinks(spreadsheetId, linkSpecs) {
  if (!linkSpecs?.length) return 0;
  const sheetIds = await getSheetIdMap(spreadsheetId);
  const requests = buildGoogleSheetLinkRequests(spreadsheetId, linkSpecs, sheetIds);
  for (let i = 0; i < requests.length; i += 300) {
    await driveFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requests: requests.slice(i, i + 300) }),
      },
      GOOGLE_SHEETS_EXPORT_SCOPES,
    );
  }
  return requests.length;
}

// Upload a multi-file export into one Drive folder; files that carry googleSheetLinks
// are converted to Google Sheets and get their report links re-applied (legacy
// saveXlsxExportToGoogleDrive). NOTE: the v15 also creates a redundant best-effort
// Apps Script macro (script.projects scope) — skipped here; the Sheets-API
// applyGoogleSheetReportLinks already makes the links clickable.
export async function saveXlsxExportToDrive(exportData, onProgress) {
  onProgress?.('Creating folder...');
  const folder = await createDriveFolder(exportData.folderName);
  for (let i = 0; i < exportData.files.length; i++) {
    const file = exportData.files[i];
    onProgress?.(`Uploading ${i + 1}/${exportData.files.length}...`);
    const convertToGoogleSheet = !!file.googleSheetLinks?.length;
    const uploaded = await uploadXlsxToDrive(file, folder.id, { convertToGoogleSheet });
    if (convertToGoogleSheet) {
      onProgress?.(`Fixing links ${i + 1}/${exportData.files.length}...`);
      try {
        await applyGoogleSheetReportLinks(uploaded.id, file.googleSheetLinks);
      } catch (e) {
        // Links are a nice-to-have; the converted sheet itself is already saved.
        console.warn('Could not apply Google Sheet report links:', e);
      }
    }
  }
  return folder;
}
