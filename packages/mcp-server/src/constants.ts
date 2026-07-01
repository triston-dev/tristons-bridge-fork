/**
 * Shared constants for the MCP server.
 *
 * The Foundry-side bridge module registers its query handlers under a single namespace prefix
 * (`CONFIG.queries['<prefix>.<method>']`). The server addresses those handlers by the same
 * fully-qualified string. Centralizing the prefix here means a future module-id rename is a
 * one-line change instead of a sweep across every tool file.
 *
 * Keep this in sync with the Foundry module's `MODULE_ID` (packages/foundry-module/src/constants.ts).
 */
export const MODULE_QUERY_PREFIX = 'foundry-mcp-bridge';

/**
 * Build a fully-qualified Foundry query method name, e.g. fq('startCombat')
 * -> 'foundry-mcp-bridge.startCombat'.
 */
export function fq(method: string): string {
  return `${MODULE_QUERY_PREFIX}.${method}`;
}
