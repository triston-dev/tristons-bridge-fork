import { z } from 'zod';
import { FoundryClient } from '../foundry-client.js';
import { Logger } from '../logger.js';
import { ErrorHandler } from '../utils/error-handler.js';
import { fq } from '../constants.js';

export interface CharacterActionsToolsOptions {
  foundryClient: FoundryClient;
  logger: Logger;
}

/**
 * Character actions (rolls, rest, currency, XP, item transfer, duplication). GM-gated on the
 * Foundry side. These are shaped around dnd5e/sw5e data paths and roll APIs.
 */
export class CharacterActionsTools {
  private foundryClient: FoundryClient;
  private logger: Logger;
  private errorHandler: ErrorHandler;

  constructor({ foundryClient, logger }: CharacterActionsToolsOptions) {
    this.foundryClient = foundryClient;
    this.logger = logger.child({ component: 'CharacterActionsTools' });
    this.errorHandler = new ErrorHandler(this.logger);
  }

  getToolDefinitions() {
    return [
      {
        name: 'roll-check',
        description:
          "Make an actor roll and post it to chat: an ability check, saving throw, skill, tool, death save, or initiative. Target via actorId or tokenId. `key` is the ability/skill/tool id (e.g. 'dex', 'ath', 'ste') — omit for death save / initiative. Fast-forwards (no roll dialog).",
        inputSchema: {
          type: 'object',
          properties: {
            actorId: { type: 'string', description: 'Actor to roll for.' },
            tokenId: {
              type: 'string',
              description: 'Token whose actor rolls (alternative to actorId).',
            },
            checkType: {
              type: 'string',
              enum: ['ability', 'save', 'skill', 'tool', 'death', 'initiative'],
              description: 'What to roll.',
            },
            key: {
              type: 'string',
              description:
                "Ability/skill/tool id, e.g. 'dex', 'ath', 'ste'. Omit for death/initiative.",
            },
          },
          required: ['checkType'],
        },
      },
      {
        name: 'transfer-item',
        description:
          'Move an item from one actor to another (loot handoff). Optionally transfer a partial quantity of a stack.',
        inputSchema: {
          type: 'object',
          properties: {
            fromActorId: { type: 'string', description: 'Source actor ID.' },
            itemId: { type: 'string', description: 'Item ID on the source actor.' },
            toActorId: { type: 'string', description: 'Destination actor ID.' },
            quantity: {
              type: 'number',
              description: 'How many to move (for stackable items). Defaults to the whole stack.',
            },
          },
          required: ['fromActorId', 'itemId', 'toActorId'],
        },
      },
      {
        name: 'modify-currency',
        description:
          "Add to, subtract from, or set an actor's currency. `currency` is the system key (dnd5e: pp/gp/ep/sp/cp; sw5e uses its credit key). `amount` is a delta unless `set` is true.",
        inputSchema: {
          type: 'object',
          properties: {
            actorId: { type: 'string', description: 'Target actor ID.' },
            tokenId: { type: 'string', description: 'Target token (alternative to actorId).' },
            currency: {
              type: 'string',
              description: 'Currency key (e.g. "gp", "cp", or the system credit key).',
            },
            amount: {
              type: 'number',
              description:
                'Delta to add (negative to subtract), or the absolute value if set=true.',
            },
            set: { type: 'boolean', description: 'If true, set to `amount` instead of adding.' },
          },
          required: ['currency', 'amount'],
        },
      },
      {
        name: 'award-xp',
        description: 'Grant (or set) experience points on one or more actors.',
        inputSchema: {
          type: 'object',
          properties: {
            actorIds: {
              type: 'array',
              items: { type: 'string' },
              description: 'Actor IDs to award XP to.',
            },
            amount: {
              type: 'number',
              description: 'XP to add (or the absolute value if set=true).',
            },
            set: { type: 'boolean', description: 'If true, set XP to `amount` instead of adding.' },
          },
          required: ['actorIds', 'amount'],
        },
      },
      {
        name: 'apply-rest',
        description:
          "Take a short or long rest for an actor (restores HP/resources/slots per the system's rest rules). Runs without the rest dialog.",
        inputSchema: {
          type: 'object',
          properties: {
            actorId: { type: 'string', description: 'Target actor ID.' },
            tokenId: { type: 'string', description: 'Target token (alternative to actorId).' },
            type: { type: 'string', enum: ['short', 'long'], description: 'Rest type.' },
          },
          required: ['type'],
        },
      },
      {
        name: 'duplicate-actor',
        description:
          "Clone an actor (with all its items/effects) one or more times — handy for variant/mook NPCs. Copies land in the source actor's folder.",
        inputSchema: {
          type: 'object',
          properties: {
            actorId: { type: 'string', description: 'Actor to duplicate.' },
            newName: {
              type: 'string',
              description: 'Base name for the copies (defaults to "<name> (Copy)").',
            },
            count: {
              type: 'number',
              description: 'How many copies (1-20, default 1). Numbered if >1.',
            },
          },
          required: ['actorId'],
        },
      },
    ];
  }

  async handleRollCheck(args: any): Promise<any> {
    const params = z
      .object({
        actorId: z.string().optional(),
        tokenId: z.string().optional(),
        checkType: z.enum(['ability', 'save', 'skill', 'tool', 'death', 'initiative']),
        key: z.string().optional(),
      })
      .parse(args);
    try {
      const result = await this.foundryClient.query(fq('rollActorCheck'), params);
      return {
        success: result.success,
        total: result.total,
        message: `🎲 ${params.checkType}${params.key ? ` (${params.key})` : ''}${result.total != null ? ` = ${result.total}` : ''}.`,
      };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'roll-check', 'actor roll');
    }
  }

  async handleTransferItem(args: any): Promise<any> {
    const params = z
      .object({
        fromActorId: z.string(),
        itemId: z.string(),
        toActorId: z.string(),
        quantity: z.number().int().positive().optional(),
      })
      .parse(args);
    try {
      const result = await this.foundryClient.query(fq('transferItem'), params);
      return {
        success: result.success,
        newItemId: result.newItemId,
        message: `🎁 Transferred ${result.quantity ?? ''} "${result.itemName ?? 'item'}".`,
      };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'transfer-item', 'item transfer');
    }
  }

  async handleModifyCurrency(args: any): Promise<any> {
    const params = z
      .object({
        actorId: z.string().optional(),
        tokenId: z.string().optional(),
        currency: z.string(),
        amount: z.number(),
        set: z.boolean().optional(),
      })
      .parse(args);
    try {
      const result = await this.foundryClient.query(fq('modifyCurrency'), params);
      return {
        success: result.success,
        message: `💰 ${result.currency}: ${result.previous} → ${result.now}.`,
      };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'modify-currency', 'currency update');
    }
  }

  async handleAwardXp(args: any): Promise<any> {
    const params = z
      .object({
        actorIds: z.array(z.string()).min(1),
        amount: z.number(),
        set: z.boolean().optional(),
      })
      .parse(args);
    try {
      const result = await this.foundryClient.query(fq('awardXp'), params);
      return {
        success: result.success,
        results: result.results,
        message: `⭐ XP updated for ${result.results?.length ?? 0} actor(s).`,
      };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'award-xp', 'xp award');
    }
  }

  async handleApplyRest(args: any): Promise<any> {
    const params = z
      .object({
        actorId: z.string().optional(),
        tokenId: z.string().optional(),
        type: z.enum(['short', 'long']),
      })
      .parse(args);
    try {
      const result = await this.foundryClient.query(fq('applyRest'), params);
      const hp = result.hp ? ` (HP ${result.hp.value}/${result.hp.max})` : '';
      return { success: result.success, message: `😴 ${params.type} rest complete${hp}.` };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'apply-rest', 'rest');
    }
  }

  async handleDuplicateActor(args: any): Promise<any> {
    const params = z
      .object({
        actorId: z.string(),
        newName: z.string().optional(),
        count: z.number().int().min(1).max(20).optional(),
      })
      .parse(args);
    try {
      const result = await this.foundryClient.query(fq('duplicateActor'), params);
      return {
        success: result.success,
        created: result.created,
        message: `👥 Created ${result.created?.length ?? 0} copy/copies.`,
      };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'duplicate-actor', 'actor duplication');
    }
  }
}
