import { z } from 'zod';
import { FoundryClient } from '../foundry-client.js';
import { Logger } from '../logger.js';
import { ErrorHandler } from '../utils/error-handler.js';
import { fq } from '../constants.js';

export interface CompendiumAuthoringToolsOptions {
  foundryClient: FoundryClient;
  logger: Logger;
}

const PACK_TYPES = [
  'Actor',
  'Item',
  'JournalEntry',
  'RollTable',
  'Scene',
  'Macro',
  'Playlist',
  'Cards',
] as const;

/**
 * Compendium authoring — build reusable content libraries INSIDE the world. Only ever writes to
 * world-owned, unlocked packs (never locked system/module packs, never the World container).
 * GM-gated on the Foundry side.
 */
export class CompendiumAuthoringTools {
  private foundryClient: FoundryClient;
  private logger: Logger;
  private errorHandler: ErrorHandler;

  constructor({ foundryClient, logger }: CompendiumAuthoringToolsOptions) {
    this.foundryClient = foundryClient;
    this.logger = logger.child({ component: 'CompendiumAuthoringTools' });
    this.errorHandler = new ErrorHandler(this.logger);
  }

  getToolDefinitions() {
    return [
      {
        name: 'create-compendium',
        description:
          'Create a new WORLD-OWNED compendium pack (a reusable content library) of a given document type. Create-only: if a world pack with the derived name already exists, pass confirm: true to proceed.',
        inputSchema: {
          type: 'object',
          properties: {
            label: { type: 'string', description: 'Display label for the pack.' },
            type: {
              type: 'string',
              enum: [...PACK_TYPES],
              description: 'Document type the pack holds.',
            },
            name: {
              type: 'string',
              description: 'Optional explicit pack name (slugified). Defaults from label.',
            },
            confirm: {
              type: 'boolean',
              description: 'Proceed even if a same-named world pack already exists.',
            },
          },
          required: ['label', 'type'],
        },
      },
      {
        name: 'import-to-compendium',
        description:
          'Copy one or more world documents into a world-owned, unlocked compendium pack (additive). Locked and system/module packs are rejected.',
        inputSchema: {
          type: 'object',
          properties: {
            packId: {
              type: 'string',
              description: 'Target pack collection id, e.g. "world.my-monsters".',
            },
            documentType: {
              type: 'string',
              enum: [...PACK_TYPES],
              description: 'Type of the documents being imported.',
            },
            documentIds: {
              type: 'array',
              items: { type: 'string' },
              description: 'World document IDs to import.',
            },
          },
          required: ['packId', 'documentType', 'documentIds'],
        },
      },
      {
        name: 'create-world-item',
        description:
          'Author a new Item directly in the world from scratch (a good source for import-to-compendium). System data is passed through as-is.',
        inputSchema: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'Item name.' },
            type: {
              type: 'string',
              description: 'Item subtype for the active system (e.g. "weapon", "spell", "loot").',
            },
            system: {
              type: 'object',
              description: 'System-specific data object (passed through).',
            },
            img: { type: 'string', description: 'Icon image path.' },
            folderName: { type: 'string', description: 'Folder to file the item under.' },
          },
          required: ['name', 'type'],
        },
      },
    ];
  }

  async handleCreateCompendium(args: any): Promise<any> {
    const params = z
      .object({
        label: z.string(),
        type: z.enum(PACK_TYPES),
        name: z.string().optional(),
        confirm: z.boolean().optional(),
      })
      .parse(args);
    try {
      const result = await this.foundryClient.query(fq('createCompendium'), params);
      return {
        success: result.success,
        packId: result.packId,
        message: `📦 Created world compendium "${params.label}" (${result.packId}).`,
      };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'create-compendium', 'compendium create');
    }
  }

  async handleImportToCompendium(args: any): Promise<any> {
    const params = z
      .object({
        packId: z.string(),
        documentType: z.enum(PACK_TYPES),
        documentIds: z.array(z.string()).min(1),
      })
      .parse(args);
    try {
      const result = await this.foundryClient.query(fq('importToCompendium'), params);
      const failed =
        Array.isArray(result.failed) && result.failed.length
          ? ` (${result.failed.length} failed)`
          : '';
      return {
        success: result.success,
        imported: result.imported,
        message: `📦 Imported ${result.imported ?? 0} document(s)${failed}.`,
      };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'import-to-compendium', 'compendium import');
    }
  }

  async handleCreateWorldItem(args: any): Promise<any> {
    const params = z
      .object({
        name: z.string(),
        type: z.string(),
        system: z.record(z.any()).optional(),
        img: z.string().optional(),
        folderName: z.string().optional(),
      })
      .parse(args);
    try {
      const result = await this.foundryClient.query(fq('authorWorldItem'), params);
      return {
        success: result.success,
        id: result.id,
        message: `🎒 Created item "${result.name}".`,
      };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'create-world-item', 'item author');
    }
  }
}
