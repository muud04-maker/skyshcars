/*
  Hostinger's LiteSpeed Node runner (lsnode) exits an idle server worker after 300 seconds
  without a request.  That produced 282 cold starts in four days, so visitors repeatedly hit
  cold/blank/503 responses.  Keep this worker alive with a light self-request well inside
  the 300-second window.  Only the Node server runtime runs this, never the browser or build.
*/
const KEEPALIVE_MS = 120_000;
const FIRST_PING_MS = 45_000;

export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const g = globalThis as any;
  if (g.__skycarsKeepAlive?.timer) return;

  const base = String(process.env.NEXT_PUBLIC_SITE_URL || 'https://skyshcars.com').replace(/\/$/, '');
  const state: { startedAt: string; lastPingAt: string | null; lastStatus: number; lastError: string; timer?: ReturnType<typeof setInterval> } =
    { startedAt: new Date().toISOString(), lastPingAt: null, lastStatus: 0, lastError: '' };
  g.__skycarsKeepAlive = state;

  const ping = async () => {
    try {
      const res = await fetch(base + '/api/health', { cache: 'no-store', signal: AbortSignal.timeout(20_000) });
      state.lastPingAt = new Date().toISOString();
      state.lastStatus = res.status;
      state.lastError = '';
      if (res.status >= 500) console.error('KEEPALIVE_HEALTH_' + res.status, state.lastPingAt);
    } catch (error: any) {
      state.lastError = String(error?.message || error).slice(0, 200);
      console.error('KEEPALIVE_FAILED', state.lastError);
    }
  };

  const first = setTimeout(ping, FIRST_PING_MS);
  const timer = setInterval(ping, KEEPALIVE_MS);
  // Never keep a build or a shutting-down server process alive just for this heartbeat.
  first.unref?.();
  timer.unref?.();
  state.timer = timer;
  g.__skycarsKeepAlive = state;
}
