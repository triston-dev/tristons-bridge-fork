import { z } from 'zod';
import { FoundryClient } from '../foundry-client.js';
import { Logger } from '../logger.js';
import { ErrorHandler } from '../utils/error-handler.js';

export interface PlutoniumToolsOptions {
  foundryClient: FoundryClient;
  logger: Logger;
}

/**
 * Tools backed by the OPTIONAL `plutonium-bridge` addon Foundry module, which drives Plutonium's
 * official importer API. These queries use the addon's own namespace (`plutonium-bridge.*`), not
 * the core bridge prefix — the bridge socket routes any registered query name.
 *
 * If the addon (or Plutonium) is not installed, these tools fail with a clear message; the rest of
 * the toolset is unaffected.
 */
const ADDON_PREFIX = 'plutonium-bridge';

const CATEGORY_ENUM = [
  'creature',
  'spell',
  'item',
  'feat',
  'race',
  'background',
  'class',
  'subclass',
  'table',
] as const;

export class PlutoniumTools {
  private foundryClient: FoundryClient;
  private logger: Logger;
  private errorHandler: ErrorHandler;

  constructor({ foundryClient, logger }: PlutoniumToolsOptions) {
    this.foundryClient = foundryClient;
    this.logger = logger.child({ component: 'PlutoniumTools' });
    this.errorHandler = new ErrorHandler(this.logger);
  }

  getToolDefinitions() {
    return [
      {
        name: 'plutonium-status',
        description:
          'Check whether the Plutonium importer integration is available: the plutonium-bridge addon module, Plutonium itself, and Plutonium Addon: Automation (Midi-QOL/DAE configs). Use before the other plutonium-* tools if unsure.',
        inputSchema: { type: 'object', properties: {} },
      },
      {
        name: 'plutonium-search',
        description:
          "Search Plutonium's 5etools data by name within a category (creature, spell, item, feat, race, background, class, subclass, table). Returns matching entries with name/source and category-specific info (CR, spell level, rarity, …). Use this to find the exact name+source before plutonium-import.",
        inputSchema: {
          type: 'object',
          properties: {
            category: {
              type: 'string',
              enum: [...CATEGORY_ENUM],
              description: 'Content category to search.',
            },
            query: {
              type: 'string',
              description: 'Name text to search for (substring, case-insensitive).',
            },
            source: {
              type: 'string',
              description: 'Filter to one source abbreviation (e.g. "MM", "PHB", "XGE").',
            },
            limit: { type: 'number', description: 'Max results (1-50, default 25).' },
          },
          required: ['category', 'query'],
        },
      },
      {
        name: 'plutonium-import',
        description:
          "Import content into the world via Plutonium's official importer (Plutonium Addon: Automation configs apply automatically if installed). Give the exact entry name (use plutonium-search first); add source when a name exists in multiple books. Creatures become world Actors; spells/items can instead be imported onto an actor via actorId, or into a world compendium via packId. If the name is ambiguous the tool returns candidate matches instead of importing.",
        inputSchema: {
          type: 'object',
          properties: {
            category: {
              type: 'string',
              enum: [...CATEGORY_ENUM],
              description: 'Content category.',
            },
            name: {
              type: 'string',
              description: 'Exact entry name (case-insensitive), e.g. "Adult Red Dragon".',
            },
            source: {
              type: 'string',
              description: 'Source abbreviation to disambiguate (e.g. "MM").',
            },
            actorId: {
              type: 'string',
              description: 'Import onto this actor (spells/items/feats — adds to their sheet).',
            },
            packId: {
              type: 'string',
              description: 'Import into this world compendium pack instead of the world.',
            },
          },
          required: ['category', 'name'],
        },
      },
    ];
  }

  async handlePlutoniumStatus(args: any): Promise<any> {
    z.object({}).parse(args ?? {});
    try {
      const result = await this.foundryClient.query(`${ADDON_PREFIX}.status`, {});
      return { success: true, ...result };
    } catch (error) {
      return {
        success: false,
        message:
          'Plutonium integration unavailable. Ensure the "plutonium-bridge" addon module and Plutonium are installed and enabled in the world.',
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  async handlePlutoniumSearch(args: any): Promise<any> {
    const params = z
      .object({
        category: z.enum(CATEGORY_ENUM),
        query: z.string().min(1),
        source: z.string().optional(),
        limit: z.number().int().min(1).max(50).optional(),
      })
      .parse(args);
    try {
      const result = await this.foundryClient.query(`${ADDON_PREFIX}.search`, params);
      return { success: true, ...result };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'plutonium-search', 'plutonium search');
    }
  }

  async handlePlutoniumImport(args: any): Promise<any> {
    const params = z
      .object({
        category: z.enum(CATEGORY_ENUM),
        name: z.string().min(1),
        source: z.string().optional(),
        actorId: z.string().optional(),
        packId: z.string().optional(),
      })
      .parse(args);
    this.logger.info('Plutonium import', { category: params.category, name: params.name });
    try {
      const result = await this.foundryClient.query(`${ADDON_PREFIX}.import`, params);
      if (result?.needsDisambiguation) return result;
      const docs = Array.isArray(result?.documents) ? result.documents : [];
      const first = docs[0];
      return {
        ...result,
        message: `📥 Imported ${params.category} "${result?.entry?.name ?? params.name}"${first ? ` → ${first.documentType} "${first.name}" (${first.id})` : ''}.`,
      };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'plutonium-import', 'plutonium import');
    }
  }
}
