/**
 * Phase 4 reuse-path org gate (ace#3128) — CLI over `resolveReusedProgramOrg`
 * in lib/connect-orgs.ts. Pure: no network.
 *
 *   npx tsx scripts/check-reused-program-org.ts \
 *     --recorded <opp.yaml.connect.program.url> --pm-org <connect_orgs.pm_org> \
 *     [--tenancy-pm-org <bound tenancy connect_pm_org>]
 *
 * Exit 0 with `status: ok` + `decision: reuse | verify-live` + `org:`;
 * exit 2 with `status: fail` + `code: CONNECT_PROGRAM_ORG_CONFLICT` + `remediation`.
 * Called by skills/connect-program-setup Step 3 (reuse path).
 */
import { resolveReusedProgramOrg, ConnectProgramOrgConflictError } from '../lib/connect-orgs.js';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const pm = arg('--pm-org');
if (!pm) {
  process.stderr.write('usage: check-reused-program-org.ts --recorded <url|org> --pm-org <org> [--tenancy-pm-org <org>]\n');
  process.exit(64);
}
try {
  const r = resolveReusedProgramOrg({
    recorded: arg('--recorded') ?? null,
    pm_org: pm,
    tenancy_pm_org: arg('--tenancy-pm-org') ?? null,
  });
  process.stdout.write(
    [
      'reused_program_org:',
      '  status: ok',
      `  decision: ${r.decision}`,
      `  org: "${r.org}"`,
      `  recorded_org: ${r.recorded_org === null ? 'null' : `"${r.recorded_org}"`}`,
    ].join('\n') + '\n',
  );
  process.exit(0);
} catch (e) {
  if (!(e instanceof ConnectProgramOrgConflictError)) throw e;
  process.stdout.write(
    [
      'reused_program_org:',
      '  status: fail',
      `  code: ${e.code}`,
      `  program_org: "${e.program_org}"`,
      `  pm_org: "${e.pm_org}"`,
      `  message: ${JSON.stringify(e.message)}`,
      `  remediation: ${JSON.stringify(e.remediation)}`,
    ].join('\n') + '\n',
  );
  process.exit(2);
}
