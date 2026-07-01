import { z } from 'zod';
import { FoundryClient } from '../foundry-client.js';
import { Logger } from '../logger.js';
import { ErrorHandler } from '../utils/error-handler.js';
import { fq } from '../constants.js';

export interface DeletionToolsOptions {
  foundryClient: FoundryClient;
  logger: Logger;
}

const DELETABLE_TYPES = [
  'Actor',
  'Item',
  'JournalEntry',
  'Scene',
  'RollTable',
  'Playlist',
  'Macro',
] as const;

/**
 * Guarded, destructive deletion. This is the one intentional deviation from the upstream
 * additive-only design: it can permanently delete campaign documents. Every call requires
 * confirm: true, is GM-gated, and is audit-logged on the Foundry side. It can NEVER target a
 * World, compendium pack, or world settings.
 */
export class DeletionTools {
  private foundryClient: FoundryClient;
  private logger: Logger;
  private errorHandler: ErrorHandler;

  constructor({ foundryClient, logger }: DeletionToolsOptions) {
    this.foundryClient = foundryClient;
    this.logger = logger.child({ component: 'DeletionTools' });
    this.errorHandler = new ErrorHandler(this.logger);
  }

  getToolDefinitions() {
    return [
      {
        name: 'delete-document',
        description:
          'PERMANENTLY delete a campaign document. Requires confirm: true. Allowed types: Actor, Item, JournalEntry, Scene, RollTable, Playlist, Macro. To delete an actor-owned item, also pass actorId. This can NEVER delete a World, compendium pack, or world settings. Deleting tokens uses delete-tokens; removing an active effect uses remove-active-effect.',
        inputSchema: {
          type: 'object',
          properties: {
            documentType: {
              type: 'string',
              enum: [...DELETABLE_TYPES],
              description: 'Type of document to delete.',
            },
            documentId: { type: 'string', description: 'ID of the document to delete.' },
            actorId: {
              type: 'string',
              description:
                'For documentType "Item": the actor that owns the item (delete an owned item).',
            },
            confirm: {
              type: 'boolean',
              description: 'Must be true to proceed. This is irreversible.',
            },
          },
          required: ['documentType', 'documentId', 'confirm'],
        },
      },
      {
        name: 'delete-scene-embedded',
        description:
          'PERMANENTLY delete scene objects (walls, lights, tiles, notes, drawings, templates, sounds) from a scene. Requires confirm: true. Pass ids for specific ones, or all: true to clear every object of that type. Defaults to the active scene. (Tokens use delete-tokens.)',
        inputSchema: {
          type: 'object',
          properties: {
            sceneId: { type: 'string', description: 'Target scene. Defaults to the active scene.' },
            embeddedType: {
              type: 'string',
              enum: [
                'Wall',
                'AmbientLight',
                'Tile',
                'Note',
                'Drawing',
                'MeasuredTemplate',
                'AmbientSound',
              ],
              description: 'Type of scene object to delete.',
            },
            ids: {
              type: 'array',
              items: { type: 'string' },
              description: 'Specific object IDs to delete.',
            },
            all: { type: 'boolean', description: 'Delete ALL objects of this type on the scene.' },
            confirm: { type: 'boolean', description: 'Must be true to proceed. Irreversible.' },
          },
          required: ['embeddedType', 'confirm'],
        },
      },
      {
        name: 'delete-journal-page',
        description:
          'PERMANENTLY delete a single page from a journal entry (by pageId or pageName). Requires confirm: true. To delete a whole entry, use delete-document.',
        inputSchema: {
          type: 'object',
          properties: {
            journalId: { type: 'string', description: 'Journal entry ID.' },
            journalName: { type: 'string', description: 'Journal entry name (if id omitted).' },
            pageId: { type: 'string', description: 'Page ID to delete.' },
            pageName: { type: 'string', description: 'Page name to delete (if pageId omitted).' },
            confirm: { type: 'boolean', description: 'Must be true to proceed. Irreversible.' },
          },
          required: ['confirm'],
        },
      },
      {
        name: 'delete-compendium',
        description:
          'PERMANENTLY delete a WORLD-OWNED compendium pack. Requires confirm: true. Cannot delete locked system/module packs.',
        inputSchema: {
          type: 'object',
          properties: {
            packId: {
              type: 'string',
              description: 'Pack collection id, e.g. "world.my-monsters".',
            },
            confirm: { type: 'boolean', description: 'Must be true to proceed. Irreversible.' },
          },
          required: ['packId', 'confirm'],
        },
      },
    ];
  }

  async handleDeleteDocument(args: any): Promise<any> {
    const params = z
      .object({
        documentType: z.enum(DELETABLE_TYPES),
        documentId: z.string(),
        actorId: z.string().optional(),
        confirm: z.literal(true, {
          errorMap: () => ({ message: 'confirm must be true to delete (this is irreversible).' }),
        }),
      })
      .parse(args);
    this.logger.info('Deleting document', { type: params.documentType, id: params.documentId });
    try {
      const result = await this.foundryClient.query(fq('deleteDocument'), params);
      return {
        success: result.success,
        deleted: result.deleted,
        message: `🗑️ Deleted ${result.deleted?.type} "${result.deleted?.name ?? result.deleted?.id}".`,
      };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'delete-document', 'document deletion');
    }
  }

  async handleDeleteSceneEmbedded(args: any): Promise<any> {
    const params = z
      .object({
        sceneId: z.string().optional(),
        embeddedType: z.enum([
          'Wall',
          'AmbientLight',
          'Tile',
          'Note',
          'Drawing',
          'MeasuredTemplate',
          'AmbientSound',
        ]),
        ids: z.array(z.string()).optional(),
        all: z.boolean().optional(),
        confirm: z.literal(true, {
          errorMap: () => ({ message: 'confirm must be true (irreversible).' }),
        }),
      })
      .parse(args);
    try {
      const result = await this.foundryClient.query(fq('deleteSceneEmbedded'), params);
      return {
        success: result.success,
        deleted: result.deleted,
        message: `🗑️ Deleted ${result.deleted ?? 0} ${params.embeddedType}(s).`,
      };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'delete-scene-embedded', 'scene object deletion');
    }
  }

  async handleDeleteJournalPage(args: any): Promise<any> {
    const params = z
      .object({
        journalId: z.string().optional(),
        journalName: z.string().optional(),
        pageId: z.string().optional(),
        pageName: z.string().optional(),
        confirm: z.literal(true, {
          errorMap: () => ({ message: 'confirm must be true (irreversible).' }),
        }),
      })
      .refine(v => !!v.journalId || !!v.journalName, {
        message: 'Provide journalId or journalName.',
      })
      .parse(args);
    try {
      const result = await this.foundryClient.query(fq('deleteJournalPage'), params);
      return {
        success: result.success,
        deletedPage: result.deletedPage,
        message: `🗑️ Deleted page "${result.deletedPage?.name ?? ''}".`,
      };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'delete-journal-page', 'journal page deletion');
    }
  }

  async handleDeleteCompendium(args: any): Promise<any> {
    const params = z
      .object({
        packId: z.string(),
        confirm: z.literal(true, {
          errorMap: () => ({ message: 'confirm must be true (irreversible).' }),
        }),
      })
      .parse(args);
    try {
      const result = await this.foundryClient.query(fq('deleteCompendium'), params);
      return {
        success: result.success,
        message: `🗑️ Deleted compendium "${result.label ?? params.packId}".`,
      };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'delete-compendium', 'compendium deletion');
    }
  }
}
