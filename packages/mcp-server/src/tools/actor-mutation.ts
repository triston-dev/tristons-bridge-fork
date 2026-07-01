import { z } from 'zod';
import { FoundryClient } from '../foundry-client.js';
import { Logger } from '../logger.js';
import { ErrorHandler } from '../utils/error-handler.js';

export interface ActorMutationToolsOptions {
  foundryClient: FoundryClient;
  logger: Logger;
}

/**
 * Post-creation actor & item mutation (dnd5e / sw5e): edit actor fields, apply
 * damage/healing, give items, edit items. GM-gated on the Foundry side. Additive /
 * editing only — does not delete actors or items.
 */
export class ActorMutationTools {
  private foundryClient: FoundryClient;
  private logger: Logger;
  private errorHandler: ErrorHandler;

  constructor({ foundryClient, logger }: ActorMutationToolsOptions) {
    this.foundryClient = foundryClient;
    this.logger = logger.child({ component: 'ActorMutationTools' });
    this.errorHandler = new ErrorHandler(this.logger);
  }

  getToolDefinitions() {
    return [
      {
        name: 'update-actor',
        description:
          'Update fields on an existing actor (dnd5e/sw5e): rename, set HP, set ability scores, set biography, or apply an arbitrary system data patch. Use get-actor-raw first if you need to see the exact data paths.',
        inputSchema: {
          type: 'object',
          properties: {
            actorId: { type: 'string', description: 'ID of the actor to update' },
            name: { type: 'string', description: 'New actor name' },
            hp: {
              type: 'object',
              description: 'Hit point fields to set',
              properties: {
                value: { type: 'number', description: 'Current HP' },
                max: { type: 'number', description: 'Max HP' },
                temp: { type: 'number', description: 'Temporary HP' },
              },
            },
            abilities: {
              type: 'object',
              description:
                'Ability scores to set, e.g. { "str": 16, "dex": 14 }. Keys: str,dex,con,int,wis,cha.',
            },
            biography: { type: 'string', description: 'Biography / public notes (HTML allowed)' },
            systemUpdates: {
              type: 'object',
              description:
                'Advanced: an object of dot-path → value applied directly to the actor (e.g. {"system.attributes.ac.flat": 15}). Merged after the convenience fields above.',
            },
          },
          required: ['actorId'],
        },
      },
      {
        name: 'apply-damage',
        description:
          'Apply damage to an actor, reducing temporary HP first then current HP (clamped at 0). Identify the target by actorId or tokenId.',
        inputSchema: {
          type: 'object',
          properties: {
            actorId: { type: 'string', description: 'Actor ID (or use tokenId)' },
            tokenId: {
              type: 'string',
              description: 'Token ID on the active scene (or use actorId)',
            },
            amount: { type: 'number', description: 'Damage amount (positive number)', minimum: 0 },
          },
          required: ['amount'],
        },
      },
      {
        name: 'apply-healing',
        description:
          'Heal an actor, increasing current HP up to its maximum. Identify by actorId or tokenId.',
        inputSchema: {
          type: 'object',
          properties: {
            actorId: { type: 'string', description: 'Actor ID (or use tokenId)' },
            tokenId: {
              type: 'string',
              description: 'Token ID on the active scene (or use actorId)',
            },
            amount: { type: 'number', description: 'Healing amount (positive number)', minimum: 0 },
          },
          required: ['amount'],
        },
      },
      {
        name: 'add-item-to-actor',
        description:
          'Give an item to an actor. Either provide a compendium source (packId + entryId, e.g. a weapon or piece of gear) or inline item data. Use search-compendium to find packId/entryId.',
        inputSchema: {
          type: 'object',
          properties: {
            actorId: { type: 'string', description: 'ID of the actor to receive the item' },
            packId: { type: 'string', description: 'Compendium pack ID (with entryId)' },
            entryId: { type: 'string', description: 'Compendium entry ID (with packId)' },
            item: {
              type: 'object',
              description:
                'Inline item data (alternative to packId/entryId). Must include at least name and type.',
            },
            quantity: {
              type: 'number',
              description: 'Quantity to set on the created item (optional)',
              minimum: 1,
            },
          },
          required: ['actorId'],
        },
      },
      {
        name: 'update-item',
        description:
          'Update an item. For an item owned by an actor, give actorId + itemId. For a world item, give itemId only. Common updates: quantity, equipped, price, system.* fields.',
        inputSchema: {
          type: 'object',
          properties: {
            itemId: { type: 'string', description: 'ID of the item to update' },
            actorId: {
              type: 'string',
              description: 'Owner actor ID, if the item is on an actor (omit for world items)',
            },
            name: { type: 'string' },
            updates: {
              type: 'object',
              description:
                'Object of dot-path → value applied to the item (e.g. {"system.quantity": 3, "system.equipped": true}).',
            },
          },
          required: ['itemId'],
        },
      },
    ];
  }

  async handleUpdateActor(args: any): Promise<any> {
    const schema = z.object({
      actorId: z.string().min(1, 'actorId is required'),
      name: z.string().optional(),
      hp: z
        .object({
          value: z.number().optional(),
          max: z.number().optional(),
          temp: z.number().optional(),
        })
        .optional(),
      abilities: z.record(z.number()).optional(),
      biography: z.string().optional(),
      systemUpdates: z.record(z.any()).optional(),
    });
    const params = schema.parse(args);
    this.logger.info('Updating actor', { actorId: params.actorId });
    try {
      const result = await this.foundryClient.query('foundry-mcp-bridge.updateActor', params);
      return {
        success: result.success,
        actor: result.actor,
        message: `✅ Updated "${result.actor?.name}".`,
      };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'update-actor', 'actor update');
    }
  }

  async handleApplyDamage(args: any): Promise<any> {
    const schema = z.object({
      actorId: z.string().optional(),
      tokenId: z.string().optional(),
      amount: z.number().min(0),
    });
    const params = schema.parse(args);
    this.logger.info('Applying damage', { amount: params.amount });
    try {
      const result = await this.foundryClient.query('foundry-mcp-bridge.applyDamage', params);
      return {
        success: result.success,
        actor: result.actor,
        message: `💥 ${result.actor?.name}: ${result.hp?.previous} → ${result.hp?.value}/${result.hp?.max} HP (-${params.amount}).`,
      };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'apply-damage', 'damage application');
    }
  }

  async handleApplyHealing(args: any): Promise<any> {
    const schema = z.object({
      actorId: z.string().optional(),
      tokenId: z.string().optional(),
      amount: z.number().min(0),
    });
    const params = schema.parse(args);
    this.logger.info('Applying healing', { amount: params.amount });
    try {
      const result = await this.foundryClient.query('foundry-mcp-bridge.applyHealing', params);
      return {
        success: result.success,
        actor: result.actor,
        message: `💚 ${result.actor?.name}: ${result.hp?.previous} → ${result.hp?.value}/${result.hp?.max} HP (+${params.amount}).`,
      };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'apply-healing', 'healing application');
    }
  }

  async handleAddItemToActor(args: any): Promise<any> {
    const schema = z
      .object({
        actorId: z.string().min(1, 'actorId is required'),
        packId: z.string().optional(),
        entryId: z.string().optional(),
        item: z.record(z.any()).optional(),
        quantity: z.number().min(1).optional(),
      })
      .refine(d => (d.packId && d.entryId) || d.item, {
        message: 'Provide either packId + entryId, or inline item data.',
      });
    const params = schema.parse(args);
    this.logger.info('Adding item to actor', { actorId: params.actorId });
    try {
      const result = await this.foundryClient.query('foundry-mcp-bridge.addItemToActor', params);
      return {
        success: result.success,
        item: result.item,
        message: `🎁 Added "${result.item?.name}" to ${result.actor?.name}.`,
      };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'add-item-to-actor', 'item grant');
    }
  }

  async handleUpdateItem(args: any): Promise<any> {
    const schema = z.object({
      itemId: z.string().min(1, 'itemId is required'),
      actorId: z.string().optional(),
      name: z.string().optional(),
      updates: z.record(z.any()).optional(),
    });
    const params = schema.parse(args);
    this.logger.info('Updating item', { itemId: params.itemId, actorId: params.actorId });
    try {
      const result = await this.foundryClient.query('foundry-mcp-bridge.updateItem', params);
      return {
        success: result.success,
        item: result.item,
        message: `✅ Updated item "${result.item?.name}".`,
      };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'update-item', 'item update');
    }
  }
}
