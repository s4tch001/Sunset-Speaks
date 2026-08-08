// Base URL of the Cloudflare Worker API.
//
// Topology: the SPA is served by Cloudflare Pages and the API/D1/R2/DO live on a
// SEPARATE Worker at worker.educonnect.workers.dev. So in production the SPA calls
// the API cross-origin (CORS is enabled worker-side: Access-Control-Allow-Origin
// "*", token auth — no cookies). Locally, `wrangler dev` exposes the worker on
// :8787 while Vite serves the SPA on :5173. The ?api= override is preserved for
// ad-hoc testing / quick-tunnels.
const PROD_WORKER_URL = 'https://worker.educonnect.workers.dev';
export const WORKER_URL = (() => {
  const override = new URLSearchParams(window.location.search).get('api');
  if (override) return override.replace(/\/+$/, '');
  const h = window.location.hostname;
  if (h === 'localhost' || h === '127.0.0.1') return 'http://localhost:8787';
  // Production (Pages origin) + any other host: call the dedicated API Worker.
  // Use ?api= to point elsewhere (e.g. a quick-tunnel) during testing.
  return PROD_WORKER_URL;
})();

// WebSocket base for the /ws notifications endpoint (http -> ws, https -> wss).
export const WS_BASE = WORKER_URL.replace(/^http/i, 'ws');
