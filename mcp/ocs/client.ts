import type {
  ChatbotInspect,
  ClonedChatbot,
  Experiment,
  Me,
  Session,
  SessionWithMessages,
} from './types.js';

export interface OcsClient {
  // ── Authoring atoms ──────────────────────────────────────────────

  cloneChatbot(args: {
    template_id: number;
    new_name: string;
  }): Promise<ClonedChatbot>;

  /**
   * Create a brand-new chatbot from scratch. POST /a/<team>/chatbots/new/
   * via the ChatbotForm. Returns the new experiment_id and the
   * auto-created pipeline_id. Unlike cloneChatbot, this does NOT create
   * channels — for a fully-usable chatbot the caller follows up with
   * channel creation. Used by the ACE Interviews stub bot template flow
   * where the bot is the *source* of clones, not the production bot.
   */
  createChatbot(args: {
    name: string;
    description?: string;
  }): Promise<{ experiment_id: number; pipeline_id: number }>;

  /**
   * Add a node to a chatbot's pipeline graph. Supports splice-into-existing-edge
   * patterns via the `connect_from` + `connect_to` + `disconnect_edge` combo.
   * See `addPipelineNode` in pipeline-patch.ts for the exact semantics.
   */
  addPipelineNode(args: {
    pipeline_id: number;
    node_type: string;
    node_id?: string;
    position?: { x: number; y: number };
    params?: Record<string, unknown>;
    connect_from?: string;
    connect_to?: string;
    disconnect_edge?: { source: string; target: string };
  }): Promise<{ node_id: string }>;

  /**
   * Attach a timeout-trigger event to a chatbot.
   * POSTs the combined TimeoutTriggerForm + EventActionForm + action-params
   * to /a/<team>/chatbots/<experiment_id>/events/timeout/new/. The view
   * doesn't return the trigger ID, so this atom returns `{ok: true}` only.
   */
  addChatbotEvent(args: {
    experiment_id: number;
    delay_seconds: number;
    total_num_triggers?: number;
    trigger_from_first_message?: boolean;
    action_type: 'log' | 'send_message_to_bot' | 'end_conversation' | 'schedule_trigger' | 'pipeline_start';
    action_params?: Record<string, string | number | boolean>;
  }): Promise<{ ok: true }>;

  /**
   * Create a Custom Action (OpenAPI-driven external tool the LLM can call).
   * POSTs the CustomActionForm to /a/<team>/actions/new/. Required:
   * name, server_url, api_schema (OpenAPI 3.x as JSON/YAML string).
   * Optional: description, prompt, healthcheck_path. Returns the new
   * action_id, found by scraping the actions home page (the create view
   * doesn't include the id in the redirect Location).
   */
  addCustomAction(args: {
    name: string;
    server_url: string;
    api_schema: string;
    description?: string;
    prompt?: string;
    healthcheck_path?: string;
  }): Promise<{ action_id: number }>;

  /**
   * Link a custom-action operation to a pipeline node. The node's
   * `params.custom_actions` array gets `<custom_action_id>:<operation_id>`
   * appended (per OCS's apps/custom_actions/form_utils.py:make_model_id).
   * Typically the target node is an LLMResponseWithPrompt.
   */
  linkActionToNode(args: {
    pipeline_id: number;
    node_id: string;
    custom_action_id: number;
    operation_id: string;
  }): Promise<{ ok: true }>;

  setChatbotSystemPrompt(args: {
    experiment_id: number;
    prompt: string;
  }): Promise<void>;

  /**
   * Transactional update of the LLM-response node's params: prompt +
   * collection bindings + tools + source material in a single
   * GET-mutate-POST cycle. Use this when changing prompt and collections
   * together — the OCS pipeline-save validates cross-field constraints
   * (e.g. `{collection_index_summaries}` in the prompt requires a
   * non-empty `collection_index_ids`), and stepping the changes through
   * separate atoms can leave the pipeline in a state OCS rejects on the
   * intermediate save (the chicken-and-egg surfaced in 0.6.3 dogfood).
   *
   * Any field left unset is preserved from the existing pipeline state.
   * Pre-flight: if the final prompt contains `{collection_index_summaries}`,
   * the final `collection_index_ids` must be non-empty — fails fast with a
   * typed PipelineValidationError otherwise.
   */
  setChatbotPipeline(args: {
    experiment_id: number;
    prompt?: string;
    collection_index_ids?: number[];
    max_results?: number;
    generate_citations?: boolean;
    source_material_id?: number | null;
    tools?: string[];
    custom_actions?: string[];
    built_in_tools?: string[];
    mcp_tools?: string[];
  }): Promise<void>;

  createCollection(args: {
    name: string;
    summary: string;
    is_index: boolean;
    is_remote_index: boolean;
    llm_provider?: number;
    embedding_model?: number;
  }): Promise<{ collection_id: number }>;

  uploadCollectionFiles(args: {
    collection_id: number;
    files: Array<{ name: string; content: Buffer | string; mime_type: string }>;
    /** Chunk size in tokens. Default 800. */
    chunk_size?: number;
    /** Chunk overlap in tokens. Must be < chunk_size. Default 400. */
    chunk_overlap?: number;
  }): Promise<{ file_ids: number[] }>;

  waitForCollectionIndexing(args: {
    collection_id: number;
    file_ids: number[];
    timeout_sec?: number;
  }): Promise<{ ready: boolean; files_indexed: number; pending: number }>;

  attachKnowledge(args: {
    experiment_id: number;
    collection_index_ids: number[];
    max_results?: number;
    generate_citations?: boolean;
  }): Promise<void>;

  setChatbotTools(args: {
    experiment_id: number;
    tools?: string[];
    custom_actions?: string[];
    built_in_tools?: string[];
    mcp_tools?: string[];
  }): Promise<void>;

  setSourceMaterial(args: {
    experiment_id: number;
    source_material_id: number | null;
  }): Promise<void>;

  /**
   * Publish a new default version.
   *
   * `version_number` is the version that is the DEFAULT (published) one AFTER
   * this call — not the working/next counter, and not the number the bot
   * carried before (ace#1828). `source` names which read answered: `api` is
   * the upstream system's own answer; `home-page-badge` is a scrape of the
   * rendered chatbot page, used only when the API could not answer, and known
   * to lag the publish it describes. `public_id` is present on the Playwright
   * backend's return so the composite can make the API read without a second
   * lookup; it is not part of the atom's contract.
   */
  publishChatbotVersion(args: {
    experiment_id: number;
    description: string;
  }): Promise<{
    version_number: number;
    task_id: string;
    source?: 'api' | 'home-page-badge';
    public_id?: string;
  }>;

  /**
   * Invite a person to the OCS team, or reconcile an existing member's /
   * pending invite's groups (additively) so linked chatbot pages open for
   * them. Membership is not access — see the backend method for the full
   * contract (ace#906). Every mutation is proven against a fresh page read.
   */
  addTeamMember(args: {
    email: string;
    group_labels?: string[];
    replace_invite?: boolean;
  }): Promise<{
    status: 'invited' | 'already-member' | 'groups-reconciled' | 'invite-pending';
    detail: string;
    readback: string[];
  }>;

  /**
   * Set the chatbot's description, which OCS prints under its name on the
   * public-link page (ace#3045). Set it before publishing: the page shows the
   * published version's. Read back; refuses on a bot with a voice provider.
   */
  setChatbotDescription(args: { experiment_id: number; description: string }): Promise<{ description: string }>;

  /**
   * `public_url` is the chatbot's public-link page (`/c/<token>/`), or null when it
   * has no public-link channel yet — see `ensurePublicLink`.
   */
  getChatbotEmbedInfo(args: {
    experiment_id: number;
  }): Promise<{ public_id: string; embed_key: string; public_url: string | null }>;

  /**
   * Ensure the chatbot has an ENABLED public-link channel and return its URL —
   * OCS's supported anonymous chat page (`https://<ocs>/c/<widget_token>/`). It
   * replaces the legacy `/a/<team>/chatbots/<public_id>/start/` page, which OCS
   * is removing (dimagi/open-chat-studio#4209, #4792). Serves the PUBLISHED
   * version only, so call it after publishing. Idempotent: one link per chatbot.
   */
  ensurePublicLink(args: {
    experiment_id: number;
    welcome_message?: string;
    starter_questions?: string[];
  }): Promise<{ public_url: string; channel_id: number; created: boolean }>;

  /**
   * Delete an experiment (chatbot) by integer id. Sets `is_archived=True` on
   * the Experiment row server-side (the user-visible effect is deletion —
   * the chatbot disappears from listings and the team's catalog). Each clone
   * has its own Experiment, so deleting one opp's clone doesn't affect the
   * golden template or other opps' clones.
   *
   * IMPORTANT — callers MUST exclude the `OCS_GOLDEN_TEMPLATE_ID` from the
   * sweep set before calling this atom. The atom itself has no idea what
   * the template id is; the safety boundary lives in the caller (the
   * `sweep-ocs` skill reads the env var and excludes it from candidates).
   *
   * Routes through Playwright to the `/a/<team>/chatbots/<pk>/delete/` HTML
   * view (POST, returns 302 HTMX `HX-Redirect`). No REST equivalent.
   */
  deleteChatbot(args: { experiment_id: number }): Promise<{ deleted: number }>;

  /**
   * Resolve an experiment_id (integer chatbot id) to its working-version
   * pipeline_id (integer). Required by `/ace:sweep ocs` to pair each orphan
   * chatbot with its per-opp Pipeline row before deletion — without this,
   * deleting an orphan chatbot leaves its Pipeline as a zombie row on the
   * team (`is_archived=False`, no parent chatbot in the live listing).
   *
   * OCS's REST `/api/experiments/<id>/` response intentionally omits
   * `pipeline_id`; the value is rendered inline in the pipeline-builder
   * HTML page as `SiteJS.pipeline.renderPipeline("#pipelineBuilder", ...,
   * <pipeline_id>)`. This atom scrapes that page (Playwright-backed) and
   * caches the result per experiment_id.
   */
  getChatbotPipelineId(args: { experiment_id: number }): Promise<{ pipeline_id: number }>;

  /**
   * Delete a pipeline by integer id. Sets `is_archived=True` on the Pipeline
   * row server-side. Each clone gets its own Pipeline (verified 2026-05-15:
   * `Pipeline.create_new_version(is_copy=True)` deep-clones nodes), so
   * deleting an orphan opp's pipeline is safe and never affects the golden
   * template or other clones.
   *
   * Routes through Playwright to the `/a/<team>/pipelines/<pk>/delete/` HTML
   * view (HTTP DELETE method on Django View.delete(); returns 200 empty body).
   */
  deletePipeline(args: { pipeline_id: number }): Promise<{ deleted: number }>;

  /**
   * Delete a collection by integer id. Calls `Collection.archive()` server-side
   * which sets `is_archived=True` AND triggers `delete_document_source_task`
   * to async-purge the underlying File rows + object-storage blobs +
   * FileChunkEmbedding vectors. The user-visible effect is a full delete:
   * files are gone, vector storage is reclaimed.
   *
   * IMPORTANT — callers MUST exclude `OCS_GOLDEN_TEMPLATE_COLLECTION_ID`
   * from the sweep set before calling this atom. That collection (e.g. id
   * 350 today) is referenced by every clone's pipeline (the
   * `if not is_copy` branch in `Node.create_new_version` skips versioning
   * of `collection_id` on clone, so all clones inherit it). Deleting it
   * would break every clone's RAG retrieval.
   *
   * Per-opp collections (created fresh by Phase 5 via `ocs_create_collection`
   * and attached via `attach_knowledge`) are NOT shared — they belong to
   * the clone and are safe to delete when the clone is deleted.
   *
   * Routes through Playwright to the `/a/<team>/documents/collection/<pk>/delete/`
   * HTML view (HTTP DELETE method on Django View.delete(); returns 200 empty
   * body; async cleanup task fires after).
   */
  deleteCollection(args: { collection_id: number }): Promise<{ deleted: number }>;

  /**
   * A collection's files with their names and BOTH id spaces. Read-only.
   *
   * `collection_file_id` is what `uploadCollectionFiles` returns and
   * `waitForCollectionIndexing` polls; `file_id` is what
   * `removeCollectionFile` needs. They do not overlap.
   */
  listCollectionFiles(args: { collection_id: number }): Promise<{
    collection_id: number;
    files: { collection_file_id: number | null; file_id: number; name: string }[];
  }>;

  /**
   * Remove ONE file from a collection. Takes the `file_id` from
   * `listCollectionFiles`, never the `collection_file_id` from an upload.
   * Does NOT re-index — re-upload, wait, and publish a version after.
   */
  removeCollectionFile(args: { collection_id: number; file_id: number }): Promise<{
    removed: number;
    collection_id: number;
    file_id: number;
  }>;

  // ── Observation atoms ────────────────────────────────────────────

  listChatbots(args?: {
    cursor?: string;
    page_size?: number;
    /** Optional team_slug — see `inspectChatbot` for the multi-team contract. */
    team_slug?: string;
  }): Promise<{ chatbots: Experiment[]; next_cursor?: string }>;

  getChatbot(args: { public_id: string }): Promise<Experiment>;

  /**
   * Return the full denormalized chatbot config (pipeline graph + per-node
   * inlined resources + experiment-level event triggers) for a chatbot's
   * working version, or — when `version` is supplied — a specific published
   * version (`'default'` resolves to the live default). Read-only; backed by
   * OCS v2 inspect API (PR #3536; deployed 2026-06-09). Use this instead of
   * the older pipeline-scrape path for any verifier that needs router-node
   * keywords, custom actions, attached collections, or the 24-hr inactivity
   * `TimeoutTrigger`.
   *
   * Multi-team contract: when `team_slug` is supplied AND it differs from the
   * MCP server's configured default team (`OCS_TEAM_SLUG`), the request uses
   * the token registered in `OCS_API_TOKEN_<SLUG>` instead of the default
   * `OCS_API_TOKEN`. Omit `team_slug` to use the default. A `team_slug` that
   * has no registered token throws with the exact env-var name to add.
   */
  inspectChatbot(args: {
    public_id: string;
    version?: string | number;
    team_slug?: string;
  }): Promise<ChatbotInspect>;

  listSessions(args: {
    experiment_id?: string;
    since?: string;
    tags?: string;
    versions?: string;
    cursor?: string;
    page_size?: number;
    /** Optional team_slug — see `inspectChatbot` for the multi-team contract. */
    team_slug?: string;
  }): Promise<{ sessions: Session[]; next_cursor?: string }>;

  getSession(args: { session_id: string; team_slug?: string }): Promise<SessionWithMessages>;

  endSession(args: { session_id: string }): Promise<void>;

  addSessionTags(args: {
    session_id: string;
    tags: string[];
  }): Promise<{ tags: string[] }>;

  removeSessionTags(args: {
    session_id: string;
    tags: string[];
  }): Promise<{ tags: string[] }>;

  updateSessionState(args: {
    session_id: string;
    state: Record<string, unknown>;
  }): Promise<{ state: Record<string, unknown> }>;

  sendTestMessage(args: {
    public_id: string;
    embed_key: string;
    message: string;
  }): Promise<{ response: string }>;

  triggerBotMessage(args: {
    experiment_id: string;
    identifier: string;
    platform: string;
    prompt_text?: string;
    message_text?: string;
    start_new_session?: boolean;
    session_data?: Record<string, unknown>;
    participant_data?: Record<string, unknown>;
  }): Promise<void>;

  updateParticipantData(args: {
    identifier: string;
    platform: string;
    data: Array<{
      experiment: string;
      data?: Record<string, unknown>;
      schedules?: Array<{
        id: string;
        name?: string;
        date?: string;
        prompt?: string;
        delete?: boolean;
      }>;
    }>;
  }): Promise<void>;

  downloadFile(args: {
    file_id: number;
  }): Promise<{ content: Buffer; filename: string; mime_type: string }>;

  /**
   * Cheap auth-health probe: returns the authenticated user + team for the
   * API key used by this client. Useful for /ace:doctor and for confirming
   * the right team-scoped read-only `UserAPIKey` was minted before running
   * the verifier. Backed by OCS v2 `/api/v2/me/` (PR #3648). Optional
   * `team_slug` picks a non-default registered token (see `inspectChatbot`
   * for the multi-team contract).
   */
  getMe(args?: { team_slug?: string }): Promise<Me>;
}
