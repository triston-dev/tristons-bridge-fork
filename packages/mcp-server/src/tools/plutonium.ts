import { z } from 'zod';
import * as fs from 'fs/promises';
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

/** Homebrew props we know how to route, in dependency order (features before parents). */
const HOMEBREW_PROP_ORDER = [
  'itemProperty',
  'itemType',
  'itemEntry',
  'classFeature',
  'subclassFeature',
  'subrace',
  'spell',
  'item',
  'feat',
  'race',
  'background',
  'class',
  'subclass',
  'monster',
  'table',
  'tableGroup',
];

function homebrewPackType(prop: string): string {
  if (prop === 'monster') return 'Actor';
  if (prop === 'table' || prop === 'tableGroup') return 'RollTable';
  return 'Item';
}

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
      {
        name: 'plutonium-import-homebrew',
        description:
          "Bulk-import a 5etools-format homebrew JSON file into a WORLD COMPENDIUM via Plutonium's converter — no sidebar clutter, idempotent re-runs. Reads the file from the MCP server's local disk (filePath) or accepts inline content. Handles pack creation, homebrew source registration, dedupe (mode: replace re-imports cleanly; skip-existing skips matches; append never dedupes), chunked processing for large bestiaries, and a no-write dryRun. Re-running with mode 'replace' (the default) is safe; 'append' will stack duplicates.",
        inputSchema: {
          type: 'object',
          properties: {
            filePath: {
              type: 'string',
              description:
                'Absolute path to a 5etools homebrew JSON on the machine running the MCP server. Mutually exclusive with content.',
            },
            content: {
              type: 'string',
              description: 'Inline homebrew JSON string (fallback when filePath is unavailable).',
            },
            packId: {
              type: 'string',
              description:
                'Target world pack id, e.g. "world.gh-spells". Note: monsters need an Actor pack, tables a RollTable pack — mixed-type files must be imported per-prop into separate packs.',
            },
            createPack: {
              type: 'boolean',
              description: 'Create the pack if missing (default true).',
            },
            props: {
              type: 'array',
              items: { type: 'string' },
              description:
                'Which top-level arrays to import (e.g. ["spell"], ["monster"], ["subclassFeature","subclass"]). Default: every supported array present in the file.',
            },
            mode: {
              type: 'string',
              enum: ['replace', 'skip-existing', 'append'],
              description:
                'Idempotency mode (default replace). replace deletes same-source/same-name docs in the pack first; skip-existing skips them; append imports unconditionally.',
            },
            registerSource: {
              type: 'boolean',
              description: "Register the file's _meta.sources for labels/filtering (default true).",
            },
            dryRun: {
              type: 'boolean',
              description:
                'Convert without creating anything; returns counts + samples (default false).',
            },
            limit: { type: 'number', description: 'Only process the first N entries per prop.' },
            offset: {
              type: 'number',
              description: 'Skip the first N entries per prop (chunking).',
            },
            chunkSize: {
              type: 'number',
              description: 'Entries per query to Foundry (5-100, default 25).',
            },
          },
          required: ['packId'],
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

  async handlePlutoniumImportHomebrew(args: any): Promise<any> {
    const params = z
      .object({
        filePath: z.string().optional(),
        content: z.string().optional(),
        packId: z.string(),
        createPack: z.boolean().optional(),
        props: z.array(z.string()).optional(),
        mode: z.enum(['replace', 'skip-existing', 'append']).optional(),
        registerSource: z.boolean().optional(),
        dryRun: z.boolean().optional(),
        limit: z.number().int().positive().optional(),
        offset: z.number().int().min(0).optional(),
        chunkSize: z.number().int().min(5).max(100).optional(),
      })
      .refine(v => !!v.filePath || !!v.content, { message: 'Provide filePath or content.' })
      .parse(args);

    const mode = params.mode ?? 'replace';
    const dryRun = !!params.dryRun;
    const chunkSize = params.chunkSize ?? 25;

    try {
      // 1. Load + parse the homebrew JSON
      let raw: string;
      if (params.filePath) {
        raw = await fs.readFile(params.filePath, 'utf8');
      } else {
        raw = params.content!;
      }
      const data = JSON.parse(raw);

      // 2. Determine props to import, in dependency order
      const present = HOMEBREW_PROP_ORDER.filter(p => Array.isArray(data[p]) && data[p].length > 0);
      let requestedProps = params.props?.length
        ? HOMEBREW_PROP_ORDER.filter(p => params.props!.includes(p) && present.includes(p))
        : present;
      // Features import as part of their parent class/subclass (standalone is a silent no-op)
      if (!params.props?.length) {
        if (requestedProps.includes('subclass'))
          requestedProps = requestedProps.filter(p => p !== 'subclassFeature');
        if (requestedProps.includes('class'))
          requestedProps = requestedProps.filter(p => p !== 'classFeature');
      }
      if (!requestedProps.length) {
        const available = Object.keys(data).filter(k => Array.isArray(data[k]) && data[k].length);
        return {
          success: false,
          message: `No importable arrays matched. File contains: ${available.join(', ') || '(none)'}.`,
        };
      }

      // Pack-type safety: every prop in one call must share the target pack's type
      const packTypes = [...new Set(requestedProps.map(homebrewPackType))];
      if (packTypes.length > 1) {
        return {
          success: false,
          message: `Mixed pack types in one call (${requestedProps
            .map(p => `${p}→${homebrewPackType(p)}`)
            .join(', ')}). Import per-prop into separate packs (use the props param).`,
        };
      }
      const packType = packTypes[0];

      const sources = Array.isArray(data._meta?.sources) ? data._meta.sources : [];

      // Collect names (post-slice) for dedupe matching
      const sliced: Record<string, any[]> = {};
      const allNames: string[] = [];
      for (const prop of requestedProps) {
        let entries: any[] = data[prop];
        if (params.offset) entries = entries.slice(params.offset);
        if (params.limit) entries = entries.slice(0, params.limit);
        sliced[prop] = entries;
        for (const e of entries) if (e?.name) allNames.push(String(e.name));
      }

      // 3. Begin phase: pack setup, source registration, dedupe. Class/subclass imports need
      // the whole file registered as a Plutonium brew so cross-references resolve — that also
      // applies to dry runs.
      const needsBrew = requestedProps.some(p =>
        ['class', 'subclass', 'classFeature', 'subclassFeature'].includes(p)
      );
      let deleted = 0;
      let skipNames = new Set<string>();
      if (!dryRun || needsBrew) {
        const brewName = params.filePath
          ? params.filePath.replace(/^.*[\\/]/, '')
          : 'homebrew.json';
        const begin = await this.foundryClient.query(`${ADDON_PREFIX}.homebrewBegin`, {
          packId: params.packId,
          createPack: params.createPack ?? true,
          packType,
          mode,
          sources: params.registerSource === false ? [] : sources,
          names: allNames,
          ensurePack: !dryRun,
          loadAsBrew: needsBrew,
          brewName,
          brewJson: needsBrew ? data : null,
        });
        if (begin?.success === false) return begin;
        deleted = begin?.deleted ?? 0;
        if (mode === 'skip-existing') {
          skipNames = new Set((begin?.existingNames ?? []).map((n: string) => n.toLowerCase()));
        }
      }

      // 4. Import per prop, in chunks
      const tally = {
        success: true as boolean,
        packId: params.packId,
        dryRun,
        mode,
        requested: 0,
        created: 0,
        skipped: 0,
        replaced: deleted,
        errors: [] as Array<{ name: string; prop: string; error: string }>,
        sampleNames: [] as string[],
      };
      for (const prop of requestedProps) {
        let entries = sliced[prop];
        tally.requested += entries.length;
        if (skipNames.size) {
          const before = entries.length;
          entries = entries.filter(e => !skipNames.has(String(e?.name ?? '').toLowerCase()));
          tally.skipped += before - entries.length;
        }
        for (let i = 0; i < entries.length; i += chunkSize) {
          const chunk = entries.slice(i, i + chunkSize);
          const res = await this.foundryClient.query(`${ADDON_PREFIX}.homebrewImport`, {
            prop,
            packId: params.packId,
            entries: chunk,
            dryRun,
          });
          tally.created += res?.created ?? 0;
          for (const err of res?.errors ?? []) {
            tally.errors.push({ name: err.name, prop, error: err.error });
          }
          for (const n of res?.sampleNames ?? []) {
            if (tally.sampleNames.length < 10) tally.sampleNames.push(n);
          }
          this.logger.info('Homebrew chunk done', {
            prop,
            chunk: `${i}-${i + chunk.length}`,
            created: tally.created,
          });
        }
      }

      const verb = dryRun ? 'converted (dry run, nothing created)' : 'imported';
      return {
        ...tally,
        message: `📦 ${verb} ${tally.created}/${tally.requested} entr${tally.created === 1 ? 'y' : 'ies'} into ${params.packId}${deleted ? ` (replaced ${deleted} stale)` : ''}${tally.skipped ? ` (skipped ${tally.skipped} existing)` : ''}${tally.errors.length ? ` — ${tally.errors.length} error(s)` : ''}.`,
      };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'plutonium-import-homebrew', 'homebrew import');
    }
  }
}
