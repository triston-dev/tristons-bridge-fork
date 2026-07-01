import { z } from 'zod';
import { FoundryClient } from '../foundry-client.js';
import { Logger } from '../logger.js';
import { ErrorHandler } from '../utils/error-handler.js';

export interface CombatToolsOptions {
  foundryClient: FoundryClient;
  logger: Logger;
}

/**
 * Live combat / initiative tracker tools (system-agnostic: dnd5e, sw5e, etc.).
 * All mutating operations are GM-gated on the Foundry side.
 */
export class CombatTools {
  private foundryClient: FoundryClient;
  private logger: Logger;
  private errorHandler: ErrorHandler;

  constructor({ foundryClient, logger }: CombatToolsOptions) {
    this.foundryClient = foundryClient;
    this.logger = logger.child({ component: 'CombatTools' });
    this.errorHandler = new ErrorHandler(this.logger);
  }

  getToolDefinitions() {
    return [
      {
        name: 'start-combat',
        description:
          'Start a combat encounter on a scene. Creates the Combat tracker, adds combatants from the given token IDs (or every token on the scene if none are given), optionally rolls initiative, and optionally begins round 1. Use get-current-scene to find token IDs.',
        inputSchema: {
          type: 'object',
          properties: {
            sceneId: {
              type: 'string',
              description: 'Scene to run combat on. Defaults to the active scene.',
            },
            tokenIds: {
              type: 'array',
              items: { type: 'string' },
              description:
                'Token IDs to add as combatants. If omitted, all tokens on the scene are added.',
            },
            rollInitiative: {
              type: 'boolean',
              description: 'Roll initiative for all combatants after adding them (default true).',
            },
            begin: {
              type: 'boolean',
              description: 'Begin combat (advance to round 1, turn 1) immediately (default true).',
            },
          },
        },
      },
      {
        name: 'add-to-combat',
        description:
          'Add one or more tokens as combatants to an existing combat (defaults to the active combat).',
        inputSchema: {
          type: 'object',
          properties: {
            tokenIds: {
              type: 'array',
              items: { type: 'string' },
              description: 'Token IDs to add as combatants',
            },
            combatId: {
              type: 'string',
              description: 'Combat to add to. Defaults to the active combat.',
            },
            rollInitiative: {
              type: 'boolean',
              description: 'Roll initiative for the added combatants (default true).',
            },
          },
          required: ['tokenIds'],
        },
      },
      {
        name: 'roll-initiative',
        description:
          'Roll initiative for combatants in a combat. Rolls for all combatants unless specific combatant IDs are given.',
        inputSchema: {
          type: 'object',
          properties: {
            combatId: {
              type: 'string',
              description: 'Combat to roll for. Defaults to the active combat.',
            },
            combatantIds: {
              type: 'array',
              items: { type: 'string' },
              description:
                'Specific combatant IDs to roll for. If omitted, rolls for all that lack initiative.',
            },
          },
        },
      },
      {
        name: 'advance-combat',
        description: 'Advance or rewind the combat tracker by a turn or a round.',
        inputSchema: {
          type: 'object',
          properties: {
            mode: {
              type: 'string',
              enum: ['nextTurn', 'previousTurn', 'nextRound', 'previousRound'],
              description: 'Direction to move the tracker',
            },
            combatId: {
              type: 'string',
              description: 'Combat to advance. Defaults to the active combat.',
            },
          },
          required: ['mode'],
        },
      },
      {
        name: 'end-combat',
        description:
          'End a combat encounter, removing the transient Combat tracker (does not delete any actors, tokens, or campaign content). Defaults to the active combat.',
        inputSchema: {
          type: 'object',
          properties: {
            combatId: {
              type: 'string',
              description: 'Combat to end. Defaults to the active combat.',
            },
          },
        },
      },
      {
        name: 'get-combat-status',
        description:
          "Get the current combat state: round, turn, the active combatant, and the ordered initiative list with each combatant's HP.",
        inputSchema: {
          type: 'object',
          properties: {
            combatId: {
              type: 'string',
              description: 'Combat to inspect. Defaults to the active combat.',
            },
          },
        },
      },
    ];
  }

  async handleStartCombat(args: any): Promise<any> {
    const schema = z.object({
      sceneId: z.string().optional(),
      tokenIds: z.array(z.string()).optional(),
      rollInitiative: z.boolean().optional(),
      begin: z.boolean().optional(),
    });
    const params = schema.parse(args);
    this.logger.info('Starting combat', {
      sceneId: params.sceneId,
      tokens: params.tokenIds?.length,
    });
    try {
      const result = await this.foundryClient.query('foundry-mcp-bridge.startCombat', params);
      return {
        success: result.success,
        combat: result.combat,
        message: `⚔️ Combat started — round ${result.combat?.round ?? 1}, ${result.combat?.combatantCount ?? 0} combatant(s).`,
      };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'start-combat', 'combat start');
    }
  }

  async handleAddToCombat(args: any): Promise<any> {
    const schema = z.object({
      tokenIds: z.array(z.string()).min(1, 'At least one tokenId is required'),
      combatId: z.string().optional(),
      rollInitiative: z.boolean().optional(),
    });
    const params = schema.parse(args);
    this.logger.info('Adding to combat', { tokens: params.tokenIds.length });
    try {
      const result = await this.foundryClient.query('foundry-mcp-bridge.addToCombat', params);
      return {
        success: result.success,
        combat: result.combat,
        message: `➕ Added ${result.added ?? 0} combatant(s).`,
      };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'add-to-combat', 'combat update');
    }
  }

  async handleRollInitiative(args: any): Promise<any> {
    const schema = z.object({
      combatId: z.string().optional(),
      combatantIds: z.array(z.string()).optional(),
    });
    const params = schema.parse(args);
    this.logger.info('Rolling initiative', { combatId: params.combatId });
    try {
      const result = await this.foundryClient.query('foundry-mcp-bridge.rollInitiative', params);
      return {
        success: result.success,
        combat: result.combat,
        message: `🎲 Initiative rolled for ${result.rolled ?? 0} combatant(s).`,
      };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'roll-initiative', 'initiative roll');
    }
  }

  async handleAdvanceCombat(args: any): Promise<any> {
    const schema = z.object({
      mode: z.enum(['nextTurn', 'previousTurn', 'nextRound', 'previousRound']),
      combatId: z.string().optional(),
    });
    const params = schema.parse(args);
    this.logger.info('Advancing combat', { mode: params.mode });
    try {
      const result = await this.foundryClient.query('foundry-mcp-bridge.advanceCombat', params);
      return {
        success: result.success,
        combat: result.combat,
        message: `⏭️ Now round ${result.combat?.round}, turn ${(result.combat?.turn ?? 0) + 1} — ${result.combat?.current?.name ?? 'n/a'}.`,
      };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'advance-combat', 'combat advance');
    }
  }

  async handleEndCombat(args: any): Promise<any> {
    const schema = z.object({ combatId: z.string().optional() });
    const params = schema.parse(args);
    this.logger.info('Ending combat', { combatId: params.combatId });
    try {
      const result = await this.foundryClient.query('foundry-mcp-bridge.endCombat', params);
      return { success: result.success, message: '🏁 Combat ended.' };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'end-combat', 'combat end');
    }
  }

  async handleGetCombatStatus(args: any): Promise<any> {
    const schema = z.object({ combatId: z.string().optional() });
    const params = schema.parse(args);
    try {
      const result = await this.foundryClient.query('foundry-mcp-bridge.getCombatStatus', params);
      return { success: true, combat: result };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'get-combat-status', 'combat read');
    }
  }
}
