# The self-check, when `TodoWrite` resolves

Part of [`SKILL.md`](SKILL.md). The check and its REQUIRED close-out line are there, and apply to every
turn. This is for a session that has the tool, read at turn START.

**If `TodoWrite` DOES resolve** (an older model, an opted-in operator, or a background /
web session, which serve the same tools on every model), you may add an item literally
named **`skill-self-check`** at turn START, before the inbox pull, and keep it `pending`
for the whole turn. Then the ordering constraint applies as written:
the close-out may not be written while it is still `pending` —
mark it `completed` only after you have actually asked both questions in `SKILL.md`.
Read that constraint precisely; it bars a close-out written while a check is still
pending, not one written without a todo.

## Why it is usually absent

Claude Code **2.1.233** withheld `TodoWrite`, `TaskCreate`, `TaskGet`, `TaskUpdate` and
`TaskList` from Opus 4.8, Sonnet 5, Fable 5, Mythos 5 and newer unless the operator sets
`CLAUDE_CODE_ENABLE_TODO_TOOLS=1` — Anthropic's reason being that those models track
multi-step work without a written checklist and the tool definitions cost context
([tools-reference § Task tool availability](https://code.claude.com/docs/en/tools-reference#task-tool-availability)).
ACE deliberately does not opt in. So absent is the normal case, not an anomaly:
**do the check, write the close-out, and do NOT announce that a todo was skipped**
(ace#2210 — that per-turn disclosure was the noise this framing removes).
**The todo is optional; the check never is** — the distinction ace#2173 drew as
"SKIP THE TODO, never the check", which inverting the default does not soften.

## Which half matters

This is deliberately the cheap half to lose. The two halves of the checkpoint are not
equally load-bearing: the **todo** is a reminder, while the **REQUIRED close-out line** —
and its `none`-vs-ABSENT distinction — is what actually makes a skipped check visible, and
it needs no tool at all. A turn missing the line is still detectably broken; a turn missing
only the todo is not. What is NOT available is dropping the check itself and reporting
`skill-self-check: none`: that line asserts the two questions were asked and answered
negatively, so emitting it without having asked them is a false claim, not a graceful
degradation. (Same class as ace#2127, which fixed the orchestrator's copy of this trap and
left this one — the file a non-orchestrator session actually loads — with no fallback at
all. There it dropped a progress view; here it gated the close-out, so the turn could not
legally finish.)
