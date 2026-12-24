/**
 * How a test runs one of the repo's TypeScript scripts as a real process.
 *
 * `npx tsx` starts three Node processes (npx, the tsx CLI, the script); this starts one, which is
 * most of what a spawning test costs. The loader is named by absolute path, so it works from any
 * `cwd` and with a stripped `PATH`.
 *
 *     spawnSync(process.execPath, [...TSX, script, ...args])
 */
import { pathToFileURL } from 'node:url';
import { repoPath } from './repo';

export const TSX = ['--import', pathToFileURL(repoPath('node_modules/tsx/dist/loader.mjs')).href];

/** The tsx CLI, for `-e <TypeScript>`, which the loader alone does not compile. */
export const TSX_CLI = repoPath('node_modules/tsx/dist/cli.mjs');
