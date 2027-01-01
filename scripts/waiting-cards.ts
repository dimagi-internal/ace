/** `bin/ace-waiting-cards` with the real Drive and board. What counts as over: `lib/waiting-cards.ts`. */
import { aceBoardCli } from '../lib/ace-board-cli.js';
import { canopyApiBase, canopyExe, canopyToken, canopyTokenProblem } from '../lib/ace-canopy-pat.js';
import { ACE_WEB } from '../lib/ace-web-sign-in.js';
import { AceGoogleAuth } from '../lib/ace-google-auth.js';
import { google } from '../lib/google-shim.js';
import { runSummaryUrl } from '../lib/run-workspace.js';
import { driveRuns } from '../lib/stopped-runs-read.js';
import { main, type Card } from '../lib/waiting-cards.js';

const board = aceBoardCli(canopyExe() ?? 'canopy');

/** One PATCH for all of a change. The CLI cannot write a link's `waiting_on`. */
async function patch(card: Card, fields: Record<string, unknown>): Promise<void> {
  const token = canopyToken();
  if (!token) throw new Error(canopyTokenProblem());
  const res = await fetch(`${canopyApiBase()}/api/w/${card.workspace}/agents/ace/tasks/${card.key}/`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(fields),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`canopy-web answered HTTP ${res.status}, so the card was not changed`);
}

process.exitCode = await main(process.argv.slice(2), {
  now: Date.now(),
  find: driveRuns(google.drive({ version: 'v3', auth: new AceGoogleAuth() })).find,
  cards: () => JSON.parse(board.call('tasks', '--open', '--full')) as Card[],
  card: (ref) => board.read(ref) as Card | null,
  patch,
  page: (run) => {
    const [workspace, opp, runId] = run.split('/');
    return runSummaryUrl(ACE_WEB, workspace, opp, runId);
  },
  print: (line) => console.log(line),
});
