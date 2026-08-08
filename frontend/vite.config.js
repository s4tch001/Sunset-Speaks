import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Build output goes straight into ../pages-dist so the SAME Cloudflare Worker
// (with the additive `assets` binding) serves index.html + /assets/* and the API.
// assetsDir 'assets' keeps every hashed JS/CSS under /assets/* — matching what the
// worker assets layer and the dev tunnel-proxy allowlist already expose.
//
// NOTE: `vite build` empties ../pages-dist. The legacy vanilla app there is the
// behavioral oracle during migration — only run `build` at cutover (Phase 6).
// For day-to-day work use `npm run dev` (port 5173), which never touches pages-dist.
export default defineConfig({
  plugins: [react()],
  build: {
    outDir: '../pages-dist',
    emptyOutDir: true,
    assetsDir: 'assets',
  },
  server: {
    port: 5173,
    // The browser talks to the Worker directly via WORKER_URL (http://localhost:8787
    // on localhost). CORS is already enabled worker-side, so no proxy is required —
    // this mirrors the established dev behavior of the legacy app.
  },
});
