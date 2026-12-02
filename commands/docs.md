---
description: Generate a human-readable playbook from agent and skill definitions
allowed-tools: [Read, Write, Glob, Grep, Bash]
---

# /ace:docs

Generate the ACE playbook — a human-readable document that explains the full
ACE process, derived from the current agent and skill definitions.

**The output is generated on demand and is not checked in.**
`docs/generated/playbook.md` does not exist in the repo until you run this
command, and it is never a source of truth — the agent and skill files are.
Leave it uncommitted; regenerate it whenever you need a fresh read.

## Process

1. **Read all agent definitions** from `agents/`:
   - Extract: name, description, workflow steps, gate points

2. **Read all skill definitions** from `skills/*/SKILL.md`:
   - Extract: name, description, process steps, MCP tools used, mode behavior,
     current workarounds (if any)

3. **Read integration specs** from `playbook/integrations/`:
   - Extract: what's available, what's needed, manual workarounds

4. **Write the playbook** to `docs/generated/playbook.md` (create the
   directory if needed) with sections:

   ```markdown
   # ACE Playbook — ACE Process

   Generated: [date] from ACE [VERSION]

   ## Overview
   [From the ace-orchestrator agent description]

   ## Process Flow
   [The 10 phases in order — idea-to-design → scenarios-and-acceptance →
   commcare-setup → connect-setup → ocs-setup → qa-and-training →
   synthetic-data-and-workflows → solicitation-management →
   execution-manager → closeout — with dependencies and pause points]

   ## Phase N: <phase agent name>
   ### Agent
   [From the agent definition]
   ### Skills
   #### <skill>
   [Summary from SKILL.md]
   ...

   ## External Integrations
   [One subsection per file in playbook/integrations/: what's available,
   what's needed]

   ## Current Limitations
   [Every "Current Workaround" section found in skills]

   ## Skill Reference
   [Quick reference table: skill name, description, MCP tools, LLM-as-Judge]
   ```

5. **Report** the path and a one-line summary. Do not commit the file.
