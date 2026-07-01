import { z } from 'zod';
import { FoundryClient } from '../foundry-client.js';
import { Logger } from '../logger.js';
import { ErrorHandler } from '../utils/error-handler.js';
import { fq } from '../constants.js';

export interface MacroToolsOptions {
  foundryClient: FoundryClient;
  logger: Logger;
}

/**
 * Macro tools. Listing and creating macros are ordinary GM-gated operations. `execute-macro`
 * runs arbitrary code and is ADDITIONALLY gated behind the module's `allowMacroExecution`
 * setting (OFF by default) on the Foundry side.
 */
export class MacroTools {
  private foundryClient: FoundryClient;
  private logger: Logger;
  private errorHandler: ErrorHandler;

  constructor({ foundryClient, logger }: MacroToolsOptions) {
    this.foundryClient = foundryClient;
    this.logger = logger.child({ component: 'MacroTools' });
    this.errorHandler = new ErrorHandler(this.logger);
  }

  getToolDefinitions() {
    return [
      {
        name: 'list-macros',
        description:
          'List world macros (id, name, type, folder). Optionally filter by type (script or chat).',
        inputSchema: {
          type: 'object',
          properties: {
            type: {
              type: 'string',
              enum: ['script', 'chat'],
              description: 'Filter by macro type.',
            },
          },
        },
      },
      {
        name: 'create-macro',
        description: 'Create a world macro (script or chat). Does not execute it.',
        inputSchema: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'Macro name.' },
            command: {
              type: 'string',
              description: 'The macro body: JS for script macros, or chat text for chat macros.',
            },
            type: {
              type: 'string',
              enum: ['script', 'chat'],
              description: 'Macro type (default script).',
            },
            img: { type: 'string', description: 'Icon image path.' },
            folderName: { type: 'string', description: 'Folder to file the macro under.' },
          },
          required: ['name', 'command'],
        },
      },
      {
        name: 'execute-macro',
        description:
          'Execute an existing world macro by id or name. NOTE: this runs arbitrary code and is disabled unless the GM has enabled "Allow Macro Execution" in the Foundry MCP Bridge module settings.',
        inputSchema: {
          type: 'object',
          properties: {
            macroId: { type: 'string', description: 'Macro ID to execute.' },
            macroName: { type: 'string', description: 'Macro name to execute (if id omitted).' },
          },
        },
      },
    ];
  }

  async handleListMacros(args: any): Promise<any> {
    const params = z.object({ type: z.enum(['script', 'chat']).optional() }).parse(args ?? {});
    try {
      const result = await this.foundryClient.query(fq('listMacros'), params);
      return { success: true, macros: result };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'list-macros', 'macro read');
    }
  }

  async handleCreateMacro(args: any): Promise<any> {
    const params = z
      .object({
        name: z.string(),
        command: z.string(),
        type: z.enum(['script', 'chat']).optional(),
        img: z.string().optional(),
        folderName: z.string().optional(),
      })
      .parse(args);
    try {
      const result = await this.foundryClient.query(fq('createMacro'), params);
      return {
        success: result.success,
        id: result.id,
        message: `📜 Created ${result.type} macro "${result.name}".`,
      };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'create-macro', 'macro create');
    }
  }

  async handleExecuteMacro(args: any): Promise<any> {
    const params = z
      .object({
        macroId: z.string().optional(),
        macroName: z.string().optional(),
      })
      .refine(v => !!v.macroId || !!v.macroName, { message: 'Provide macroId or macroName.' })
      .parse(args);
    try {
      const result = await this.foundryClient.query(fq('executeMacro'), params);
      if (result && result.success === false) return result; // e.g. execution disabled by setting
      return {
        success: true,
        macroId: result.macroId,
        result: result.result,
        message: `▶️ Executed macro "${result.name}".`,
      };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'execute-macro', 'macro execute');
    }
  }
}
