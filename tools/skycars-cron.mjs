/*
  Hostinger account cron entry point.
  Runs the protected Sky Cars reply queue + automation/automatic-supervision workers.
  Secrets are read from the server env file; they are never embedded in the cron command.
*/
const secret = process.env.AUTOMATION_CRON_SECRET || process.env.WHATSAPP_SERVICE_SECRET || '';
if (!secret) {
  console.error('Missing AUTOMATION_CRON_SECRET / WHATSAPP_SERVICE_SECRET');
  process.exit(2);
}
const base = String(process.env.NEXT_PUBLIC_SITE_URL || 'https://skyshcars.com').replace(/\/$/, '');
const paths = ['/api/cron/ai-replies', '/api/cron/automation'];
const results = await Promise.all(paths.map(async path => {
  try {
    const response = await fetch(base + path, {
      headers: { Authorization: `Bearer ${secret}` },
      signal: AbortSignal.timeout(45_000),
    });
    const body = await response.json().catch(() => ({}));
    return { path, status: response.status, ok: response.ok, result: response.ok ? ['ok', body] : ['error', body] };
  } catch (error) {
    return { path, status: 0, ok: false, result: ['error', String(error?.message || error)] };
  }
}));
for (const item of results) console.log(JSON.stringify(item));
if (results.some(item => !item.ok)) process.exitCode = 1;
