import { z } from 'zod';
import { FoundryClient } from '../foundry-client.js';
import { Logger } from '../logger.js';
import { ErrorHandler } from '../utils/error-handler.js';
import { fq } from '../constants.js';

export interface TokenPlacementToolsOptions {
  foundryClient: FoundryClient;
  logger: Logger;
}

/**
 * Place actor tokens onto a scene. GM-gated on the Foundry side. Complements the existing
 * move-token / update-token / delete-tokens tools.
 */
export class TokenPlacementTools {
  private foundryClient: FoundryClient;
  private logger: Logger;
  private errorHandler: ErrorHandler;

  constructor({ foundryClient, logger }: TokenPlacementToolsOptions) {
    this.foundryClient = foundryClient;
    this.logger = logger.child({ component: 'TokenPlacementTools' });
    this.errorHandler = new ErrorHandler(this.logger);
  }

  getToolDefinitions() {
    return [
      {
        name: 'place-token',
        description:
          'Drop one or more tokens of an actor onto a scene at a pixel position (x,y). Multiple copies are auto-arranged in a grid near the point. Defaults to the active scene and the scene center. Use list-characters / get-actor-raw for actor IDs.',
        inputSchema: {
          type: 'object',
          properties: {
            actorId: { type: 'string', description: 'Actor whose (prototype) token to place.' },
            sceneId: {
              type: 'string',
              description: 'Scene to place on. Defaults to the active scene.',
            },
            x: {
              type: 'number',
              description: 'X pixel coordinate for the (first) token. Defaults to scene center.',
            },
            y: {
              type: 'number',
              description: 'Y pixel coordinate for the (first) token. Defaults to scene center.',
            },
            count: { type: 'number', description: 'How many tokens to place (1-50, default 1).' },
            hidden: {
              type: 'boolean',
              description: 'Create the token(s) hidden from players (default false).',
            },
            name: { type: 'string', description: 'Override the token name.' },
          },
          required: ['actorId'],
        },
      },
    ];
  }

  async handlePlaceToken(args: any): Promise<any> {
    const schema = z.object({
      actorId: z.string(),
      sceneId: z.string().optional(),
      x: z.number().optional(),
      y: z.number().optional(),
      count: z.number().int().min(1).max(50).optional(),
      hidden: z.boolean().optional(),
      name: z.string().optional(),
    });
    const params = schema.parse(args);
    this.logger.info('Placing token(s)', { actorId: params.actorId, count: params.count });
    try {
      const result = await this.foundryClient.query(fq('placeToken'), params);
      return {
        success: result.success,
        sceneId: result.sceneId,
        tokenIds: result.tokenIds,
        message: `🧍 Placed ${result.tokensCreated ?? 0} token(s).`,
      };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'place-token', 'token placement');
    }
  }
}
