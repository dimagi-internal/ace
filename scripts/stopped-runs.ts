/**
 * `bin/ace-stopped-runs` with the real Drive, canopy-web and board. What counts as a stopped run, and
 * the card it gets: `lib/stopped-runs.ts`. What is read: `lib/stopped-runs-read.ts`.
 */
import { canopyApiBase, canopyExe, canopyToken, canopyTokenProblem } from '../lib/ace-canopy-pat.js';
import { AceGoogleAuth } from '../lib/ace-google-auth.js';
import { google } from '../lib/google-shim.js';
import { canopySessions, driveRuns } from '../lib/stopped-runs-read.js';
import { canopyBoard, main } from '../lib/stopped-runs.js';

/** The canopy-web workspace ACE's sessions and board live in. */
const WORKSPACE = process.env.CANOPY_WEB_WORKSPACE || 'connect';

async function canopyGet(path: string): Promise<unknown> {
  const token = canopyToken();
  if (!token) throw new Error(canopyTokenProblem());
  const res = await fetch(`${canopyApiBase()}/api/w/${WORKSPACE}/canopy-sessions/${path}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(30_000),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`canopy-web answered HTTP ${res.status}`);
  return res.json();
}

process.exitCode = await main(process.argv.slice(2), {
  now: Date.now(),
  ...driveRuns(google.drive({ version: 'v3', auth: new AceGoogleAuth() })),
  sessions: canopySessions(canopyGet),
  board: canopyBoard(canopyExe() ?? 'canopy'),
  print: (line) => console.log(line),
});
