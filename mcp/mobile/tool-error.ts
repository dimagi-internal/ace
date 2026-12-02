/**
 * ace-mobile's names for the shared tool-error boundary (dimagi-internal/ace#2223).
 *
 * The guard was born here and now lives in `mcp/lib/tool-error.ts`, installed
 * on all five ACE stdio servers. This module keeps the mobile-facing names so
 * `mcp/mobile-server.ts` (whose catch sites must route through
 * `serializeMobileToolError`, see `test/mcp/mobile/tool-error-remediation.test.ts`)
 * and its tests keep importing from the same place.
 */
export {
  serializeToolError as serializeMobileToolError,
  guardToolHandler,
  installToolErrorGuard,
  type GuardableServer,
  type ToolErrorResult,
} from '../lib/tool-error.js';
