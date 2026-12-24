import { describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { REPO_ROOT as ROOT } from '../helpers/repo';

// The ace-mobile CLI and boot hook (infra/capabilities/android-emulator/image/cli)
// are Python, because they run on the capability machine, which has python3
// and no node. Their unit tests are stdlib unittest against recorded fixtures.
// This file is what puts them in `clean-install`'s unit shards: vitest is the
// only runner CI has, and a Python suite nothing invokes is a suite that is
// silently never run.

const CAP = join(ROOT, 'infra', 'capabilities', 'android-emulator')

describe('ace-mobile CLI (python unittest)', () => {
  it('passes', () => {
    // The suite gets its own TMPDIR so we can prove afterwards that nothing it
    // started is still running. The launcher tests spawn a fake
    // `bin/emulator -avd ACE_Pixel_API_34` from a temp dir; a leaked one sat at
    // ppid 1 forever and made the Mac's local mobile backend refuse the real
    // AVD as "held by live pid N" (38 were found on one machine).
    const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'ace-emu-cli-tests-')))
    let r
    try {
      r = spawnSync(
        'python3',
        ['-m', 'unittest', 'discover', '-s', join(CAP, 'image', 'cli', 'tests'), '-t', join(CAP, 'image', 'cli', 'tests')],
        { encoding: 'utf8', timeout: 170_000, env: { ...process.env, TMPDIR: tmp } },
      )
      const left = spawnSync('pgrep', ['-fl', `${tmp}/`], { encoding: 'utf8' })
      expect(left.error, 'pgrep is needed for the leak check').toBeUndefined()
      expect(left.stdout.trim(), 'the python suite left processes running from its temp dir').toBe('')
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
    if (r.status !== 0) console.error(r.stdout, r.stderr)
    expect(r.error).toBeUndefined()
    expect(r.status).toBe(0)
    // unittest reports on stderr; make sure tests actually ran.
    expect(r.stderr).toMatch(/Ran [1-9]\d* tests/)
    // The suite runs the real launcher and bake scripts against fakes (~25 s
    // alone, more on a loaded shard), past vitest's 30 s default.
  }, 180_000)
})

describe('capability scripts pass shellcheck', () => {
  const scripts = [
    '_common.sh', 'deploy.sh', 'bake.sh', 'teardown.sh',
    'image/files/ace-emulator-launch',
    'image/scripts/00-base.sh', 'image/scripts/10-android-sdk.sh', 'image/scripts/20-avd.sh',
    'image/scripts/30-maestro.sh', 'image/scripts/40-commcare-apk.sh', 'image/scripts/50-states.sh',
    'image/scripts/60-systemd.sh',
  ]
  const have = spawnSync('shellcheck', ['--version']).status === 0
  // GitHub's ubuntu runners ship shellcheck; on CI its absence is a failure, not
  // a skip, so this check cannot go quietly green.
  it.runIf(have || process.env.CI)('shellcheck -x', () => {
    expect(have, 'shellcheck is not installed on this CI runner').toBe(true)
    const r = spawnSync('shellcheck', ['-x', ...scripts], { cwd: CAP, encoding: 'utf8' })
    if (r.status !== 0) console.error(r.stdout, r.stderr)
    expect(r.status).toBe(0)
  })
})
