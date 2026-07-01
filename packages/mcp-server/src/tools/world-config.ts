import { z } from 'zod';
import { FoundryClient } from '../foundry-client.js';
import { Logger } from '../logger.js';
import { ErrorHandler } from '../utils/error-handler.js';
import { fq } from '../constants.js';

export interface WorldConfigToolsOptions {
  foundryClient: FoundryClient;
  logger: Logger;
}

/**
 * READ-ONLY world/system/module/settings inspection. This tool never writes a setting or
 * mutates world configuration — it exists purely so the GM can ask about the world's setup.
 */
export class WorldConfigTools {
  private foundryClient: FoundryClient;
  private logger: Logger;
  private errorHandler: ErrorHandler;

  constructor({ foundryClient, logger }: WorldConfigToolsOptions) {
    this.foundryClient = foundryClient;
    this.logger = logger.child({ component: 'WorldConfigTools' });
    this.errorHandler = new ErrorHandler(this.logger);
  }

  getToolDefinitions() {
    return [
      {
        name: 'get-world-config',
        description:
          'READ-ONLY: report the active game system, core/system versions, the world id/title, and the list of enabled modules. Optionally include registered setting values (all namespaces via a filter, or user-facing settings). This tool cannot change any setting.',
        inputSchema: {
          type: 'object',
          properties: {
            includeSettings: {
              type: 'boolean',
              description:
                'Also include user-facing (config) setting values across all namespaces.',
            },
            namespace: {
              type: 'string',
              description:
                'Restrict returned settings to a single namespace (e.g. "core", "dnd5e", "foundry-mcp-bridge"). Returns all keys in that namespace.',
            },
          },
        },
      },
    ];
  }

  async handleGetWorldConfig(args: any): Promise<any> {
    const schema = z.object({
      includeSettings: z.boolean().optional(),
      namespace: z.string().optional(),
    });
    const params = schema.parse(args ?? {});
    try {
      const result = await this.foundryClient.query(fq('getWorldConfig'), params);
      return { success: true, config: result };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'get-world-config', 'world config read');
    }
  }
}
