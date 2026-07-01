import { z } from 'zod';
import { FoundryClient } from '../foundry-client.js';
import { Logger } from '../logger.js';
import { ErrorHandler } from '../utils/error-handler.js';
import { fq } from '../constants.js';

export interface ChatToolsOptions {
  foundryClient: FoundryClient;
  logger: Logger;
}

/**
 * Chat & player-communication tools. Posting messages is GM-gated on the Foundry side.
 */
export class ChatTools {
  private foundryClient: FoundryClient;
  private logger: Logger;
  private errorHandler: ErrorHandler;

  constructor({ foundryClient, logger }: ChatToolsOptions) {
    this.foundryClient = foundryClient;
    this.logger = logger.child({ component: 'ChatTools' });
    this.errorHandler = new ErrorHandler(this.logger);
  }

  getToolDefinitions() {
    return [
      {
        name: 'send-chat-message',
        description:
          'Post a message to the Foundry chat log. Supports in-character/out-of-character/emote styles, an optional speaking actor, private whispers to specific users or player names, and an optional inline dice roll. Provide content, rollFormula, or both.',
        inputSchema: {
          type: 'object',
          properties: {
            content: { type: 'string', description: 'Message text or HTML to post.' },
            style: {
              type: 'string',
              enum: ['ic', 'ooc', 'emote'],
              description:
                'Message style: ic (in-character), ooc (out-of-character), emote. Defaults to a plain message.',
            },
            speakerActorId: {
              type: 'string',
              description: 'Actor ID to attribute the message to (the speaker).',
            },
            whisperToUserIds: {
              type: 'array',
              items: { type: 'string' },
              description: 'User IDs to whisper to. Omit for a public message.',
            },
            whisperToPlayerNames: {
              type: 'array',
              items: { type: 'string' },
              description: 'Player/user names to whisper to (resolved to user IDs).',
            },
            rollFormula: {
              type: 'string',
              description:
                'Optional dice formula (e.g. "1d20+5") evaluated and posted with the message.',
            },
          },
        },
      },
      {
        name: 'list-users',
        description:
          'List all Foundry users: name, GM status, online/offline, role, and their assigned character (if any).',
        inputSchema: { type: 'object', properties: {} },
      },
    ];
  }

  async handleSendChatMessage(args: any): Promise<any> {
    const schema = z
      .object({
        content: z.string().optional(),
        style: z.enum(['ic', 'ooc', 'emote']).optional(),
        speakerActorId: z.string().optional(),
        whisperToUserIds: z.array(z.string()).optional(),
        whisperToPlayerNames: z.array(z.string()).optional(),
        rollFormula: z.string().optional(),
      })
      .refine(v => !!v.content || !!v.rollFormula, {
        message: 'Provide content, rollFormula, or both.',
      });
    const params = schema.parse(args);
    try {
      const result = await this.foundryClient.query(fq('sendChatMessage'), params);
      return {
        success: result.success,
        messageId: result.messageId,
        message: `💬 Message posted${result.whisperedTo ? ` (whispered to ${result.whisperedTo})` : ''}${result.rollTotal != null ? ` — rolled ${result.rollTotal}` : ''}.`,
      };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'send-chat-message', 'chat post');
    }
  }

  async handleListUsers(args: any): Promise<any> {
    z.object({}).parse(args ?? {});
    try {
      const result = await this.foundryClient.query(fq('listUsers'), {});
      return { success: true, users: result };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'list-users', 'user read');
    }
  }
}
