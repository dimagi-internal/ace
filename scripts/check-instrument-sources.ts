#!/usr/bin/env tsx
/**
 * Which published instruments a design needs and the run's inputs do not hold, all at once.
 *
 *   ace-tsx scripts/check-instrument-sources.ts <instruments.json>
 *
 * The file is a JSON array, one object per `[FIXED]` instrument in the PDD:
 * `{instrumentName, manifestEntry, subfolderCandidates, manifestRecordsSubfolders}`
 * (`resolveInstrumentSource`, lib/instrument-constants.ts). Prints the result; exit 1 when a
 * source is missing or ambiguous, 2 when the file cannot be used.
 */
import { readFileSync } from 'node:fs';
import { resolveAllInstrumentSources } from '../lib/instrument-constants.js';

function main(): number {
  const [path] = process.argv.slice(2);
  let instruments: any;
  try {
    instruments = JSON.parse(readFileSync(path ?? '', 'utf8'));
    if (!Array.isArray(instruments) || instruments.some((i) => !i?.instrumentName)) {
      throw new Error('expected an array of objects, each with an instrumentName');
    }
  } catch (e: any) {
    console.error(`check-instrument-sources: ${e.message}`);
    return 2;
  }
  const result = resolveAllInstrumentSources(instruments);
  console.log(JSON.stringify(result, null, 2));
  return result.ok ? 0 : 1;
}

process.exit(main());
