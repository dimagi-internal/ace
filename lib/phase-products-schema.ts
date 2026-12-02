import { z } from 'zod';
import { isPhaseMode, type PhaseMode } from './artifact-manifest.js';
import { ROLE_KEY_RE, extraRoleKeys } from './worker-roles.js';
import { isChatbotIncluded } from './chatbot-scope.js';

/**
 * Single source of truth for the `phases.<phase>.products.*` typed handoff
 * blocks in `run_state.yaml` — the blocks ace-web's public summary page
 * (`apps/opps/summary.py`) and every downstream skill consume.
 *
 * ## Why this exists
 *
 * `run_state.yaml` is a typed document hand-merged by ~10 phase agents through
 * the generic `update_yaml_file` atom and read by four+ consumers (ace-web
 * summary, opp-eval, /ace:status, mobile recipes). The contract used to live
 * only in prose (skill docs + summary.py docstring) with nothing enforcing
 * producer/consumer agreement — so a producer that wrote
 * `products.opportunity` instead of `products.connect.opportunity`, or a deck
 * under `products.training_materials.deck` instead of `products.training.deck`,
 * shipped a blank summary section that nobody noticed for weeks
 * (malaria-rdt/20260604-1604; jjackson/ace#705).
 *
 * This module encodes the contract once. The `update_yaml_file` atom validates
 * a products write against it BEFORE the Drive merge (`validateAs:
 * {kind:'phase-products', phase}`), so drift fails loud at the write with the
 * offending field named — the way labs `create_solicitation` rejects a bad
 * payload. `scripts/dump-phase-products-schema.ts` emits a JSON Schema that
 * ace-web reads, so the two repos can't silently diverge (mirrors the
 * `docs/atom-schemas.md` generated-catalog + staleness-gate pattern).
 *
 * ## Shape strategy
 *
 * - **Products-root is `.strict()`** — only the documented top-level product
 *   block names for that phase are allowed. Writing `products.opportunity`
 *   (instead of `products.connect`) or `products.training_materials` is
 *   rejected. This is the workhorse that catches nesting drift.
 * - **Inner blocks are `.passthrough()`** — phases legitimately carry internal
 *   detail ace-web doesn't read (deliver_units, payment_units, markers, …);
 *   we don't enumerate every internal key, only type the ones a consumer reads.
 * - **Every field is `.optional()`** — writes are incremental (one doc, one
 *   block at a time), so a fragment write must pass. Completeness (all critical
 *   handoff keys present once the phase is `done`) is asserted separately at the
 *   phase boundary via {@link REQUIRED_PRODUCT_KEYS}.
 *
 * Keep this in lock-step with ace-web `apps/opps/summary.py` `_read_*`. The
 * staleness test (`test/scripts/dump-phase-products-schema.test.ts`) gates the
 * generated JSON Schema; a contract test on the ace-web side reads it.
 */

// ─── Reusable leaf shapes ──────────────────────────────────────────

/** A Drive-doc pointer the summary renders as a link. */
const DocPointer = z
  .object({
    file_id: z.string().min(1).optional(),
    title: z.string().optional(),
    web_view_link: z.string().url().optional(),
  })
  .passthrough();

// ─── Per-phase product block schemas ───────────────────────────────

const DesignProducts = z
  .object({
    pdd: z
      .object({
        title: z.string().optional(),
        description: z.string().optional(),
        file_id: z.string().min(1).optional(),
      })
      .passthrough()
      .optional(),
    work_order: DocPointer.optional(),
    // Optional pointer to the run's decisions log (decisions.yaml + its rendered
    // decisions.gdoc). The gdoc is also discovered by name at the run-folder root,
    // so this block is supplementary telemetry — recognized here so a producer that
    // records it does not trip the strict() products contract (jjackson/ace#766).
    decisions_log: z
      .object({
        yaml_file_id: z.string().min(1).optional(),
        gdoc_file_id: z.string().min(1).optional(),
      })
      .passthrough()
      .optional(),
    // Componentized programmes (Stage 1, ace#1996). A run whose `inputs/` hold
    // an authored component set writes these ALONGSIDE `pdd` — which stays
    // populated and points at the programme OVERVIEW, per
    // `docs/superpowers/specs/2026-09-05-multi-component-programmes.md`.
    //
    // All five are optional, so the synthesized path — every opp before
    // `poverty-graduation` — is untouched. They are declared here because
    // `.strict()` REJECTS keys it does not name: without them the contract
    // that `skills/idea-to-pdd` and `lib/component-products.ts` both mandate
    // could not be written at all, and the first live componentized run had to
    // smuggle the component handoff through `pdd` (which is `.passthrough()`)
    // and a side file. `componentDesignProductsMatchSchema` in
    // `test/lib/phase-products-schema.test.ts` pins these against
    // `buildComponentProducts`'s real output so the two cannot drift again.
    mode: z.enum(['synthesized', 'componentized']).optional(),
    components: z
      .array(
        z
          .object({
            component_id: z.string().min(1),
            title: z.string(),
            pdd_file_id: z.string().min(1),
          })
          .passthrough(),
      )
      .optional(),
    program_level: z
      .array(
        z
          .object({
            title: z.string(),
            file_id: z.string().min(1),
          })
          .passthrough(),
      )
      .optional(),
    overview_obligations: z
      .array(
        z
          .object({
            code: z.enum([
              'declare-selection',
              'declare-case-model',
              'declare-composition',
              'resolve-absent-reference',
              'declare-downstream-use',
            ]),
            components: z.array(z.string()),
            question: z.string(),
          })
          .passthrough(),
      )
      .optional(),
    unresolved_references: z
      .array(
        z
          .object({
            from: z.string().min(1),
            to: z.string().min(1),
          })
          .passthrough(),
      )
      .optional(),
    // The framework's full component inventory, when a document in the set
    // declares one (`Components: 1, 2, 5b, …`). The single canonical name for
    // the concept — `pdd-to-learn-app` reads THIS into
    // `planLearnModules({ frameworkComponentIds })` and derives it from nothing
    // else (ace#2056). Optional: undeclared is a legitimate state that the
    // Learn decision rows reports loudly rather than guessing around.
    framework_component_ids: z.array(z.string().min(1)).optional(),
  })
  .strict();

const AppEntry = z
  .object({
    name: z.string().optional(),
    nova_app_id: z.string().min(1).optional(),
    nova_url: z.string().url().optional(),
    hq_app_id: z.string().min(1).optional(),
    hq_url: z.string().url().optional(),
    domain: z.string().optional(),
    // `released` is ADDITIVE (ace#3330): it is the value a Phase 3 agent
    // naturally writes once app-release has run, and rejecting it sent
    // smallholder-seasonal/20261028-1636 down a fence repair branch. It means
    // what `success` means plus "released"; ace-web reads this enum from the
    // generated JSON Schema, so only ever ADD values here, never rename.
    build_status: z.enum(['success', 'released', 'errored', 'pending']).optional(),
    // Componentized Phase 3 (ace#2157; operator decision 2026-10-16): the
    // Phase-1 component ids THIS app built content for, recorded per app
    // because Learn and Deliver build different sets. The one name for the
    // concept — `components_covered` (poverty-graduation/20260905-1345's
    // in-flight Learn spelling) is retired. Produced only by
    // `buildCommcareProducts` (lib/commcare-products.ts), whose real output
    // `test/lib/commcare-products.test.ts` validates against this schema.
    components_built: z.array(z.string().min(1)).min(1).optional(),
    // The Nova architect's usage for THIS app's build (ace#3078): produced by
    // `buildArchitectUsage` (lib/architect-usage.ts) via
    // `scripts/architect-usage.ts`. A field it could not derive is null and
    // `null_reasons` says why — never a guess.
    architect_usage: z
      .object({
        agent_id: z.string().nullable(),
        legs: z.number().int().nonnegative(),
        turns: z.number().int().nonnegative().nullable(),
        tool_uses: z.number().int().nonnegative().nullable(),
        total_tokens: z.number().int().nonnegative().nullable(),
        peak_context_tokens: z.number().int().nonnegative().nullable(),
        compactions: z.number().int().nonnegative().nullable(),
        wall_clock_s: z.number().nonnegative().nullable(),
        transcript_path: z.string().nullable(),
        sources: z.record(z.string(), z.string()),
        null_reasons: z.record(z.string(), z.string()),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();

// ─── Multi-role runs (one Learn + Deliver pair and one opportunity per role) ─
//
// ADDITIVE by design: `apps.{learn,deliver}` and `connect.opportunity` keep
// holding the PRIMARY role (the PDD's first `worker_roles` entry) so the ~37
// readers of those single objects — ace-web's summary included — are unchanged.
// The other roles sit beside them under a role key. A single-role run writes
// none of these keys. Rationale + helpers: `lib/worker-roles.ts`; the skills'
// contract: `skills/_worker-roles.md`.

/** A role key (`coach`, `independent_enumerator`) — `lib/worker-roles.ts` `roleKey`. */
const RoleKey = z.string().regex(ROLE_KEY_RE, 'role key must be lowercase snake_case (lib/worker-roles.ts roleKey)');

/** One extra role's Learn + Deliver pair: `apps.roles.<key>`. Same `AppEntry` shape as the primary pair. */
const RoleApps = z
  .object({
    /** The role as the PDD names it (`Enumerator`). */
    label: z.string().optional(),
    learn: AppEntry.optional(),
    deliver: AppEntry.optional(),
  })
  .passthrough();

const CommcareProducts = z
  .object({
    apps: z
      .object({
        learn: AppEntry.optional(),
        deliver: AppEntry.optional(),
        domain: z.string().optional(),
        /**
         * Multi-role runs only: every declared role's key, PDD order. The
         * FIRST is the primary role — the one `learn` / `deliver` above hold.
         * Its presence is what makes the boundary fence require a released
         * pair under `roles.<key>` for every other entry.
         */
        worker_roles: z.array(RoleKey).min(2).optional(),
        /** Multi-role runs only: each NON-primary role's pair, keyed by role. */
        roles: z.record(RoleKey, RoleApps).optional(),
      })
      .passthrough()
      .superRefine((apps, ctx) => {
        const wr = apps.worker_roles;
        if (!wr || !apps.roles) return;
        for (const key of Object.keys(apps.roles)) {
          if (key === wr[0]) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: ['roles', key],
              message: `'${key}' is the primary role (worker_roles[0]) — its apps live at apps.learn / apps.deliver, not under roles`,
            });
          } else if (!wr.includes(key)) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: ['roles', key],
              message: `'${key}' is not in apps.worker_roles (${wr.join(', ')})`,
            });
          }
        }
      })
      .optional(),
  })
  .strict();

const ConnectOpportunity = z
  .object({
    id: z.string().optional(),
    name: z.string().optional(),
    url: z.string().url().optional(),
    start_date: z.string().optional(),
    end_date: z.string().optional(),
    /**
     * Multi-role runs only: the Phase 6 tile matcher for THIS opportunity
     * (`"<run_id> · <Role>"`, `lib/worker-roles.ts` `roleTileToken`). The test
     * user is invited to every role's opportunity, so the plain run-id matcher
     * would match them all. Phase 6 passes this as `OPP_RUN_ID` when present.
     */
    tile_token: z.string().min(1).optional(),
    /**
     * Per-opportunity verification config as ACTUALLY PERSISTED by
     * `connect_set_verification_flags` (ace#2296).
     *
     * This block had no shape here at all, so `validateAs` was
     * structurally blind to it — `opportunity` is `.passthrough()`, and
     * the whole `verification` sub-tree rode through unvalidated. That
     * matters because `form_field_rules[].question_value` is the Phase 4
     * PAYABILITY PREDICATE: it is what Connect compares a submitted
     * form value against to decide whether a follow-up visit is paid.
     *
     * `question_value` is typed as a STRING because Connect's own
     * contract types it that way (`mcp/connect-server.ts`:
     * `question_value: z.string()`), so a boolean or a number reaching
     * this key means an upstream reader coerced it — the shape a YAML
     * 1.1 read-modify-write of an unquoted `yes` produces. The
     * raw-text quoting detector
     * (`lib/yaml-ambiguous-scalars.ts`) cannot catch that case: a
     * boolean `true` is unambiguous to both dialects, it is just the
     * wrong type. The two checks are complementary.
     *
     * Kept `.passthrough()` at both levels: this schema gates a Drive
     * WRITE, so newly rejecting a rule that records one extra key would
     * stall Phase 4. Only the payment-critical field is pinned.
     */
    verification: z
      .object({
        form_field_rules: z
          .array(
            z
              .object({
                name: z.string().optional(),
                question_path: z.string().optional(),
                question_value: z.string().optional(),
                deliver_unit_id: z.union([z.string(), z.number()]).optional(),
              })
              .passthrough(),
          )
          .optional(),
        form_field_rules_saved: z.number().optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();

/**
 * Result of READING BACK the ACE test-user invite via
 * `connect_list_flw_invites` — NOT the `connect_send_flw_invite`
 * response (dimagi-internal/ace#1184).
 *
 * `invite_users/` returns HTTP 202 with `invited_count` echoing the
 * submitted phone list, and writes the `UserInvite` row asynchronously
 * via `add_connect_users.delay(...)`. The send response therefore
 * cannot witness the write, so `{status: 'queued'}` is not evidence.
 * `invite_row_present` is the boolean the read-back actually produced
 * (`match !== null`), and it is a REQUIRED handoff key — see
 * REQUIRED_PRODUCT_KEYS below — so a phase that skipped the read-back
 * cannot reach a terminal status.
 *
 * `false` is a legal, contract-satisfying value: it records a verified
 * absent row. Acting on it is `connect-opp-setup` Step 7's job (that is
 * a `[BLOCKER]`; the phase must land `error`/`partial`, never `done`).
 */
const AceTestUser = z
  .object({
    phone: z.string().optional(),
    /** `match !== null` from connect_list_flw_invites. */
    invite_row_present: z.boolean().optional(),
    /**
     * ConnectID user id, which populates **on CLAIM** — not on invite.
     *
     * Null on a pending row is the NORMAL pre-claim state, NOT the
     * ace#824 signature (dimagi-internal/ace#1663). On this read path
     * the id is not a view of the `OpportunityAccess.user` FK:
     * `parseWorkersTable` (`lib/connect-flw-invites.ts`) splits it out
     * of the **Name cell**, which Connect renders as a bare `-` until
     * the worker claims the opportunity — so it is null on every
     * pending row regardless of the underlying link. Phase 4 invites
     * and Phase 6 claims, so treating null as a fault would fire on
     * every healthy run.
     *
     * The #824 discriminator at Phase 4 is `invite_row_present`
     * (a MISSING row), not this field.
     */
    connect_user_id: z.string().nullable().optional(),
    /** `accepted` | `pending` | `unknown`. `pending` is healthy pre-claim. */
    status: z.string().optional(),
    checked_at: z.string().optional(),
    /**
     * TRUE when this run minted a RUN-SCOPED demo phone rather than
     * using the fixed `ACE_E2E_PHONE` (dimagi-internal/ace#1289, gated
     * on `ACE_PER_RUN_TEST_USER`).
     *
     * This field is the CONTRACT DISCRIMINATOR: it is what flips the
     * required-key set below, so the inversion is run-scoped and
     * declared by the run itself rather than read from ambient env
     * inside a pure module. While the switch is off nothing ever
     * writes it, so the required set is byte-identical to pre-#1289.
     *
     * Why the inversion is needed at all: with a per-run phone the
     * ConnectID user does not exist at Phase 4, and connect-id creates
     * the invite -> OpportunityAccess link only at invite time and only
     * for an existing user (`opportunity/tasks.py`). So an absent or
     * unlinked row at Phase 4 is EXPECTED, not the ace#824 silent
     * failure — the real gate moves to post-registration (Phase 6,
     * after the re-invite), where `connect_user_id !== null` must hold.
     */
    per_run: z.boolean().optional(),
    /** ISO timestamp of the on-device registration walk (per-run path only). */
    registered_at: z.string().optional(),
  })
  .passthrough();

const ConnectProducts = z
  .object({
    connect: z
      .object({
        domain: z.string().optional(),
        /**
         * LEGACY single-org key. Pre-2026-09-26 runs were self-managed, so this
         * one slug was both the program's org and the opportunity's. New runs
         * still write it (= `pm_org_slug`) so older readers keep resolving; read
         * through `runConnectOrgs` (`lib/connect-orgs.ts`), which prefers the
         * two keys below and backfills from this one.
         */
        organization_slug: z.string().optional(),
        /**
         * The PROGRAM's org (program manager). PM-only pages — verification
         * rules, the program-scoped Learn passing-score form — are served only
         * at this org's URL, and only for an opportunity held by a DIFFERENT
         * org (ace#2419).
         */
        pm_org_slug: z.string().optional(),
        /**
         * The org that HOLDS the opportunity (`target_organization_slug` at
         * create). The configured NM org when `connect_orgs.nm_org` is set,
         * else the PM org (self-managed). Reviewer access, the opportunity URL
         * and worker-facing reads resolve here. Unrepairable if wrong —
         * `connect_update_opportunity` has no org field.
         */
        holding_org_slug: z.string().optional(),
        /** `pm-nm` | `self-managed` — `phase4Orgs().mode` at create time. */
        org_mode: z.enum(['pm-nm', 'self-managed']).optional(),
        /**
         * The accepted ProgramApplication (pm-nm only), captured from the invite POST.
         * `null` on the already-applied skip, which names no id (connect-opp-setup
         * Step 3a.3, ace#1800) — the skill prescribes recording null there (ace#2579).
         */
        program_application_id: z.string().nullable().optional(),
        program: z
          .object({
            id: z.string().optional(),
            name: z.string().optional(),
            url: z.string().url().optional(),
          })
          .passthrough()
          .optional(),
        opportunity: ConnectOpportunity.optional(),
        ace_test_user: AceTestUser.optional(),
        /**
         * Multi-role runs only: the role the top-level `opportunity` /
         * `ace_test_user` belong to (= Phase 3's `apps.worker_roles[0]`).
         */
        primary_role: RoleKey.optional(),
        /**
         * Multi-role runs only: each NON-primary role's opportunity, on the
         * SAME program and orgs as the primary, wired to that role's own
         * released Learn + Deliver apps (`commcare-setup` `apps.roles.<key>`).
         * Inner shape = the primary block's: `opportunity`, `ace_test_user`,
         * plus `verification` / `payment_units` / `postcondition` (passthrough).
         */
        role_opportunities: z
          .record(
            RoleKey,
            z
              .object({
                label: z.string().optional(),
                opportunity: ConnectOpportunity.optional(),
                ace_test_user: AceTestUser.optional(),
              })
              .passthrough(),
          )
          .optional(),
        /**
         * LEGACY — the per-run build memo pointer, written by runs between
         * 2026-09-11 and 2026-10-02 (ace#2371). The build memo is retired;
         * the decisions log is the review artifact (docs/decisions-contract.md).
         * Nothing writes this key any more; it stays declared so those runs'
         * run_state still validates.
         */
        build_memo: DocPointer.extend({
          complete: z.boolean().optional(),
          gaps: z.array(z.string()).optional(),
        }).optional(),
      })
      .passthrough()
      .optional(),
  })
  .strict();

const OcsProducts = z
  .object({
    ocs_chatbot: z
      .object({
        public_id: z.string().optional(),
        embed_key: z.string().optional(),
        admin_url: z.string().url().optional(),
        /**
         * The ANONYMOUS chat URL — the one surface of this run an outside
         * reviewer can use without being granted anything (ace#1839).
         *
         * `admin_url` was the only URL in this block, so every reader that
         * wanted "the chatbot link" got the OCS console, which redirects an
         * outsider to `/accounts/login/`. The public route existed and worked
         * the whole time; `lib/ocs-public-chat-url.ts` has built it since
         * ace#1021 and `ocs-widget-handoff-eval` already gates on it. It was
         * simply never written into typed state, so the readers downstream —
         * ace-web's summary serializer among them — had nothing to render.
         *
         * Since 2026-10-16 this is the chatbot's PUBLIC LINK,
         * `https://<ocs>/c/<token>/`, exactly as `ocs_ensure_public_link`
         * returns it — OCS mints the token, so it is never assembled. Runs
         * recorded before then carry the legacy team-scoped
         * `/a/<team>/chatbots/<public_id>/start/` page, which OCS is removing
         * (dimagi/open-chat-studio#4209, #4792).
         */
        public_url: z.string().url().optional(),
        /**
         * The run withholds a public chat link, and why (ace#3222). Set by
         * `ocs-agent-setup` Step 10 when `run_constraints.no_public_chat_link`
         * declares it; the reason is copied verbatim. Exclusive with
         * `public_url`: a run either has a public link or says why it has none.
         */
        public_link_withheld: z.string().min(1).optional(),
        experiment_id: z.union([z.string(), z.number()]).optional(),
        team_slug: z.string().optional(),
        collection_id: z.union([z.string(), z.number()]).optional(),
        version_number: z.union([z.string(), z.number()]).optional(),
      })
      .passthrough()
      .refine((b) => !(b.public_url && b.public_link_withheld), {
        message: 'ocs_chatbot carries both public_url and public_link_withheld; a run withholding its public chat link records no public_url (ace#3222)',
        path: ['public_link_withheld'],
      })
      .optional(),
  })
  .strict();

const TrainingProducts = z
  .object({
    training: z
      .object({
        deck: DocPointer.optional(),
        // `docs` is .strict(), deviating from the inner-blocks-passthrough
        // strategy: this map IS the consumer-read enumeration (summary.py
        // renders exactly these five slots), so an unknown key here is the
        // #705 blank-section drift class, not internal detail. Canonical
        // instance: training-deck-generate writing `docs.deck_spec`, which
        // nothing reads (jjackson/ace#748).
        docs: z
          .object({
            llo_guide: DocPointer.optional(),
            flw_guide: DocPointer.optional(),
            quick_reference: DocPointer.optional(),
            faq: DocPointer.optional(),
            onboarding_email: DocPointer.optional(),
          })
          .strict()
          .optional(),
      })
      .passthrough()
      .optional(),
  })
  .strict();

const Walkthrough = z
  .object({
    persona: z.string().optional(),
    slideshow_url: z.string().url().optional(),
    web_view_link: z.string().url().optional(),
    eval_score: z.number().optional(),
  })
  .passthrough();

/**
 * The semantic-layer cascade Phase 7 builds (ace#2510): a registry authored
 * from the PDD, a multi-partner synthetic programme, and the labs indicator
 * trio over it. Every id is a labs object a re-run would duplicate, so each is
 * written the moment its create call returns (ace#2412) — the typed keys are
 * exactly the ones `/ace:sweep` and the narrative need to find them again.
 */
const LabsRunLink = z
  .object({
    workflow_id: z.number(),
    run_id: z.number().optional(),
    url: z.string().url().optional(),
  })
  .passthrough();

const CascadeProducts = z
  .object({
    registry: z
      .object({
        registry_id: z.number(),
        program_id: z.number().optional(),
        version: z.number().optional(),
        indicators: z.array(z.string()).optional(),
      })
      .passthrough()
      .optional(),
    program_id: z.number().optional(),
    partners: z
      .array(z.object({ label: z.string(), opportunity_id: z.number() }).passthrough())
      .optional(),
    programme_report: LabsRunLink.optional(),
    worker_review: LabsRunLink.optional(),
    opp_reports: z.array(LabsRunLink.extend({ opportunity_id: z.number(), partner: z.string().optional() })).optional(),
    cohort_id: z.number().optional(),
    history: z
      .object({ first_period_end: z.string(), last_period_end: z.string(), run_ids: z.array(z.number()) })
      .passthrough()
      .optional(),
    story_verified: z.boolean().optional(),
    /**
     * The reports' relation to ACE's Labs template workflows
     * (lib/labs-report-templates.ts): `following` from demo-data-setup § C7,
     * `frozen` after Phase 7 Step 3.92 forks them at run end. Typed because a
     * clone (lib/clone-run.ts) and a re-follow read it back.
     */
    report_templates: z
      .object({
        home: z.object({ program_id: z.number() }).passthrough(),
        state: z.enum(['following', 'frozen', 'partial']),
        reports: z.array(
          z
            .object({
              role: z.enum(['programme_report', 'worker_review', 'opp_report']),
              workflow_id: z.number(),
              program_id: z.number().optional(),
              opportunity_id: z.number().optional(),
              template_workflow_id: z.number().nullable(),
              state: z.enum(['following', 'frozen', 'skipped']),
              followed_version: z.number().optional(),
              frozen_version: z.number().optional(),
              frozen_version_uncertain: z.boolean().optional(),
              frozen_at: z.string().optional(),
              reason: z.string().optional(),
            })
            .passthrough(),
        ),
        updated_at: z.string().optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();

/**
 * `products.synthetic.source` — `demo-data-setup`'s seam contract
 * (`skills/demo-data-setup/SKILL.md § Products`), read by `demo-narrative`
 * step 2b (cardinality), `demo-data-setup-qa` check 18 (render reset) and any
 * fork of the run (ace#2318).
 *
 * Typed because a degraded write shipped silently: `spark-facilitator/
 * 20260908-2215` wrote `dashboards` as BARE STRINGS and dropped `data_shape`,
 * `render_reset` and `detectable_signal`, while the producer's own QA quoted
 * them — so every consumer of the durable copy lost its input with no error.
 * Now a bare-string dashboard (or a `data_shape` missing an axis) is rejected
 * at the `update_yaml_file` write. Keys stay optional — writes are
 * incremental — and the block stays `.passthrough()` for the many internal
 * keys (`generation`, `measured_totals`, `dataset_constraints`, …) no
 * consumer reads by schema.
 */
const SyntheticDashboard = z
  .object({
    key: z.string().min(1),
    template: z.string().min(1),
    role: z.string().min(1),
    shape: z.string().optional(),
    /** Set iff the role is review-action / review / decision — gates render_reset. */
    interactive: z.boolean().optional(),
    par_url: z.string().optional(),
  })
  .passthrough();

const SyntheticSource = z
  .object({
    provider: z.string().optional(),
    /**
     * VERBATIM from `synthetic_generate_from_manifest`: flat
     * `{opportunity, user_visits, …}` on the single-opp path, keyed per
     * partner on the cascade path — so not typed deeper.
     */
    record_counts: z.record(z.string(), z.unknown()).optional(),
    /** The three axes demo-narrative's cardinality check reads (ace#1670). */
    data_shape: z
      .object({
        rows: z.number().int().nonnegative(),
        periods: z.number().int().nonnegative(),
        groups: z.number().int().nonnegative(),
      })
      .passthrough()
      .optional(),
    dashboards: z.array(SyntheticDashboard).optional(),
    primary_dashboard: z.string().optional(),
    /** Step 4b's per-render reset contract (ace#2297). `required: false` is a recorded result. */
    render_reset: z
      .object({
        required: z.boolean(),
        run_id: z.union([z.number(), z.string()]).nullable().optional(),
        state_keys: z.array(z.string()).optional(),
        command: z.string().optional(),
        verified_at: z.string().nullable().optional(),
      })
      .passthrough()
      .optional(),
    /** The PDD control the demo instantiates — a structured block, or the documented `none (…)` string. */
    detectable_signal: z.union([z.string().min(1), z.object({}).passthrough()]).optional(),
  })
  .passthrough();

const SyntheticProducts = z
  .object({
    synthetic: z
      .object({
        walkthroughs: z.array(Walkthrough).optional(),
        workflows: z.unknown().optional(),
        labs_opp_id: z.union([z.string(), z.number()]).optional(),
        cascade: CascadeProducts.optional(),
        source: SyntheticSource.optional(),
      })
      .passthrough()
      .optional(),
    /**
     * The per-run OCS Coach (`skills/ocs-coach-setup`, Phase 7 Step 1.9) and the
     * reports it was put on. REQUIRED for a `done` Phase 7 — see
     * REQUIRED_PRODUCT_KEYS. Runs before 2026-10-07 wrote it under
     * `phases.ocs-setup.products` instead.
     */
    ocs_coach: z
      .object({
        experiment_id: z.union([z.string(), z.number()]).optional(),
        public_id: z.string().optional(),
        team_slug: z.string().optional(),
        admin_url: z.string().url().optional(),
        registry_id: z.union([z.string(), z.number()]).optional(),
        coaching_on: z
          .array(
            z
              .object({
                workflow_id: z.union([z.string(), z.number()]).optional(),
                run_id: z.union([z.string(), z.number()]).optional(),
                url: z.string().url().optional(),
                // Who the Coach can start with on this report (`lib/coach-peer-watch.ts`,
                // ace#3053). `none` is deliberately not a value: a report with nobody to
                // coach has not had coaching put on it.
                selection: z.enum(['band', 'peer_watch', 'named']).optional(),
              })
              .passthrough(),
          )
          .min(1)
          .optional(),
      })
      .passthrough()
      .optional(),
  })
  .strict();

const SolicitationProducts = z
  .object({
    solicitation: z
      .object({
        url: z.string().url().optional(),
        public_url: z.string().url().optional(),
        deadline: z.string().optional(),
        status: z.string().optional(),
        /**
         * `private` when the run's `optional_steps.private_solicitation` is on
         * (`is_public: false`). Absent = public, the legacy and default shape
         * (spec 2026-10-18 § B).
         */
        visibility: z.enum(['public', 'private']).optional(),
        /**
         * One row per synthetic respondent, when the run's
         * `optional_steps.seed_responses` is on (spec 2026-10-18 § D, § H).
         * Written whole by `solicitation-seed-responses` (arrays are replaced
         * wholesale by every merge mode).
         */
        seeded_responses: z
          .array(
            z
              .object({
                response_id: z.number().int(),
                org_name: z.string(),
                synthetic: z.literal(true),
                intended_profile: z.string(),
              })
              .passthrough(),
          )
          .optional(),
        /**
         * The public Google Form mirroring this call, only when the run's
         * `optional_steps.google_form` is on (spec 2026-10-18 § E). Absent on
         * every other run.
         */
        google_form: z
          .object({
            form_id: z.string(),
            responder_url: z.string().url(),
            edit_url: z.string().url(),
          })
          .passthrough()
          .optional(),
      })
      .passthrough()
      .optional(),
    /**
     * The narrow LLO contract Phase 9 reads. Two things it is NOT:
     *
     * 1. NOT solicitation-only. `source` distinguishes how the LLO was chosen:
     *    `solicitation` (Phase 8 awarded a response — `solicitation-review` is
     *    the writer, and `response_id` is set) or `operator` (the LLO was named
     *    up front in the opp's inputs, Phase 8 is `skipped`, and there is no
     *    solicitation block to point at). The operator path exists because a
     *    solicitation is one way to pick an LLO, not the only one — operator
     *    decision 2026-09-16: *"LLO contact in phase 8 and 9 is not the only way
     *    an LLO can be selected... I will give LLO details every time."*
     *
     * 2. NOT identity-only. The handover fields below record what was actually
     *    DONE with the LLO, and they live here rather than in a separate block
     *    so there is one place to look. `program_application_id` is the one that
     *    must be captured at POST time or lost forever:
     *    `connect_list_invites` is a BLIND READ that returns `[]` even for an
     *    invite that exists AND has been accepted (verified with a control on
     *    turmeric-market-study/20260914-1742 — the subsequent
     *    `connect_create_opportunity` requires an accepted ProgramApplication
     *    and succeeded). So an empty read is not evidence of a missing invite,
     *    and nothing can re-derive the id later.
     */
    selected_llo: z
      .object({
        org_slug: z.string().optional(),
        org_display_name: z.string().optional(),
        contact_email: z.string().optional(),
        contact_name: z.string().optional(),
        /** How this LLO was chosen. Absent is read as `solicitation` (legacy). */
        source: z.enum(['solicitation', 'operator']).optional(),
        /**
         * The ACE-owned winner of the optional simulated track (spec 2026-10-18
         * § C), never a real LLO. Every later consumer (opp-closeout,
         * llo-feedback, timeline-monitor) skips external comms when this is true.
         */
        synthetic_winner: z.boolean().optional(),
        /** Set only when `source: 'solicitation'`. */
        response_id: z.union([z.string(), z.number()]).optional(),
        awarded_at: z.string().optional(),
        // ── Handover record (see note 2 above) ──
        /** UNRECOVERABLE if not captured from the invite POST. */
        program_application_id: z.string().optional(),
        /** The LLO's own delivery opportunity — distinct from ACE's build/QA opp. */
        opportunity_id: z.string().optional(),
        opportunity_url: z.string().optional(),
        /** Gmail thread + message ids for the accept/decline round-trip. */
        email_thread_id: z.string().optional(),
        email_message_ids: z.array(z.string()).optional(),
      })
      .passthrough()
      .optional(),
  })
  .strict();

const ExecutionProducts = z
  .object({
    /**
     * The program's labs Messaging playbooks, as `messaging-playbook-setup`
     * set them (its § Products). Labs Settings is the authority; this is the
     * record of what the run set and as whom.
     */
    messaging_playbooks: z
      .object({
        program_id: z.union([z.string(), z.number()]).optional(),
        written_as: z.string().optional(),
        playbooks: z
          .array(
            z
              .object({
                key: z.string(),
                version: z.number().optional(),
                direction: z.enum(['outbound', 'inbound']).optional(),
                enabled: z.boolean().optional(),
              })
              .passthrough(),
          )
          .optional(),
      })
      .passthrough()
      .optional(),
    /**
     * Optional simulated track (spec 2026-10-18 § F, § H), written only when
     * `phases.execution-management.mode: simulated`. The ids of labs
     * supply-chain records. None of them can be deleted (§ F6), so each is
     * written in the step that mints it.
     */
    supply_chain: z
      .object({
        program_id: z.union([z.string(), z.number()]).optional(),
        labs_org_ids: z
          .object({ pm: z.union([z.string(), z.number()]).optional(), llo: z.union([z.string(), z.number()]).optional() })
          .passthrough()
          .optional(),
        /** Who runs the programme's supply chain (skills/supply-chain-setup Step 1). */
        runner: z
          .object({
            org_id: z.union([z.string(), z.number()]).optional(),
            role: z.enum(['llo', 'pm', 'other']).optional(),
            buyer_of_record: z.enum(['programme_org', 'partner_org']).optional(),
            fallback_reason: z.string().optional(),
          })
          .passthrough()
          .optional(),
        commodities: z.array(z.string()).optional(),
        items: z.array(z.union([z.string(), z.number()])).optional(),
        supply_points: z
          .object({
            central: z.union([z.string(), z.number()]).optional(),
            regional: z.union([z.string(), z.number()]).optional(),
            flw: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
          })
          .passthrough()
          .optional(),
        suppliers: z.array(z.union([z.string(), z.number()])).optional(),
        /**
         * How stock enters the programme (`lib/supply-chain-sourcing.ts`, ace#3347):
         * `tender` (procure → contract → receipt) or `partner_supplied` (no tender,
         * award or contract; partner deliveries are receipts with no contract_id).
         * Absent reads as `tender`.
         */
        sourcing: z.enum(['tender', 'partner_supplied']).optional(),
        tender_id: z.union([z.string(), z.number()]).optional(),
        /** skills/supply-chain-procure Step 10. */
        quote_ids: z.array(z.union([z.string(), z.number()])).optional(),
        award_ids: z.array(z.union([z.string(), z.number()])).optional(),
        contract_ids: z.array(z.union([z.string(), z.number()])).optional(),
        /** skills/supply-chain-fulfil Step 9. */
        shipment_ids: z.array(z.union([z.string(), z.number()])).optional(),
        receipt_ids: z.array(z.union([z.string(), z.number()])).optional(),
        invoice_ids: z.array(z.union([z.string(), z.number()])).optional(),
        payment_ids: z.array(z.union([z.string(), z.number()])).optional(),
      })
      .passthrough()
      .optional(),
    /** The backdated calendar and outputs of `simulated-execution` (spec § G). */
    simulation: z
      .object({
        calendar: z.object({ sim_start: z.string().optional() }).passthrough().optional(),
        synthetic_opportunity_id: z.union([z.string(), z.number()]).optional(),
        /** The labs-only programme the visits AND the supply chain are on (= the opportunity id; ace#3265). */
        program_id: z.union([z.string(), z.number()]).optional(),
        workflow_id: z.union([z.string(), z.number()]).optional(),
        /** The views a viewer opens: programme, partner and worker reports on the synthetic opportunity. */
        reports: z
          .record(z.string(), z.object({ workflow_id: z.union([z.string(), z.number()]).optional(), url: z.string().optional() }).passthrough())
          .optional(),
        weekly_reviews: z.array(z.string()).optional(),
      })
      .passthrough()
      .optional(),
    launch: z
      .object({
        went_live_at: z.string().optional(),
        llo_org_display_name: z.string().optional(),
        llo_org_slug: z.string().optional(),
      })
      .passthrough()
      .optional(),
  })
  .strict();

const CloseoutProducts = z
  .object({
    cycle_grade: z
      .object({
        letter: z.string().optional(),
        headline: z.string().optional(),
        overall_score: z.number().optional(),
      })
      .passthrough()
      .optional(),
    opp_eval: z
      .object({
        overall_score: z.number().optional(),
        verdict: z.string().optional(),
        mode: z.string().optional(),
      })
      .passthrough()
      .optional(),
    learnings: z
      .object({
        summary_file_id: z.string().optional(),
        summary_web_view_link: z.string().url().optional(),
        new_pdd_file_id: z.string().optional(),
        new_pdd_web_view_link: z.string().url().optional(),
        iteration_warranted: z.boolean().optional(),
      })
      .passthrough()
      .optional(),
  })
  .strict();

/**
 * Registry: phase name → its `products` block schema. Phases ace-web does not
 * read products from (e.g. `scenarios-and-acceptance`) are intentionally
 * absent — `validateAs` is a no-op for them.
 */
export const PHASE_PRODUCTS_SCHEMAS = {
  design: DesignProducts,
  'idea-to-design': DesignProducts,
  'commcare-setup': CommcareProducts,
  'connect-setup': ConnectProducts,
  'ocs-setup': OcsProducts,
  'qa-and-training': TrainingProducts,
  'synthetic-data-and-workflows': SyntheticProducts,
  'solicitation-management': SolicitationProducts,
  'execution-management': ExecutionProducts,
  closeout: CloseoutProducts,
} as const;

export type PhaseName = keyof typeof PHASE_PRODUCTS_SCHEMAS;

// ─── Product-key → producing-skill attribution (ace#2354) ──────────

/**
 * Which skill WRITES each `phases.<phase>.products.*` key.
 *
 * Keys are DOTTED paths relative to `products` (`synthetic.source`,
 * `training.docs.faq`); values are the producing skill's directory name under
 * `skills/`, or — for a key the phase agent itself writes in its write-back —
 * that phase's `agents/<phase>.md` name. `lib/artifact-manifest.ts` attributes
 * FILES by `producedBy`; this is the same attribution for the typed handoff
 * KEYS, which nothing declared before ace#2354.
 *
 * ## Why it exists
 *
 * ace-web's skill fork (ace-web#765, fixing ace#2341) carries the fork phase's
 * `products` block into the forked run so kept work is not orphaned. With no
 * producer map it had to carry the block WHOLE and mark it UNATTRIBUTED, so a
 * Phase 7 fork at `demo-narrative` seeded the new run with a stale
 * `synthetic.narrative` and stale `synthetic.ddd_*` alongside the kept
 * `synthetic.source` / `.workflows` / `.labs_opp_id`. The forker reads this
 * map (via `docs/phase-products-schema.json`, `productProducers` per phase)
 * and carries ONLY the keys whose producer ran before the fork skill.
 *
 * ## Resolution semantics (`productProducer`)
 *
 * - **Exact match** first (`synthetic.narrative`).
 * - **Prefix inheritance**: a path with no entry of its own resolves to its
 *   NEAREST attributed ancestor (`synthetic.source.record_counts` →
 *   `synthetic.source` → `demo-data-setup`; `connect.opportunity.url` →
 *   `connect` → `connect-opp-setup`). A deeper entry therefore overrides a
 *   shallower one for its subtree (`solicitation.awarded` → `solicitation-review`
 *   inside `solicitation` → `solicitation-create`).
 * - **Wildcard**: a trailing `*` on the LAST segment matches any key segment
 *   with that prefix (`synthetic.ddd_*` matches `synthetic.ddd_terminal_status`
 *   and `synthetic.ddd_open_strategy_findings`). It is a prefix on one
 *   segment, not a glob across segments, and only the last segment may carry
 *   it. An exact entry outranks a wildcard at the same depth.
 * - **Unmapped** → `undefined`. A consumer must CARRY an unmapped key and say
 *   so — never drop silently (the same asymmetry as ace-web#765's step rule).
 *
 * Granularity is per phase: top-level keys suffice where one skill owns the
 * block; `synthetic` is written by three parties and is attributed one level
 * down. Every key the Zod schemas above declare must be attributed here or
 * listed in {@link UNATTRIBUTED_PRODUCT_KEYS} — `test/lib/product-producers.test.ts`
 * walks the schemas and fails CI on a silent gap, and checks every producer
 * names a real `skills/<name>/` or the owning `agents/<phase>.md`.
 *
 * Producers were derived by reading which SKILL.md / agent doc writes each
 * key (`grep -rn "products\." skills/*\/SKILL.md agents/*.md`), cross-checked
 * against `lib/artifact-manifest.ts` `producedBy` — each entry cites its
 * source inline.
 */
const DESIGN_PRODUCERS: Record<string, string> = {
  // "This skill is the sole writer" — skills/idea-to-pdd/SKILL.md § Products.
  pdd: 'idea-to-pdd',
  // skills/pdd-to-work-order/SKILL.md § Products (agents/idea-to-design.md Step 1b).
  work_order: 'pdd-to-work-order',
  // The componentized-programme handoff — `buildComponentProducts`
  // (lib/component-products.ts), written by idea-to-pdd Step 0
  // (skills/idea-to-pdd/SKILL.md § Componentized programmes — two more products).
  mode: 'idea-to-pdd',
  components: 'idea-to-pdd',
  program_level: 'idea-to-pdd',
  overview_obligations: 'idea-to-pdd',
  unresolved_references: 'idea-to-pdd',
  framework_component_ids: 'idea-to-pdd',
};

export const PRODUCT_PRODUCERS: Partial<Record<PhaseName, Record<string, string>>> = {
  design: DESIGN_PRODUCERS,
  'idea-to-design': DESIGN_PRODUCERS,
  'commcare-setup': {
    // "This skill is the **sole writer** of `products.apps`" — written as one
    // atomic block at the end of Phase 3 (skills/app-deploy/SKILL.md § Products).
    // pdd-to-learn-app / pdd-to-deliver-app record `nova_app_id` in their
    // summary frontmatter; app-deploy copies it into the block.
    apps: 'app-deploy',
  },
  'connect-setup': {
    // "single atomic block with `program` (copied from `opp.yaml.connect.program`
    // for run self-containment), `opportunity`, `ace_test_user` sub-keys"
    // (skills/connect-opp-setup/SKILL.md § Products). connect-program-setup
    // writes opp.yaml, not run_state products.
    connect: 'connect-opp-setup',
  },
  'ocs-setup': {
    // "Sole writer" of the typed handoff (skills/ocs-agent-setup/SKILL.md § Products) …
    ocs_chatbot: 'ocs-agent-setup',
    // … except two keys a PHASE 6 skill appends into Phase 5's block after the
    // training docs exist (skills/ocs-knowledge-refresh/SKILL.md § Step 3:
    // "This is the only producer of that field"). Declared at their true
    // producer so a consumer can tell "later phase" from "this phase".
    'ocs_chatbot.knowledge_sources': 'ocs-knowledge-refresh',
    'ocs_chatbot.last_reindexed_at': 'ocs-knowledge-refresh',
  },
  'qa-and-training': {
    // The multi-writer slot table in agents/qa-and-training.md § Products —
    // each doc skill read-modify-writes its own slot; the deck slot is written
    // by training-deck-RENDER after the Slides render, never by -generate
    // (jjackson/ace#748).
    'training.deck': 'training-deck-render',
    'training.docs.llo_guide': 'training-llo-guide',
    'training.docs.flw_guide': 'training-flw-guide',
    'training.docs.quick_reference': 'training-quick-reference',
    'training.docs.faq': 'training-faq',
    'training.docs.onboarding_email': 'training-onboarding-email',
  },
  'synthetic-data-and-workflows': {
    // demo-data-setup: the seam contract (skills/demo-data-setup/SKILL.md
    // § Products — `products.synthetic.source`) plus the dataset/dashboard
    // handles the Phase 7 agent copies from realized.json in Step 4
    // (agents/synthetic-data-and-workflows.md § Step 4: `provider`,
    // `labs_opp_id`, `workflows{}`). On the retired pre-convergence path the
    // same keys came from synthetic-workflow-seed / synthetic-data-generate.
    'synthetic.provider': 'demo-data-setup',
    'synthetic.labs_opp_id': 'demo-data-setup',
    'synthetic.workflows': 'demo-data-setup',
    'synthetic.source': 'demo-data-setup',
    'synthetic.render_code_patched_this_run': 'demo-data-setup',
    // The semantic-layer cascade (ace#2510): the registry block is written by
    // the skill that authors it; the programme, trio and history by
    // demo-data-setup (ace-run), which builds them over that registry.
    'synthetic.cascade': 'demo-data-setup',
    'synthetic.cascade.registry': 'semantic-registry-author',
    // demo-narrative: `{why_brief_ref, unified_spec_ref, validated}`
    // (skills/demo-narrative/SKILL.md § Products).
    'synthetic.narrative': 'demo-narrative',
    // The Phase 7 agent's own write-back (agents/synthetic-data-and-workflows.md
    // § Step 4 + § Step 3.5): one `walkthroughs[]` entry per DDD render, the
    // program-scoped template promotion, and canopy's DDD loop ending
    // (`ddd_terminal_status`, `ddd_open_strategy_findings`, …). The wildcard
    // covers every `ddd_`-prefixed key so a new loop statistic is attributed
    // without an edit here.
    'synthetic.walkthroughs': 'synthetic-data-and-workflows',
    'synthetic.promoted_template': 'synthetic-data-and-workflows',
    'synthetic.ddd_*': 'synthetic-data-and-workflows',
    // Dashboard defects the loop found but could not apply (ace#2337,
    // lib/ddd-unapplied-findings.ts) — written at finalize from the loop's ending.
    'synthetic.unapplied_dashboard_findings': 'synthetic-data-and-workflows',
    ocs_coach: 'ocs-coach-setup',
  },
  'solicitation-management': {
    // "sole writer of `products.solicitation` within the run"
    // (skills/solicitation-create/SKILL.md § Step 9). solicitation-monitor
    // reads it and does NOT mutate `status` (§ --close mode is a no-op).
    solicitation: 'solicitation-create',
    // solicitation-review flips `status: awarded` and adds `awarded.*` on award
    // (skills/solicitation-review/SKILL.md § Products). `status` stays with
    // create because monitor gates on `status == open` reading the created
    // value; `awarded.*` exists only after review.
    'solicitation.awarded': 'solicitation-review',
    // Optional `seed_responses` step (spec 2026-10-18 § D): the synthetic
    // respondent list, written whole by its producer.
    'solicitation.seeded_responses': 'solicitation-seed-responses',
    // Only on a run with optional_steps.google_form (skills/solicitation-google-form § Products).
    'solicitation.google_form': 'solicitation-google-form',
    // `selected_llo` has TWO writers, one per `source` (ace, 2026-09-16):
    //   - `source: 'solicitation'` -> `solicitation-review` (the award path;
    //     still the ONLY skill that may call `award_response`).
    //   - `source: 'operator'`     -> `llo-onboarding` (the LLO was named in the
    //     opp's inputs, Phase 8 is `skipped`, and no solicitation exists).
    // Attribution resolves to the award path because that is the one with a
    // gated, auditable write; the operator path is a straight transcription of
    // an input the human supplied, and is named here so it is not UNMAPPED.
    selected_llo: 'solicitation-review',
    'selected_llo.program_application_id': 'llo-onboarding',
    'selected_llo.opportunity_id': 'llo-onboarding',
    'selected_llo.opportunity_url': 'llo-onboarding',
    'selected_llo.email_thread_id': 'llo-onboarding',
    'selected_llo.email_message_ids': 'llo-onboarding',
  },
  'execution-management': {
    // "Sole writer of `products.launch`" (skills/llo-launch/SKILL.md § Step 10).
    launch: 'llo-launch',
    // Optional track (spec 2026-10-18 § F, § H). supply-chain-setup is the
    // block's FIRST writer (skills/supply-chain-setup/SKILL.md § Products) and
    // owns the registry keys; -procure / -fulfil (PR7, PR8) attribute the
    // tender/contract and shipment/invoice/payment keys they add under it.
    supply_chain: 'supply-chain-setup',
    // `simulation`: the calendar is written by agents/execution-manager.md
    // § Simulated mode S0; every other key (synthetic_opportunity_id,
    // workflow_id, weekly_reviews) by simulated-execution, its skill writer.
    simulation: 'simulated-execution',
    messaging_playbooks: 'messaging-playbook-setup',
  },
  closeout: {
    // Each "Sole writer of `products.<key>`" per its SKILL.md.
    cycle_grade: 'cycle-grade',
    opp_eval: 'opp-eval',
    learnings: 'learnings-summary',
  },
};

/**
 * Schema-declared keys that deliberately have NO producer, with the reason.
 * The coverage test fails on a key that is neither here nor attributed, so a
 * gap is always a conscious, documented one.
 */
export const UNATTRIBUTED_PRODUCT_KEYS: Partial<
  Record<PhaseName, ReadonlyArray<{ key: string; reason: string }>>
> = {
  design: [
    {
      key: 'decisions_log',
      reason:
        'Recognized so a producer that records it does not trip the strict() root (jjackson/ace#766), ' +
        'but no skill or agent in this repo writes it — the decisions gdoc is discovered by name at the ' +
        'run-folder root, and `render_decisions_log` returns ids without writing this block. Attribute ' +
        'it the day a writer appears.',
    },
  ],
  'idea-to-design': [
    {
      key: 'decisions_log',
      reason:
        'Same key as under the legacy `design` spelling: supplementary telemetry with no writer in the ' +
        'repo (jjackson/ace#766). Attribute it the day a writer appears.',
    },
  ],
};

/**
 * Resolve the producing skill for a dotted `products` key under `phase`, per
 * the semantics documented on {@link PRODUCT_PRODUCERS}: exact match, then the
 * nearest attributed ancestor, with a trailing `*` on an entry's last segment
 * matching a key-segment prefix. `undefined` when the phase has no map or
 * nothing matches — the caller must then CARRY the key and name it, never
 * drop it silently.
 */
export function productProducer(phase: string, dottedKey: string): string | undefined {
  const map = (PRODUCT_PRODUCERS as Record<string, Record<string, string> | undefined>)[phase];
  if (!map || !dottedKey) return undefined;
  const keySegs = dottedKey.split('.');
  let best: { producer: string; depth: number; exact: boolean } | undefined;
  for (const [entry, producer] of Object.entries(map)) {
    const entrySegs = entry.split('.');
    if (entrySegs.length > keySegs.length) continue;
    let matched = true;
    let exact = true;
    for (let i = 0; i < entrySegs.length; i++) {
      const e = entrySegs[i];
      const k = keySegs[i];
      if (e === k) continue;
      const isLast = i === entrySegs.length - 1;
      if (isLast && e.endsWith('*') && k.startsWith(e.slice(0, -1))) {
        exact = false;
        continue;
      }
      matched = false;
      break;
    }
    if (!matched) continue;
    const depth = entrySegs.length;
    if (!best || depth > best.depth || (depth === best.depth && exact && !best.exact)) {
      best = { producer, depth, exact };
    }
  }
  return best?.producer;
}

/**
 * The one-paragraph statement of {@link productProducer}'s rules, emitted into
 * `docs/phase-products-schema.json` so a consumer in another language
 * (ace-web's `apps/opps/skills.py::product_producers`) reads the semantics
 * next to the data rather than re-deriving them from this file.
 */
export const PRODUCT_PRODUCERS_SEMANTICS =
  'Keys are dotted paths relative to `products`; values are the producing skill (a `skills/<name>/` dir) ' +
  'or the owning phase agent (`agents/<phase>.md`). Resolve a key by exact match first, else by its ' +
  'NEAREST attributed ancestor (a deeper entry overrides a shallower one for its subtree). A trailing `*` ' +
  'on an entry\'s LAST segment matches any key segment with that prefix (`synthetic.ddd_*`); it is a ' +
  'prefix on one segment, never a glob across segments; an exact entry outranks a wildcard at the same ' +
  'depth. A key that resolves to nothing is UNMAPPED: carry it and name it, never drop it silently.';

/**
 * Critical handoff keys (dot-paths under `products`) that MUST be present once
 * a phase reaches `done` — the keys the ace-web summary needs to render a
 * non-blank section. Checked at the phase boundary, NOT at the (incremental)
 * write. Absent phases have no hard completeness requirement.
 */
export const REQUIRED_PRODUCT_KEYS: Partial<Record<PhaseName, string[]>> = {
  'commcare-setup': ['apps.learn.hq_app_id', 'apps.deliver.hq_app_id'],
  // `ace_test_user.invite_row_present` is required for a different reason than
  // its neighbours: the summary page does not render it. It is here because it
  // is the only structural way to prove Step 7's read-back actually ran
  // (ace#1184 / CI-892). Prose in SKILL.md already instructed the read-back and
  // was silently skipped — Phase 4 shipped `done` on a bare HTTP 202, and Phase
  // 6 rediscovered the dead invite a whole dispatch later. A boolean `false`
  // satisfies this key; `resolveDotPath` only treats undefined/null/'' as
  // missing, so an honest "no row" is distinguishable from a skipped check.
  'connect-setup': [
    'connect.opportunity.url',
    'connect.domain',
    'connect.ace_test_user.invite_row_present',
  ],
  'qa-and-training': ['training.deck', 'training.docs.onboarding_email'],
  // The Coach is a Phase 7 product, not an add-on: a phase that could not build
  // it, or did not put it on the reports, is not done (owner, 2026-10-07) —
  // unless the run DECLARED no chatbot (`scope.chatbot.included: false`,
  // ace#3320): see CHATBOT_ONLY_PRODUCT_KEYS.
  'synthetic-data-and-workflows': ['ocs_coach.experiment_id', 'ocs_coach.coaching_on'],
  'solicitation-management': ['solicitation.url'],
};

/**
 * Required keys added AFTER runs already existed, keyed `<phase>:<key>` → the
 * first `completed_at` they bind. A phase that finished before that instant was
 * built by a skill that never wrote the key, so holding it to the key would only
 * make an old run un-resumable (`classifyUpstreamProductsGaps` halts a resume on
 * any gap). A phase with no `completed_at` is judged as new.
 */
export const REQUIRED_KEY_SINCE: Record<string, string> = {
  'synthetic-data-and-workflows:ocs_coach.experiment_id': '2026-10-08T00:00:00Z',
  'synthetic-data-and-workflows:ocs_coach.coaching_on': '2026-10-08T00:00:00Z',
};

/**
 * Required keys that exist only because the run builds a chatbot (ace#3320).
 * Waived ONLY when the run declared no chatbot in `run_state.yaml.scope.chatbot`
 * (`lib/chatbot-scope.ts`) — never because `phases.ocs-setup` is `skipped`
 * (ace#2897): a Phase 5 skip without the declaration still owes the Coach.
 */
export const CHATBOT_ONLY_PRODUCT_KEYS: Partial<Record<PhaseName, string[]>> = {
  'synthetic-data-and-workflows': ['ocs_coach.experiment_id', 'ocs_coach.coaching_on'],
};

function boundAt(phase: string, key: string, completedAt?: string): boolean {
  const since = REQUIRED_KEY_SINCE[`${phase}:${key}`];
  if (!since || !completedAt) return true;
  const done = Date.parse(completedAt);
  return Number.isNaN(done) || done >= Date.parse(since);
}

/**
 * Per-mode overrides of {@link REQUIRED_PRODUCT_KEYS} (ace#1069).
 *
 * `app-QA-only` drops Phase 6's training handoff entirely: `training.deck` and
 * `training.docs.onboarding_email` are produced by Step-2 skills that cannot
 * run without an OCS chatbot URL. Enforcing them on a terminal app-QA-only
 * phase sent the orchestrator into "heal the producing skill / re-dispatch",
 * which can never converge — the same non-healable loop the artifact fence hit.
 *
 * An unrecognized mode string falls through to the default set, so a typo
 * cannot relax the fence.
 */
export const REQUIRED_PRODUCT_KEYS_BY_MODE: Record<PhaseMode, Partial<Record<PhaseName, string[]>>> = {
  'app-QA-only': { 'qa-and-training': [] },
  // Phase 9's simulated block (spec 2026-10-18 § G) requires no REAL-execution
  // product (`launch`). It always writes `simulation` (S0's calendar, even when
  // only supply_chain is on, because week 0 dates every supply-chain write).
  // `supply_chain` is not required: a simulate_weeks-only run has none.
  simulated: { 'execution-management': ['simulation'] },
};

/**
 * Required `connect-setup` keys when the run declared a PER-RUN demo phone
 * (`connect.ace_test_user.per_run === true`, gated on `ACE_PER_RUN_TEST_USER` —
 * dimagi-internal/ace#1289).
 *
 * What changes and why: `invite_row_present` stays required — the read-back
 * must still run, and `false` remains a legal contract-satisfying value — but
 * under a per-run phone `false` stops being a `[BLOCKER]` at Phase 4, because
 * the ConnectID user does not exist yet and Connect only links the invite to an
 * `OpportunityAccess` for a user that already exists. Two keys become required
 * instead:
 *
 *   - `phone` — Phase 6 has to know WHICH number this run minted in order to
 *     register it. Under the fixed phone it could always fall back to
 *     `ACE_E2E_PHONE`; under per-run phones there is no fallback, so an unwritten
 *     phone means Phase 6 cannot proceed at all.
 *   - `per_run` — the discriminator itself. Requiring it stops a run from
 *     silently landing in the per-run path with no record of having done so.
 *
 * The blocking gate that used to live at Phase 4 moves to Phase 6, after the
 * re-invite: `connect_user_id !== null`. See
 * `lib/per-run-test-user.ts::classifyPerRunPostRegistrationGate`.
 */
export const PER_RUN_TEST_USER_REQUIRED_KEYS: Partial<Record<PhaseName, string[]>> = {
  'connect-setup': [
    'connect.opportunity.url',
    'connect.domain',
    'connect.ace_test_user.invite_row_present',
    'connect.ace_test_user.phone',
    'connect.ace_test_user.per_run',
  ],
};

/**
 * Does this products block declare the per-run demo test user (ace#1289)?
 *
 * Reads the run's OWN products block — never `process.env` — so this module
 * stays pure and the contract a run is judged against is the one that run
 * recorded. While `ACE_PER_RUN_TEST_USER` is off nothing writes `per_run`, so
 * this is `false` on every existing and every future default run.
 */
export function declaresPerRunTestUser(products: unknown): boolean {
  const v = (products as any)?.connect?.ace_test_user?.per_run;
  return v === true;
}

/**
 * The required-handoff keys for `phase`, honouring a declared run `mode` and
 * (for `connect-setup`) the run's own per-run-test-user declaration.
 *
 * `products` is OPTIONAL and defaults to undefined — every pre-existing call
 * site keeps its exact previous answer.
 */
export function requiredProductKeys(phase: string, mode?: string, products?: unknown): string[] {
  if (isPhaseMode(mode)) {
    const override = REQUIRED_PRODUCT_KEYS_BY_MODE[mode][phase as PhaseName];
    if (override) return override;
  }
  const roleKeys = products !== undefined ? roleRequiredProductKeys(phase, products) : [];
  if (products !== undefined && declaresPerRunTestUser(products)) {
    const perRun = PER_RUN_TEST_USER_REQUIRED_KEYS[phase as PhaseName];
    if (perRun) return [...perRun, ...roleKeys];
  }
  return [...(REQUIRED_PRODUCT_KEYS[phase as PhaseName] ?? []), ...roleKeys];
}

/**
 * The per-role required keys a MULTI-ROLE run adds to its own phase
 * (`lib/worker-roles.ts`). Each extra role owes what the primary owes:
 *
 * - `commcare-setup` — `apps.worker_roles` declares the roles, so every entry
 *   after the first needs `apps.roles.<key>.{learn,deliver}.hq_app_id`.
 * - `connect-setup` — every `connect.role_opportunities.<key>` that exists
 *   needs `opportunity.url` and the test-user read-back
 *   (`ace_test_user.invite_row_present`, ace#1184). That a role Phase 3 built
 *   has an entry at all is a CROSS-phase fact, checked by
 *   {@link classifyPhaseProducts}.
 *
 * A single-role run declares neither key, so this returns [] and the required
 * set is byte-identical to before.
 */
export function roleRequiredProductKeys(phase: string, products: unknown): string[] {
  if (phase === 'commcare-setup') {
    return extraRoleKeys(products).flatMap((k) => [`apps.roles.${k}.learn.hq_app_id`, `apps.roles.${k}.deliver.hq_app_id`]);
  }
  if (phase === 'connect-setup') {
    const ro = (products as any)?.connect?.role_opportunities;
    if (!ro || typeof ro !== 'object' || Array.isArray(ro)) return [];
    return Object.keys(ro).flatMap(connectRoleKeys);
  }
  return [];
}

function connectRoleKeys(k: string): string[] {
  return [`connect.role_opportunities.${k}.opportunity.url`, `connect.role_opportunities.${k}.ace_test_user.invite_row_present`];
}

export interface ProductsValidationIssue {
  path: string;
  message: string;
}

export interface ProductsValidationResult {
  valid: boolean;
  /** True when the phase has no registered products schema (validation skipped). */
  skipped: boolean;
  issues: ProductsValidationIssue[];
}

function flattenZodIssues(err: z.ZodError, prefix: string): ProductsValidationIssue[] {
  return err.issues.map((i) => {
    const path = [prefix, ...i.path.map(String)].filter(Boolean).join('.');
    let message = i.message;
    if (i.code === 'unrecognized_keys') {
      const keys = (i as any).keys as string[] | undefined;
      message = `unrecognized product key(s): ${(keys ?? []).join(', ')} — not part of the ${prefix || 'products'} contract`;
    }
    return { path: path || prefix, message };
  });
}

/**
 * Validate a products FRAGMENT (incremental write) for `phase`. Unknown
 * top-level product block names are rejected (strict root); present fields are
 * type-checked; MISSING fields are allowed (writes are incremental). Returns
 * `{skipped:true}` for phases with no registered schema.
 *
 * `products` is `patch.phases.<phase>.products` — pass that sub-object, not the
 * whole patch.
 */
export function validatePhaseProductsFragment(
  phase: string,
  products: unknown,
): ProductsValidationResult {
  const schema = (PHASE_PRODUCTS_SCHEMAS as Record<string, z.ZodTypeAny>)[phase];
  if (!schema) return { valid: true, skipped: true, issues: [] };
  if (products === undefined || products === null) {
    return { valid: true, skipped: false, issues: [] };
  }
  const parsed = schema.safeParse(products);
  if (parsed.success) return { valid: true, skipped: false, issues: [] };
  return {
    valid: false,
    skipped: false,
    issues: flattenZodIssues(parsed.error, 'products'),
  };
}

/**
 * Boundary completeness check: every {@link REQUIRED_PRODUCT_KEYS} dot-path for
 * `phase` must resolve to a non-empty value in `products`. Use when a phase
 * reports a terminal status (`done` / `complete` / `partial`). Runs the
 * fragment (shape) check first.
 */
export function validatePhaseProductsComplete(
  phase: string,
  products: unknown,
  mode?: string,
  completedAt?: string,
  /** Keys another phase's products make required here (multi-role: {@link classifyPhaseProducts}). */
  extraRequired: string[] = [],
  /** Keys the run's declared scope waives ({@link CHATBOT_ONLY_PRODUCT_KEYS}, via {@link classifyPhaseProducts}). */
  waived: readonly string[] = [],
): ProductsValidationResult {
  const shape = validatePhaseProductsFragment(phase, products);
  if (!shape.valid || shape.skipped) return shape;
  const required = [...new Set([...requiredProductKeys(phase, mode, products), ...extraRequired])].filter(
    (k) => boundAt(phase, k, completedAt) && !waived.includes(k),
  );
  const issues: ProductsValidationIssue[] = [];
  for (const dotted of required) {
    if (resolveDotPath(products, dotted) === undefined) {
      issues.push({
        path: `products.${dotted}`,
        message: `required handoff key missing for completed phase '${phase}' — the ace-web summary renders this`,
      });
    }
  }
  return { valid: issues.length === 0, skipped: false, issues };
}

function resolveDotPath(obj: unknown, dotted: string): unknown {
  let cur: any = obj;
  for (const seg of dotted.split('.')) {
    if (cur == null || typeof cur !== 'object') return undefined;
    cur = cur[seg];
  }
  if (cur === '' || cur === null) return undefined;
  return cur;
}

export interface PhaseProductsClassification {
  phase: string;
  /** The phase's `status` from run_state (undefined if the phase block is absent). */
  status: string | undefined;
  ok: boolean;
  /**
   * Which check ran:
   * - `complete`  — the phase reached a TERMINAL status (`done` / `complete` /
   *   `partial`); both shape AND required-key completeness were checked.
   * - `fragment`  — phase still in flight; only shape was checked (incremental
   *   writes are allowed to be partial).
   * - `skipped`   — phase has no registered products schema.
   *
   * A `partial` phase reports `{status: 'partial', mode: 'complete'}` — read
   * that as "the phase ended with a declared gap, and its typed handoff was
   * nonetheless held to the full standard." `partial` may park ARTIFACTS; it
   * may never park the `products` keys downstream phases and the ace-web
   * summary read. Deliberately not a fourth `mode` value: `mode` is enumerated
   * in the `verify_phase_products` atom description, and the whole point of
   * ace#992 is that this vocabulary stops disagreeing across surfaces.
   */
  mode: 'complete' | 'fragment' | 'skipped';
  issues: ProductsValidationIssue[];
}

/**
 * Boundary-fence classifier: given a PARSED `run_state.yaml` object and a phase
 * name, validate that phase's `products` block. Runs the strict completeness
 * check (`validatePhaseProductsComplete`) only when the phase reached a
 * TERMINAL status (`done` / `complete` / `partial`) — so an in-flight phase's
 * incremental fragment writes are not flagged as "incomplete"; before then it
 * only shape-checks. `partial` is deliberately on the strict side of that
 * line: a phase that parked a producer still owes the typed handoff its
 * downstream phases read (ace#1139). This is the
 * run_state-level companion to {@link verifyPhaseArtifacts} (which checks Drive
 * files): wire both into the phase boundary fence so a phase can't ship `done`
 * with a malformed or missing typed handoff the ace-web summary needs.
 */
export function classifyPhaseProducts(
  parsed: unknown,
  phase: string,
): PhaseProductsClassification {
  const phaseBlock =
    (parsed as any)?.phases?.[phase] && typeof (parsed as any).phases[phase] === 'object'
      ? (parsed as any).phases[phase]
      : {};
  const status: string | undefined = typeof phaseBlock.status === 'string' ? phaseBlock.status : undefined;
  const products = phaseBlock.products;
  // The run mode lives on the phase block this classifier already reads, so
  // honouring it needs no signature change (ace#1069).
  const mode: string | undefined = typeof phaseBlock.mode === 'string' ? phaseBlock.mode : undefined;
  // Keep in lock-step with `TERMINAL_OK_STATUSES` in lib/run-state-validator.ts —
  // the two fences must agree on which statuses mean "this phase is finished"
  // (ace#992: they didn't, and one run got ok:true from two fences and
  // `malformed` from the third on the same literal string).
  const isTerminal = status === 'done' || status === 'complete' || status === 'partial';
  const completedAt: string | undefined =
    typeof phaseBlock.completed_at === 'string' ? phaseBlock.completed_at : undefined;
  // Multi-role (lib/worker-roles.ts): every extra role Phase 3 built must have
  // its own opportunity by the end of Phase 4 — a Phase 4 that created only the
  // primary's would otherwise pass, silently dropping a role.
  const extraRequired =
    phase === 'connect-setup'
      ? extraRoleKeys((parsed as any)?.phases?.['commcare-setup']?.products).flatMap(connectRoleKeys)
      : [];
  // A run that DECLARED no chatbot (`scope.chatbot`, ace#3320) owes no
  // chatbot-only key. Read from the declaration, never from Phase 5's status
  // (ace#2897).
  const waived = isChatbotIncluded(parsed) ? [] : (CHATBOT_ONLY_PRODUCT_KEYS[phase as PhaseName] ?? []);
  const r = isTerminal
    ? validatePhaseProductsComplete(phase, products, mode, completedAt, extraRequired, waived)
    : validatePhaseProductsFragment(phase, products);
  return {
    phase,
    status,
    ok: r.valid,
    mode: r.skipped ? 'skipped' : isTerminal ? 'complete' : 'fragment',
    issues: r.issues,
  };
}
