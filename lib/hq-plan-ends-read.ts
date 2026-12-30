/**
 * Which HQ project spaces ACE's live work uses, for `bin/ace-hq-plan-ends`. Reads only.
 *
 * The base is HQ's own list of the spaces ACE belongs to: it builds in those, or copies apps from them.
 * Active opportunities in ACE's Connect orgs and recent runs add the spaces ACE does not belong to,
 * which can only be named: Connect and a run record say which space, not which HQ server.
 */
import { parse } from 'yaml';

import type { ConnectClient } from '../mcp/connect/client.js';
import type { Space, SpaceList } from './hq-plan-ends.js';

export interface UsedSpaces {
  spaces: { domain: string; usedBy: string }[];
  problems: string[];
}
export interface SpaceSources {
  /** Every HQ server ACE is configured for; `domain` is its home space there. */
  servers: { server: string; baseUrl: string; domain?: string }[];
  memberSpaces(server: string): Promise<string[]>;
  opportunitySpaces(): Promise<UsedSpaces>;
  runSpaces(): Promise<UsedSpaces>;
}

export async function liveSpaces(src: SpaceSources): Promise<SpaceList> {
  const problems: string[] = [];
  const attempt = async <T>(what: string, read: () => Promise<T>, otherwise: T): Promise<T> => {
    try {
      return await read();
    } catch (e) {
      problems.push(`${what} could not be read, so a space may be missing here: ${(e as Error).message.split('\n')[0]}`);
      return otherwise;
    }
  };
  const none: UsedSpaces = { spaces: [], problems: [] };
  const [members, opportunities, runs] = await Promise.all([
    Promise.all(src.servers.map((s) => attempt(`The spaces ACE belongs to on ${s.baseUrl}`, () => src.memberSpaces(s.server), [] as string[]))),
    attempt("The opportunities in ACE's Connect orgs", src.opportunitySpaces, none),
    attempt('The runs on Drive', src.runSpaces, none),
  ]);
  problems.push(...opportunities.problems, ...runs.problems);

  const spaces = new Map<string, Space>();
  src.servers.forEach((s, i) => {
    const add = (name: string, why: string) => {
      const domain = name.toLowerCase();
      const known = spaces.get(`${s.server}/${domain}`);
      if (known) known.usedBy.push(why);
      else spaces.set(`${s.server}/${domain}`, { domain, server: s.server, baseUrl: s.baseUrl, usedBy: [why] });
    };
    if (s.domain) add(s.domain, "ACE's home space");
    for (const domain of new Set(members[i])) add(domain, 'ACE is a member');
  });

  const outside = new Map<string, string[]>();
  for (const { domain: name, usedBy } of [...opportunities.spaces, ...runs.spaces]) {
    const domain = name.toLowerCase();
    const known = [...spaces.values()].filter((s) => s.domain === domain);
    for (const s of known) if (!s.usedBy.includes(usedBy)) s.usedBy.push(usedBy);
    if (!known.length) outside.set(domain, [...new Set([...(outside.get(domain) ?? []), usedBy])]);
  }
  return {
    spaces: [...spaces.values()],
    unreachable: [...outside].map(([space, by]) => ({
      space,
      why: `ACE is not a member of it on any HQ server it can reach. Used by ${by.slice(0, 5).join('; ')}${by.length > 5 ? `; and ${by.length - 5} more` : ''}`,
    })),
    problems,
  };
}

/** The spaces of the apps a run made. Throws when the record cannot be parsed. */
export function spacesInRun(text: string): string[] {
  const apps = parse(text)?.phases?.['commcare-setup']?.products?.apps;
  if (!apps || typeof apps !== 'object') return [];
  const said = JSON.stringify(apps);
  const named = [apps, ...Object.values(apps)].map((a) => (a as { domain?: unknown } | null)?.domain).filter((d): d is string => typeof d === 'string' && d !== '');
  return [...new Set([...named, ...[...said.matchAll(/commcarehq\.org\/a\/([\w.-]+)/g)].map((m) => m[1])])];
}

type Listed = Pick<ConnectClient, 'listOpportunities' | 'getOpportunity'>;

/** The spaces of the active opportunities these orgs run or hold. */
export async function spacesOfOpportunities(orgs: string[], connect: Listed): Promise<UsedSpaces> {
  const spaces: UsedSpaces['spaces'] = [];
  const problems: string[] = [];
  /** Both the org that runs an opportunity and the one that holds it list it; often only one can open it. */
  const listedBy = new Map<string, { name: string; orgs: string[] }>();
  for (const organization_slug of orgs) {
    try {
      const { opportunities, listing } = await connect.listOpportunities({ organization_slug });
      if (!listing?.complete) problems.push(`Connect listed the opportunities of ${organization_slug} only in part, so a space may be missing here.`);
      for (const o of opportunities) {
        const known = listedBy.get(o.id);
        if (known) known.orgs.push(organization_slug);
        else listedBy.set(o.id, { name: o.name, orgs: [organization_slug] });
      }
    } catch (e) {
      problems.push(`The opportunities of ${organization_slug} could not be read, so a space may be missing here: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  const queue = [...listedBy];
  await Promise.all(Array.from({ length: 8 }, async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [opportunity_id, { name, orgs: readers }] = next;
      let why = '';
      for (const organization_slug of readers) {
        try {
          const opp = await connect.getOpportunity({ organization_slug, opportunity_id });
          why = '';
          // Without the edit form (it alone gives the short description) an inactive reading may be wrong.
          if (!opp.active && opp.short_description !== undefined) break;
          const domains = new Set([opp.learn_app?.cc_domain, opp.deliver_app?.cc_domain].filter((d): d is string => Boolean(d)));
          for (const domain of domains) spaces.push({ domain, usedBy: `Connect opportunity ${name}` });
          // Set up only in part: Connect shows no page for it, and nobody can work in it yet.
          if (domains.size || opp.dashboard_read === 'setup_incomplete') break;
          why = 'Connect does not show its apps';
        } catch (e) {
          why = (e as Error).message.split('\n')[0];
        }
      }
      if (why) problems.push(`The project space of Connect opportunity ${name} is not known: ${why}`);
    }
  }));
  return { spaces, problems };
}
