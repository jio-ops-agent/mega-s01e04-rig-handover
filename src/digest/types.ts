// Plan morning-digest § 1. The contract every part of § 2 builds on; the reader is in reader.ts.

export type RunStatus = 'ok' | 'retry' | 'fail';

// One line of runs/<night>.jsonl, after parsing.
export type RunLine = {
  at: string;
  job: string;
  status: RunStatus;
  owner: string | null;
  error?: string;
};

// One row per job for a night.
export type DigestRow = {
  job: string;
  owner: string | null; // null renders as —
  runs: number; // lines for this job
  retries: number; // lines with status retry
  fails: number; // lines with status fail
  lastStatus: RunStatus;
  lastError: string | null; // latest error this job logged
  firstAt: string; // as in the log, offset kept
  lastAt: string;
};

export type Night = {
  night: string; // YYYY-MM-DD, the file name
  rows: DigestRow[]; // sorted by job
  badLines: number; // lines that did not parse; counted, never thrown
};

// null: no file for that night (the page answers 404). An empty file gives rows: [].
export type ReadNight = (runsDir: string, night: string) => Night | null;

// Implemented in src/digest/reader.ts as: export const readNight: ReadNight
export declare function readNight(runsDir: string, night: string): Night | null;
