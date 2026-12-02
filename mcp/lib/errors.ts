/**
 * The base class every ACE MCP backend error extends.
 *
 * `OcsError` (`mcp/ocs/errors.ts`) and `ConnectError` (`mcp/connect/errors.ts`)
 * were line-for-line copies of this class; both are now thin subclasses, so
 * their imports and `instanceof` checks are unchanged. `retryable` is one of the
 * typed fields the shared tool-error boundary (`mcp/lib/tool-error.ts`) carries
 * to the caller instead of letting the SDK flatten the throw to its message.
 */
export class AtomError extends Error {
  retryable = false;
  constructor(message: string) {
    super(message);
    this.name = this.constructor.name;
  }
}
