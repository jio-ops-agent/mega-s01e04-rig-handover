import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import type { Night } from '../src/digest/types.js';

// Fixtures live in a temp dir. runs/ is real nights and is never written to.
let runsDir = '';

const line = (at: string, job: string, status: string, owner: string | null, error?: string) =>
  JSON.stringify(error === undefined ? { at, job, status, owner } : { at, job, status, owner, error });

const NIGHT_OK = '2026-10-28';
const NIGHT_BAD = '2026-10-27';
const NIGHT_EMPTY = '2026-10-26';

beforeAll(() => {
  runsDir = mkdtempSync(path.join(tmpdir(), 'rig-runs-'));
  // Rows given out of order on purpose: the output must sort by job.
  writeFileSync(
    path.join(runsDir, `${NIGHT_OK}.jsonl`),
    [
      line('2026-10-28T23:00:02+01:00', 'b/job', 'ok', 'x'),
      line('2026-10-28T23:05:00+01:00', 'a/job', 'retry', null, 'timeout'),
      line('2026-10-28T23:06:00+01:00', 'a/job', 'retry', null, 'timeout'),
      line('2026-10-28T23:07:00+01:00', 'a/job', 'retry', null, 'timeout'),
      line('2026-10-28T23:08:00+01:00', 'c/job', 'fail', 'y', 'boom'),
    ].join('\n') + '\n',
  );
  writeFileSync(
    path.join(runsDir, `${NIGHT_BAD}.jsonl`),
    [
      line('2026-10-27T23:00:00+01:00', 'a/job', 'ok', 'x'),
      'this is not json',
      line('2026-10-27T23:01:00+01:00', 'b/job', 'ok', 'x'),
    ].join('\n') + '\n',
  );
  writeFileSync(path.join(runsDir, `${NIGHT_EMPTY}.jsonl`), '');
});

afterAll(() => {
  rmSync(runsDir, { recursive: true, force: true });
});

const app = () =>
  createApp({
    adapter: 'shim',
    installed: '2026-10-29T14:06:00+01:00',
    beatEverySeconds: 60,
    runsDir,
  });

// Position of each job's own cell in the page; -1 when missing.
function cellIndex(html: string, job: string): number {
  return html.indexOf(`<td>${job}</td>`);
}

describe('GET /digest/:night (page)', () => {
  it('answers 200 with a table, one row per job sorted by job', async () => {
    const res = await app().request(`/digest/${NIGHT_OK}`);
    const html = await res.text();
    expect(res.status).toBe(200);
    expect(html).toContain('<table');
    const a = cellIndex(html, 'a/job');
    const b = cellIndex(html, 'b/job');
    const c = cellIndex(html, 'c/job');
    expect(a).toBeGreaterThan(-1);
    expect(b).toBeGreaterThan(a);
    expect(c).toBeGreaterThan(b);
  });

  it('shows a null owner as —', async () => {
    const html = await (await app().request(`/digest/${NIGHT_OK}`)).text();
    // a/job has owner null in every line.
    expect(html).toMatch(/<td>a\/job<\/td>[\s\S]*?—/);
  });

  it('marks a row with 3+ retries or any fail with class warn', async () => {
    const html = await (await app().request(`/digest/${NIGHT_OK}`)).text();
    // The attributes of the <tr> that holds a job's own cell, so one row's class can't leak into another's.
    const rowAttrs = (job: string) => new RegExp(`<tr([^>]*)><td>${job.replace('/', '\\/')}</td>`).exec(html)?.[1];
    // a/job has 3 retries; c/job has a fail.
    expect(rowAttrs('a/job')).toContain('warn');
    expect(rowAttrs('c/job')).toContain('warn');
    // b/job is clean and must not be flagged.
    expect(rowAttrs('b/job')).toBe('');
  });

  it('says how many lines could not be read when there are bad lines', async () => {
    const html = await (await app().request(`/digest/${NIGHT_BAD}`)).text();
    expect(html).toMatch(/\b1\b[^<]*could not be read/);
  });

  it('answers 404 for a night with no file', async () => {
    const res = await app().request('/digest/2026-01-01');
    expect(res.status).toBe(404);
  });

  it('answers 404 for a night that is not YYYY-MM-DD', async () => {
    const res = await app().request('/digest/not-a-night');
    expect(res.status).toBe(404);
  });

  it('answers 200 and says "nothing ran" for an empty night', async () => {
    const res = await app().request(`/digest/${NIGHT_EMPTY}`);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('nothing ran');
  });
});

describe('GET /api/digest/:night (JSON)', () => {
  it('answers 200 with night, rows and badLines; rows carry every field', async () => {
    const res = await app().request(`/api/digest/${NIGHT_OK}`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as Night;
    expect(body.night).toBe(NIGHT_OK);
    expect(body.badLines).toBe(0);
    expect(body.rows.map((r) => r.job)).toEqual(['a/job', 'b/job', 'c/job']);
    expect(body.rows[0]).toEqual({
      job: 'a/job',
      owner: null,
      runs: 3,
      retries: 3,
      fails: 0,
      lastStatus: 'retry',
      lastError: 'timeout',
      firstAt: '2026-10-28T23:05:00+01:00',
      lastAt: '2026-10-28T23:07:00+01:00',
    });
    expect(body.rows[1]).toEqual({
      job: 'b/job',
      owner: 'x',
      runs: 1,
      retries: 0,
      fails: 0,
      lastStatus: 'ok',
      lastError: null,
      firstAt: '2026-10-28T23:00:02+01:00',
      lastAt: '2026-10-28T23:00:02+01:00',
    });
    expect(body.rows[2]?.fails).toBe(1);
    expect(body.rows[2]?.lastError).toBe('boom');
  });

  it('answers 404 for a night with no file', async () => {
    const res = await app().request('/api/digest/2026-01-01');
    expect(res.status).toBe(404);
  });

  it('answers 200 with no rows and badLines 0 for an empty file', async () => {
    const res = await app().request(`/api/digest/${NIGHT_EMPTY}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ night: NIGHT_EMPTY, rows: [], badLines: 0 });
  });

  it('counts an unparsable line as a bad line and keeps the good rows', async () => {
    const res = await app().request(`/api/digest/${NIGHT_BAD}`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as Night;
    expect(body.badLines).toBe(1);
    expect(body.rows.map((r) => r.job)).toEqual(['a/job', 'b/job']);
  });
});

describe('page and JSON agree', () => {
  it.each([NIGHT_OK, NIGHT_BAD])('%s lists the same jobs in the same order', async (night) => {
    const body = (await (await app().request(`/api/digest/${night}`)).json()) as Night;
    const html = await (await app().request(`/digest/${night}`)).text();
    const positions = body.rows.map((r) => cellIndex(html, r.job));
    positions.forEach((p) => expect(p).toBeGreaterThan(-1));
    expect([...positions].sort((x, y) => x - y)).toEqual(positions);
  });
});
