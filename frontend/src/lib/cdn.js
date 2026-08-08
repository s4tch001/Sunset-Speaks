// Thin accessors for the CDN libraries loaded as <script> tags in index.html.
// Keeping them on window (rather than npm-bundling) preserves the exact versions
// the legacy app shipped. A future npm migration only touches this one file.

export const getDOMPurify = () => window.DOMPurify || null;
export const getExcelJS = () => window.ExcelJS || null;
export const getHtml2Canvas = () => window.html2canvas || null;
export const getJSZip = () => window.JSZip || null;

// Google Identity Services self-registers window.google.accounts once the
// async-deferred GSI script finishes loading. Callers must guard on this.
export const getGoogle = () => window.google || null;
export const isGoogleReady = () => !!(window.google && window.google.accounts);

// Resolve once the GSI client is available (with a timeout guard).
export function whenGoogleReady(timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    if (isGoogleReady()) return resolve(window.google);
    const start = Date.now();
    const t = setInterval(() => {
      if (isGoogleReady()) {
        clearInterval(t);
        resolve(window.google);
      } else if (Date.now() - start > timeoutMs) {
        clearInterval(t);
        reject(new Error('Google Sign-In failed to load'));
      }
    }, 100);
  });
}
