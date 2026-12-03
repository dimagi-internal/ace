import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../helpers/repo';

/**
 * "As me": how a person gets ACE to write Connect Labs as themselves.
 *
 * ## The failure class
 *
 * A member's ACE on their own laptop (2026-10-27) held two labs connections and reported
 * both as the member. That was only because ACE's vault had not loaded there: the plugin's
 * connection signs in with ACE's `LABS_MCP_TOKEN` (ace@dimagi-ai.com) the moment it does,
 * and nothing would have said so. On the owner's machine the claude.ai connector, which
 * looks like "the person's", was signed in as ace@dimagi-ai.com. Neither connection's
 * identity follows from its name, so a write "as me" could land as ACE with no signal.
 *
 * ## The rule
 *
 * One phrase ("as me"), one identity check (`labs_context` returns `user.email`), no
 * fallback to another account, and every labs write names its account first. The skills a
 * person reaches for to change a live labs object link the rule.
 *
 * Observed: the member's laptop could not load ACE's vault because its TPM device key had
 * no ECDH key, fixed by dimagi-internal/canopy#1081; the flip to ace@ follows that fix.
 */

const read = (...p: string[]) => readFileSync(join(REPO_ROOT, ...p), 'utf8');
const RULE = read('skills', '_acting-as-you.md');

describe('acting as you ("as me")', () => {
  it('the rule names the phrase, the identity check and the no-fallback stop', () => {
    expect(RULE).toMatch(/\*\*"as me"\*\*/);
    expect(RULE).toMatch(/labs_context\(\{search: "zzzz-no-match"\}\)/);
    expect(RULE).toMatch(/user: \{username, email\}/);
    expect(RULE).toMatch(/None matches → \*\*stop\*\*/);
    expect(RULE).toMatch(/Never fall back/);
    expect(RULE).toMatch(/Before any labs write, say who it will be as/);
  });

  it('says identity is read, never inferred from the tool name', () => {
    expect(RULE).toMatch(/mcp__plugin_ace_connect-labs__\*/);
    expect(RULE).toMatch(/mcp__connect_labs__\*/);
    expect(RULE).toMatch(/never assume it from the name/);
  });

  it('is honest that only labs can be "as me"', () => {
    expect(RULE).toMatch(/Only labs can be "as me" today/);
  });

  // 2026-11-05 (Niger SMC, P15): asked to read the live CHC programme definitions, ACE said it could
  // not see them and offered a vault change or a new connection. Labs already had the first-class ask,
  // a temporary token (connect-labs docs/MCP_SETUP.md); ACE never named it.
  it('names the temporary-token ask, its no-user-visit default and its localhost limit', () => {
    expect(RULE).toMatch(/## Short-lived access to what ACE's own account cannot reach/);
    expect(RULE).toMatch(/--temporary --no-uservisit-data/);
    expect(RULE).toMatch(/one hour, no renewal/);
    expect(RULE).toMatch(/never a real visit row/);
    expect(RULE).toMatch(/_validate_callback/);
    expect(RULE).toMatch(/never write a sign-in script against `\/o\/register\/`/);
    expect(RULE).toMatch(/Never ask for the token in chat/);
  });

  it('asks for a temporary token from off the person\'s computer, not only via localhost', () => {
    // From Slack / email / a cloud runner the 127.0.0.1 helper has nowhere to land;
    // labs' agent request (request_agent_token.py) is the way in there.
    expect(RULE).toMatch(/request_agent_token\.py ask https:\/\/labs\.connect\.dimagi\.com --reason/);
    expect(RULE).toMatch(/request_agent_token\.py collect <ref>/);
    expect(RULE).not.toMatch(/In a cloud-runner turn the token has nowhere to land/);
  });

  // 2026-11-17 (#connect-mbw-canopy): asked which programmes trigger relearn tasks, ACE answered
  // from its own labs account (4 Kangaroo Care orgs, not the real CHC audit), never offered the
  // person a way to lend it their view, and told them to ask "someone with wider Labs access".
  // The rule reacted only to "not found" or to a person asking for a token.
  it('offers the temporary token first when ACE\'s own view is partial, not only on request', () => {
    expect(RULE).toMatch(/### Offer it first when ACE's view is partial/);
    expect(RULE).toMatch(/fewer orgs, programmes, opportunities or workflows than\s+the question implies/);
    expect(RULE).toMatch(/\*\*first reply\*\*/);
    expect(RULE).toMatch(/this is ACE's account, not your access settings/);
    expect(RULE).toMatch(/\*\*no user\s+visit data\*\*, and `--level full` only when the job needs visit rows/);
    expect(RULE).toMatch(/posts the `approve_url` in the same reply/);
    expect(RULE).toMatch(/`collect` on its \*\*next turn in that conversation\*\*/);
    expect(RULE).toMatch(/waits 30 minutes/);
  });

  // With a token approved for a read, ACE once registered guessed projects and started a full
  // sync as the person to find out where the data was.
  it('only reads with a temporary token, and asks for a write or an unknown target instead of trying', () => {
    expect(RULE).toMatch(/It only reads, even when it would let you write/);
    expect(RULE).toMatch(/name the\s+write and its target to the person, and wait for their yes/);
    expect(RULE).toMatch(/never register or sync to find out/);
  });

  it('tells people not to put their own token in LABS_MCP_TOKEN', () => {
    expect(RULE).toMatch(/Never put your own labs token into `LABS_MCP_TOKEN`/);
  });

  // The skills a person uses to change a live labs object, plus the explainer.
  const LINKERS = [
    ['skills', 'explain-ace', 'SKILL.md'],
    ['skills', 'partner-on-connect-program', 'SKILL.md'],
    ['skills', 'labs-workflow-repoint', 'SKILL.md'],
    ['skills', 'semantic-registry-author', 'SKILL.md'],
    ['skills', '_labs-on-a-page.md'],
  ];
  it.each(LINKERS)('%s/%s links the rule', (...p) => {
    expect(read(...p)).toContain('_acting-as-you.md');
  });

  it('CLAUDE.md states it', () => {
    expect(read('CLAUDE.md')).toMatch(/a person gets ACE to write labs as themselves by saying "as me"/);
  });
});
