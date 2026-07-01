import { z } from 'zod';
import { FoundryClient } from '../foundry-client.js';
import { Logger } from '../logger.js';
import { ErrorHandler } from '../utils/error-handler.js';
import { fq } from '../constants.js';

export interface ActiveEffectsToolsOptions {
  foundryClient: FoundryClient;
  logger: Logger;
}

/**
 * Active Effect (buff/debuff/condition) management on actors or tokens. GM-gated on the
 * Foundry side. System-agnostic — `changes[].key` targets whatever system data path you specify.
 */
export class ActiveEffectsTools {
  private foundryClient: FoundryClient;
  private logger: Logger;
  private errorHandler: ErrorHandler;

  constructor({ foundryClient, logger }: ActiveEffectsToolsOptions) {
    this.foundryClient = foundryClient;
    this.logger = logger.child({ component: 'ActiveEffectsTools' });
    this.errorHandler = new ErrorHandler(this.logger);
  }

  getToolDefinitions() {
    return [
      {
        name: 'apply-active-effect',
        description:
          'Apply an Active Effect (buff/debuff/condition) to an actor or a token\'s actor. Supports data-path changes (e.g. key "system.attributes.ac.bonus", mode 2=ADD, value "2"), an optional duration, an icon, and an optional core status id (e.g. "prone", "poisoned"). Target via actorId or tokenId.',
        inputSchema: {
          type: 'object',
          properties: {
            actorId: { type: 'string', description: 'Target actor ID.' },
            tokenId: {
              type: 'string',
              description: 'Target token ID on the active scene (alternative to actorId).',
            },
            name: { type: 'string', description: 'Effect name.' },
            icon: { type: 'string', description: 'Icon path (default icons/svg/aura.svg).' },
            changes: {
              type: 'array',
              description:
                'Effect changes. Each: { key, mode (0-5, default 2=ADD), value, priority? }.',
              items: {
                type: 'object',
                properties: {
                  key: { type: 'string' },
                  mode: { type: 'number' },
                  value: { type: ['string', 'number'] },
                  priority: { type: 'number' },
                },
                required: ['key', 'value'],
              },
            },
            seconds: { type: 'number', description: 'Duration in seconds.' },
            rounds: { type: 'number', description: 'Duration in combat rounds.' },
            turns: { type: 'number', description: 'Duration in combat turns.' },
            disabled: {
              type: 'boolean',
              description: 'Create the effect disabled (default false).',
            },
            description: { type: 'string', description: 'Effect description.' },
            statusId: {
              type: 'string',
              description: 'Core status/condition id to tag (e.g. "prone").',
            },
          },
          required: ['name'],
        },
      },
      {
        name: 'remove-active-effect',
        description: 'Remove an Active Effect from an actor/token by effect ID or by name.',
        inputSchema: {
          type: 'object',
          properties: {
            actorId: { type: 'string', description: 'Target actor ID.' },
            tokenId: { type: 'string', description: 'Target token ID (alternative to actorId).' },
            effectId: { type: 'string', description: 'Effect ID to remove.' },
            name: {
              type: 'string',
              description: 'Effect name to remove (used if effectId is omitted).',
            },
          },
        },
      },
      {
        name: 'list-active-effects',
        description:
          'List the Active Effects on an actor or token: id, name, disabled state, duration, and changes.',
        inputSchema: {
          type: 'object',
          properties: {
            actorId: { type: 'string', description: 'Target actor ID.' },
            tokenId: { type: 'string', description: 'Target token ID (alternative to actorId).' },
          },
        },
      },
    ];
  }

  async handleApplyActiveEffect(args: any): Promise<any> {
    const schema = z.object({
      actorId: z.string().optional(),
      tokenId: z.string().optional(),
      name: z.string(),
      icon: z.string().optional(),
      changes: z
        .array(
          z.object({
            key: z.string(),
            mode: z.number().optional(),
            value: z.union([z.string(), z.number()]),
            priority: z.number().optional(),
          })
        )
        .optional(),
      seconds: z.number().optional(),
      rounds: z.number().optional(),
      turns: z.number().optional(),
      disabled: z.boolean().optional(),
      description: z.string().optional(),
      statusId: z.string().optional(),
    });
    const params = schema.parse(args);
    try {
      const result = await this.foundryClient.query(fq('applyActiveEffect'), params);
      return {
        success: result.success,
        effectId: result.effectId,
        message: `✨ Applied effect "${params.name}".`,
      };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'apply-active-effect', 'effect apply');
    }
  }

  async handleRemoveActiveEffect(args: any): Promise<any> {
    const schema = z.object({
      actorId: z.string().optional(),
      tokenId: z.string().optional(),
      effectId: z.string().optional(),
      name: z.string().optional(),
    });
    const params = schema.parse(args);
    try {
      const result = await this.foundryClient.query(fq('removeActiveEffect'), params);
      return {
        success: result.success,
        removedEffectId: result.removedEffectId,
        message: '🧹 Effect removed.',
      };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'remove-active-effect', 'effect remove');
    }
  }

  async handleListActiveEffects(args: any): Promise<any> {
    const schema = z.object({ actorId: z.string().optional(), tokenId: z.string().optional() });
    const params = schema.parse(args);
    try {
      const result = await this.foundryClient.query(fq('listActiveEffects'), params);
      return { success: true, ...result };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'list-active-effects', 'effect read');
    }
  }
}
