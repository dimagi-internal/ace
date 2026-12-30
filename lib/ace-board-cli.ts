/** ACE's canopy board through the `canopy` CLI, for the scripts that file cards (stopped runs, HQ plans). */
import { execFileSync } from 'node:child_process';

export interface BoardCli {
  /** `canopy agent <args> --slug ace`; throws the CLI's last error line. */
  call(...args: string[]): string;
  /** One card by its ext_id, or null when the board has none. */
  read(extId: string): Record<string, any> | null;
}

export function aceBoardCli(canopy: string): BoardCli {
  const call = (...args: string[]): string => {
    try {
      // A whole board is over a megabyte, Node's default limit.
      return execFileSync(canopy, ['agent', ...args, '--slug', 'ace'], {
        encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60_000, maxBuffer: 64 * 1024 * 1024,
      });
    } catch (e) {
      const why = String((e as { stderr?: string }).stderr || (e as Error).message).trim();
      throw new Error(why.split('\n').pop());
    }
  };
  return {
    call,
    read(extId) {
      try {
        return JSON.parse(call('task', extId, '--full'));
      } catch (e) {
        if (/no task '/.test((e as Error).message)) return null;
        throw e;
      }
    },
  };
}
