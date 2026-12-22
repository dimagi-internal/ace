import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/**
 * True when the module whose `import.meta.url` is passed is the script node was
 * asked to run, not an import.
 *
 * Never hand-write "file://" + argv[1] for this. On Windows the module URL is
 * `file:///C:/a%20b/x.ts` and argv[1] is `C:\a b\x.ts`, so the comparison is
 * always false and the script exits 0 having done nothing. A path with a space,
 * or reached through a symlink, fails the same way on macOS and Linux.
 */
export function isMain(moduleUrl: string, argv1: string | undefined = process.argv[1]): boolean {
  if (!argv1) return false;
  try {
    return moduleUrl === pathToFileURL(realpathSync(argv1)).href;
  } catch {
    return false;
  }
}
