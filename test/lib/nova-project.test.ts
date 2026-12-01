/**
 * lib/nova-project.ts — one Nova Project per opp (ace#3126).
 *
 * LIST_PROJECTS below is VERBATIM from `list_projects` on ACE's Nova key,
 * 2026-12-01 (the only Project then: the shared Personal one every ACE build
 * used). The `create_project` answer is mocked: no Project was created to write
 * this, because Projects cannot be deleted.
 */
import { describe, it, expect } from 'vitest';
import {
  NOVA_PROJECT_NAME_MAX,
  NovaProjectError,
  novaProjectName,
  planNovaProject,
  projectRowsOf,
  recordedNovaProjectId,
  resolveNovaProject,
} from '../../lib/nova-project.js';
import { NovaWork } from '../../lib/nova-work.js';

const LIST_PROJECTS = {
  projects: [
    {
      project_id: '5686b544-dd71-41fa-8d3f-632534473020',
      name: 'Personal',
      slug: 'personal-1QB8rl1GJoifZBHjgnBE',
      role: 'owner',
      personal: true,
    },
  ],
};
const PERSONAL = LIST_PROJECTS.projects[0];
const OPP_PROJECT = { project_id: 'p-opp-1', name: 'ACE dimagi-team/kaduna-graduation', role: 'owner', personal: false };

function mockNova(projects: unknown, createAnswer: unknown = { project_id: 'p-new' }) {
  const calls: Array<[string, Record<string, unknown>]> = [];
  const call = async (name: string, args: Record<string, unknown>) => {
    calls.push([name, args]);
    if (name === 'list_projects') return projects;
    if (name === 'create_project') return createAnswer;
    if (name === 'begin_work') return { work_id: 'w-1', app_id: null };
    throw new Error(`unexpected ${name}`);
  };
  return { call, calls };
}

describe('novaProjectName', () => {
  it('names the Project for the workspace and opp, never the run', () => {
    expect(novaProjectName('kaduna-graduation', 'dimagi-team')).toBe('ACE dimagi-team/kaduna-graduation');
    expect(novaProjectName('kaduna-graduation')).toBe('ACE kaduna-graduation');
  });
  it('fits Nova\'s 64-character cap', () => {
    const n = novaProjectName('x'.repeat(80), 'ws');
    expect(n.length).toBeLessThanOrEqual(NOVA_PROJECT_NAME_MAX);
  });
});

describe('recordedNovaProjectId', () => {
  it('reads opp.yaml nova.project_id', () => {
    expect(recordedNovaProjectId({ nova: { project_id: ' p-1 ' } })).toBe('p-1');
    expect(recordedNovaProjectId({ connect: { program: { id: 'x' } } })).toBeNull();
    expect(recordedNovaProjectId(null)).toBeNull();
  });
});

describe('planNovaProject', () => {
  const rows = projectRowsOf(LIST_PROJECTS);

  it('today (Personal only, nothing recorded) → create; the Personal Project is never adopted', () => {
    expect(planNovaProject({ opp: 'kaduna-graduation', workspace: 'dimagi-team', recordedProjectId: null, projects: rows }))
      .toEqual({ action: 'create', name: 'ACE dimagi-team/kaduna-graduation' });
  });

  it('a recorded Project the key can see → reuse', () => {
    expect(
      planNovaProject({ opp: 'kaduna-graduation', recordedProjectId: 'p-opp-1', projects: [...rows, OPP_PROJECT] }),
    ).toMatchObject({ action: 'reuse', projectId: 'p-opp-1' });
  });

  it('created but never recorded (crash before the opp.yaml write) → adopt by name, not a second create', () => {
    expect(
      planNovaProject({ opp: 'kaduna-graduation', workspace: 'dimagi-team', recordedProjectId: null, projects: [...rows, OPP_PROJECT] }),
    ).toEqual({ action: 'adopt', projectId: 'p-opp-1', name: OPP_PROJECT.name });
  });

  it('a recorded Project the key cannot see HALTS — it never re-creates a permanent Project', () => {
    expect(() => planNovaProject({ opp: 'o', recordedProjectId: 'p-gone', projects: rows })).toThrow(NovaProjectError);
    try {
      planNovaProject({ opp: 'o', recordedProjectId: 'p-gone', projects: rows });
    } catch (e) {
      expect((e as NovaProjectError).code).toBe('RECORDED_PROJECT_MISSING');
    }
  });

  it('a recorded Personal Project is refused (that is the shared catalog ace#3126 removes)', () => {
    expect(() => planNovaProject({ opp: 'o', recordedProjectId: PERSONAL.project_id, projects: rows })).toThrow(
      /Personal/,
    );
  });

  it('a viewer role cannot build there', () => {
    expect(() =>
      planNovaProject({ opp: 'o', recordedProjectId: 'p-v', projects: [{ project_id: 'p-v', name: 'x', role: 'viewer' }] }),
    ).toThrow(/viewer/);
  });

  it('two Projects with the opp name → refuse to guess', () => {
    const dup = { ...OPP_PROJECT, project_id: 'p-opp-2' };
    expect(() =>
      planNovaProject({ opp: 'kaduna-graduation', workspace: 'dimagi-team', recordedProjectId: null, projects: [OPP_PROJECT, dup] }),
    ).toThrow(/2 Nova Projects/);
  });
});

describe('resolveNovaProject', () => {
  it('creates once, at build time, and says it must be recorded', async () => {
    const { call, calls } = mockNova(LIST_PROJECTS);
    const r = await resolveNovaProject(
      { opp: 'kaduna-graduation', workspace: 'dimagi-team', recordedProjectId: null, allowCreate: true },
      { call },
    );
    expect(r).toEqual({ projectId: 'p-new', name: 'ACE dimagi-team/kaduna-graduation', action: 'create', needsRecord: true });
    expect(calls).toEqual([
      ['list_projects', {}],
      ['create_project', { name: 'ACE dimagi-team/kaduna-graduation' }],
    ]);
  });

  it('without allowCreate it never calls create_project', async () => {
    const { call, calls } = mockNova(LIST_PROJECTS);
    await expect(
      resolveNovaProject({ opp: 'o', recordedProjectId: null, allowCreate: false }, { call }),
    ).rejects.toThrow(/Phase 3 creates it/);
    expect(calls.map((c) => c[0])).toEqual(['list_projects']);
  });

  it('reuse makes no write and needs no record', async () => {
    const { call, calls } = mockNova({ projects: [PERSONAL, OPP_PROJECT] });
    const r = await resolveNovaProject({ opp: 'x', recordedProjectId: 'p-opp-1', allowCreate: true }, { call });
    expect(r).toMatchObject({ action: 'reuse', projectId: 'p-opp-1', needsRecord: false });
    expect(calls.map((c) => c[0])).toEqual(['list_projects']);
  });

  it('a create_project answer with no project_id is an error, not an undefined id', async () => {
    const { call } = mockNova(LIST_PROJECTS, { ok: true });
    await expect(
      resolveNovaProject({ opp: 'o', recordedProjectId: null, allowCreate: true }, { call }),
    ).rejects.toThrow(/no project_id/);
  });

  it('the resolved id is what NovaWork gives the new app at birth', async () => {
    const { call, calls } = mockNova({ projects: [PERSONAL, OPP_PROJECT] });
    const { projectId } = await resolveNovaProject({ opp: 'x', recordedProjectId: 'p-opp-1', allowCreate: false }, { call });
    await NovaWork.begin({ newApp: { name: 'Learn', projectId } }, { call });
    const begin = calls.find((c) => c[0] === 'begin_work')!;
    expect(begin[1].new_app).toEqual({ name: 'Learn', project_id: 'p-opp-1' });
  });
});
