import { z } from 'zod';
import { FoundryClient } from '../foundry-client.js';
import { Logger } from '../logger.js';
import { ErrorHandler } from '../utils/error-handler.js';

export interface RollTableToolsOptions {
  foundryClient: FoundryClient;
  logger: Logger;
}

/**
 * Rollable table (RollTable) tools: build loot/encounter tables, roll on them,
 * inspect and extend them. GM-gated on the Foundry side.
 */
export class RollTableTools {
  private foundryClient: FoundryClient;
  private logger: Logger;
  private errorHandler: ErrorHandler;

  constructor({ foundryClient, logger }: RollTableToolsOptions) {
    this.foundryClient = foundryClient;
    this.logger = logger.child({ component: 'RollTableTools' });
    this.errorHandler = new ErrorHandler(this.logger);
  }

  getToolDefinitions() {
    return [
      {
        name: 'create-rolltable',
        description:
          'Create a rollable table (e.g. a loot or random-encounter table). Each result is either text or a link to a document (via documentUuid, e.g. "Actor.abc" or "Compendium.pack.id"). Provide explicit range [low,high] per result, OR give weights and omit ranges to auto-distribute across the formula.',
        inputSchema: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'Table name' },
            description: { type: 'string', description: 'Table description (optional)' },
            formula: {
              type: 'string',
              description: 'Roll formula, e.g. "1d100" or "1d6". Default "1d{N}" sized to results.',
            },
            folderName: { type: 'string', description: 'RollTable folder (created if missing)' },
            replacement: { type: 'boolean', description: 'Draw with replacement (default true)' },
            displayRoll: {
              type: 'boolean',
              description: 'Show the roll when drawing (default true)',
            },
            results: {
              type: 'array',
              description: 'Table entries',
              items: {
                type: 'object',
                properties: {
                  text: { type: 'string', description: 'Result text (for a text result)' },
                  documentUuid: {
                    type: 'string',
                    description:
                      'UUID of a linked document instead of/with text, e.g. "Actor.abcd" or "Compendium.dnd5e.items.xyz"',
                  },
                  img: { type: 'string', description: 'Optional icon path' },
                  range: {
                    type: 'array',
                    items: { type: 'number' },
                    description:
                      '[low, high] inclusive range on the formula (optional if using weight)',
                  },
                  weight: {
                    type: 'number',
                    description:
                      'Relative weight (used to auto-build ranges when range is omitted)',
                    minimum: 1,
                  },
                },
              },
            },
          },
          required: ['name', 'results'],
        },
      },
      {
        name: 'roll-table',
        description:
          'Roll on a rollable table by ID or name and return the drawn result(s). Optionally post the draw to chat.',
        inputSchema: {
          type: 'object',
          properties: {
            tableId: { type: 'string', description: 'RollTable ID (or use name)' },
            name: { type: 'string', description: 'RollTable name (or use tableId)' },
            toChat: { type: 'boolean', description: 'Post the draw to chat (default false)' },
          },
        },
      },
      {
        name: 'list-rolltables',
        description:
          'List all rollable tables in the world (id, name, formula, result count, folder).',
        inputSchema: { type: 'object', properties: {} },
      },
      {
        name: 'get-rolltable',
        description:
          'Get the full contents of a rollable table (all results with ranges) by ID or name.',
        inputSchema: {
          type: 'object',
          properties: {
            tableId: { type: 'string', description: 'RollTable ID (or use name)' },
            name: { type: 'string', description: 'RollTable name (or use tableId)' },
          },
        },
      },
      {
        name: 'update-rolltable',
        description:
          'Update a rollable table: rename, change its formula, and/or append new results (additive — existing results are kept).',
        inputSchema: {
          type: 'object',
          properties: {
            tableId: { type: 'string', description: 'ID of the table to update' },
            name: { type: 'string', description: 'New name (optional)' },
            formula: { type: 'string', description: 'New formula (optional)' },
            addResults: {
              type: 'array',
              description: 'Results to append (same shape as create-rolltable results)',
              items: {
                type: 'object',
                properties: {
                  text: { type: 'string' },
                  documentUuid: { type: 'string' },
                  img: { type: 'string' },
                  range: { type: 'array', items: { type: 'number' } },
                  weight: { type: 'number', minimum: 1 },
                },
              },
            },
          },
          required: ['tableId'],
        },
      },
    ];
  }

  async handleCreateRollTable(args: any): Promise<any> {
    const resultSchema = z.object({
      text: z.string().optional(),
      documentUuid: z.string().optional(),
      img: z.string().optional(),
      range: z.array(z.number()).length(2).optional(),
      weight: z.number().min(1).optional(),
    });
    const schema = z.object({
      name: z.string().min(1, 'name is required'),
      description: z.string().optional(),
      formula: z.string().optional(),
      folderName: z.string().optional(),
      replacement: z.boolean().optional(),
      displayRoll: z.boolean().optional(),
      results: z.array(resultSchema).min(1, 'at least one result is required'),
    });
    const params = schema.parse(args);
    this.logger.info('Creating rolltable', { name: params.name, results: params.results.length });
    try {
      const result = await this.foundryClient.query('foundry-mcp-bridge.createRollTable', params);
      return {
        success: result.success,
        table: result.table,
        message: `🎲 Created table "${result.table?.name}" with ${result.table?.resultCount ?? 0} result(s), formula ${result.table?.formula}.`,
      };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'create-rolltable', 'rolltable creation');
    }
  }

  async handleRollTable(args: any): Promise<any> {
    const schema = z.object({
      tableId: z.string().optional(),
      name: z.string().optional(),
      toChat: z.boolean().optional(),
    });
    const params = schema.parse(args);
    this.logger.info('Rolling table', { tableId: params.tableId, name: params.name });
    try {
      const result = await this.foundryClient.query('foundry-mcp-bridge.rollTable', params);
      const drawn = (result.results || []).map((r: any) => r.text || r.documentName).join(', ');
      return {
        success: true,
        roll: result.roll,
        results: result.results,
        message: `🎲 ${result.tableName} rolled ${result.roll}: ${drawn}`,
      };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'roll-table', 'table roll');
    }
  }

  async handleListRollTables(args: any): Promise<any> {
    try {
      const result = await this.foundryClient.query('foundry-mcp-bridge.listRollTables', {});
      return {
        success: true,
        tables: result.tables,
        message: `📋 ${result.tables?.length ?? 0} table(s).`,
      };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'list-rolltables', 'rolltable list');
    }
  }

  async handleGetRollTable(args: any): Promise<any> {
    const schema = z.object({ tableId: z.string().optional(), name: z.string().optional() });
    const params = schema.parse(args);
    try {
      const result = await this.foundryClient.query('foundry-mcp-bridge.getRollTable', params);
      return { success: true, table: result };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'get-rolltable', 'rolltable read');
    }
  }

  async handleUpdateRollTable(args: any): Promise<any> {
    const resultSchema = z.object({
      text: z.string().optional(),
      documentUuid: z.string().optional(),
      img: z.string().optional(),
      range: z.array(z.number()).length(2).optional(),
      weight: z.number().min(1).optional(),
    });
    const schema = z.object({
      tableId: z.string().min(1, 'tableId is required'),
      name: z.string().optional(),
      formula: z.string().optional(),
      addResults: z.array(resultSchema).optional(),
    });
    const params = schema.parse(args);
    this.logger.info('Updating rolltable', { tableId: params.tableId });
    try {
      const result = await this.foundryClient.query('foundry-mcp-bridge.updateRollTable', params);
      return {
        success: result.success,
        table: result.table,
        message: `🎲 Updated table "${result.table?.name}" (now ${result.table?.resultCount ?? 0} result(s)).`,
      };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'update-rolltable', 'rolltable update');
    }
  }
}
