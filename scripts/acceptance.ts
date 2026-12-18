// Acceptance checks for plan morning-digest, run by acceptance.yml.
// Usage: pnpm -s exec tsx scripts/acceptance.ts <reader|page|json|board|preview|clean> [url]
// Each check prints one line and exits non-zero when it fails. Reads runs/ only, never writes it.
import type { RigConfig } from '../src/config.js';

const config: RigConfig = { adapter: 'shim', installed: '2026-10-29T14:06:00+01:00', beatEverySeconds: 60, runsDir: 'runs' };
const NIGHT = '2026-10-28';
const JOBS = ['digest/render', 'fixtures/refresh', 'lane/sync', 'notes/backup', 'rig/rotate-logs'];

function fail(msg: string): never {
  console.log(`FAIL ${msg}`);
  process.exit(1);
}

async function app() {
  const { createApp } = await import('../src/app.js');
  return createApp(config);
}

// Order in which the jobs appear in a page's HTML.
function orderIn(html: string): string[] {
  return JOBS.filter((j) => html.includes(`>${j}<`)).sort((a, b) => html.indexOf(`>${a}<`) - html.indexOf(`>${b}<`));
}

const check = process.argv[2];

if (check === 'reader') {
  const { readNight } = await import('../src/digest/reader.js');
  const n = readNight('runs', NIGHT);
  if (!n) fail('readNight returned null for 2026-10-28');
  const jobs = n.rows.map((r) => r.job);
  const fixtures = n.rows.find((r) => r.job === 'fixtures/refresh');
  const render = n.rows.find((r) => r.job === 'digest/render');
  if (readNight('runs', '2026-10-30') !== null) fail('missing night is not null');
  console.log(`rows=${n.rows.length} bad=${n.badLines} order=${jobs.join(',')} fixtures.retries=${fixtures?.retries} render.owner=${render?.owner}`);
} else if (check === 'page') {
  const a = await app();
  const r = await a.request(`/digest/${NIGHT}`);
  const html = await r.text();
  const order = orderIn(html);
  const missing = (await a.request('/digest/2026-10-30')).status;
  const bad = (await a.request('/digest/..%2F..%2Frig')).status;
  console.log(`status=${r.status} jobs=${order.length}/5 sorted=${order.join(',') === JOBS.join(',')} owner-dash=${html.includes('—')} missing=${missing} bad-night=${bad}`);
} else if (check === 'json') {
  const a = await app();
  const page = await (await a.request(`/digest/${NIGHT}`)).text();
  const r = await a.request(`/api/digest/${NIGHT}`);
  const body = (await r.json()) as { rows: { job: string }[] };
  const jsonOrder = body.rows.map((x) => x.job).join(',');
  console.log(`status=${r.status} parity=${jsonOrder === orderIn(page).join(',') ? 'same' : 'DIFFERENT'} json=${jsonOrder}`);
} else if (check === 'board') {
  const a = await app();
  const html = await (await a.request('/')).text();
  const links = [...html.matchAll(/href="\/digest\/(\d{4}-\d{2}-\d{2})"/g)].map((m) => m[1]);
  let rendered = 0;
  for (const n of links) if ((await a.request(`/digest/${n}`)).status === 200) rendered++;
  console.log(`links=${links.length} rendered=${rendered} nights=${links.join(',')}`);
} else if (check === 'preview' || check === 'clean') {
  const url = process.argv[3] ?? fail('url missing');
  const r = await fetch(url, { headers: { 'cache-control': 'no-cache' } });
  const html = await r.text();
  const marker = /class="marker">([^<]*)</.exec(html)?.[1] ?? '(no banner)';
  const state = marker === 'no marker set' ? 'unmarked' : marker === '(no banner)' ? 'no-banner' : 'marked';
  console.log(`status=${r.status} jobs=${orderIn(html).length}/5 banner=${state}`);
} else {
  fail(`unknown check ${check}`);
}
