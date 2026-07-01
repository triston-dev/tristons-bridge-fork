import { z } from 'zod';
import { FoundryClient } from '../foundry-client.js';
import { Logger } from '../logger.js';
import { ErrorHandler } from '../utils/error-handler.js';
import { fq } from '../constants.js';

export interface JournalToolsOptions {
  foundryClient: FoundryClient;
  logger: Logger;
}

const pageSchema = z.object({
  name: z.string().optional(),
  type: z.enum(['text', 'image']).optional(),
  text: z.string().optional(),
  src: z.string().optional(),
});

/**
 * Generic journal authoring (multi-page text/image entries), beyond the quest-specific tools.
 * GM-gated on the Foundry side.
 */
export class JournalTools {
  private foundryClient: FoundryClient;
  private logger: Logger;
  private errorHandler: ErrorHandler;

  constructor({ foundryClient, logger }: JournalToolsOptions) {
    this.foundryClient = foundryClient;
    this.logger = logger.child({ component: 'JournalTools' });
    this.errorHandler = new ErrorHandler(this.logger);
  }

  getToolDefinitions() {
    return [
      {
        name: 'create-journal',
        description:
          'Create a journal entry with one or more pages (text or image). Pass a single "content" string for a one-page text entry, or a "pages" array for multiple pages. Optionally set a folder and whether players can see it.',
        inputSchema: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'Journal entry name.' },
            content: {
              type: 'string',
              description: 'Convenience: HTML/text for a single text page.',
            },
            pages: {
              type: 'array',
              description:
                'Explicit pages. Each: { name?, type: "text"|"image", text? (for text), src? (for image) }.',
              items: {
                type: 'object',
                properties: {
                  name: { type: 'string' },
                  type: { type: 'string', enum: ['text', 'image'] },
                  text: { type: 'string' },
                  src: { type: 'string' },
                },
              },
            },
            folderName: {
              type: 'string',
              description: 'Folder to file the entry under (created if needed).',
            },
            playersCanSee: {
              type: 'boolean',
              description: 'If true, players get observer access (default GM-only).',
            },
          },
          required: ['name'],
        },
      },
      {
        name: 'add-journal-page',
        description: 'Append a text or image page to an existing journal entry (by id or name).',
        inputSchema: {
          type: 'object',
          properties: {
            journalId: { type: 'string', description: 'Target journal entry ID.' },
            journalName: {
              type: 'string',
              description: 'Target journal entry name (used if journalId omitted).',
            },
            name: { type: 'string', description: 'Page name.' },
            type: {
              type: 'string',
              enum: ['text', 'image'],
              description: 'Page type (default text).',
            },
            text: { type: 'string', description: 'Text/HTML content (for text pages).' },
            src: { type: 'string', description: 'Image path (for image pages).' },
          },
        },
      },
      {
        name: 'list-journal-pages',
        description: 'List the pages of a journal entry (by id or name): page id, name, and type.',
        inputSchema: {
          type: 'object',
          properties: {
            journalId: { type: 'string', description: 'Target journal entry ID.' },
            journalName: {
              type: 'string',
              description: 'Target journal entry name (used if journalId omitted).',
            },
          },
        },
      },
      {
        name: 'update-journal',
        description:
          'Edit an EXISTING journal entry and/or one of its pages. Locate the entry by journalId or journalName. Optionally rename the entry (entryName) or toggle player visibility (playersCanSee). To edit a page, pick it by pageId/pageName (defaults to the first text page) and set text (replace text/HTML content), src (image pages), and/or pageNewName (rename the page).',
        inputSchema: {
          type: 'object',
          properties: {
            journalId: { type: 'string', description: 'Target journal entry ID.' },
            journalName: {
              type: 'string',
              description: 'Target journal entry name (used if journalId omitted).',
            },
            entryName: { type: 'string', description: 'Rename the journal entry.' },
            playersCanSee: {
              type: 'boolean',
              description: 'true = players get observer access; false = GM-only.',
            },
            pageId: { type: 'string', description: 'Page to edit (by id).' },
            pageName: {
              type: 'string',
              description:
                'Page to edit (by name; used if pageId omitted). Defaults to the first text page.',
            },
            pageNewName: { type: 'string', description: 'Rename the targeted page.' },
            text: {
              type: 'string',
              description: 'Replace the page text/HTML content (text pages).',
            },
            src: { type: 'string', description: 'Replace the image path (image pages).' },
          },
        },
      },
    ];
  }

  async handleCreateJournal(args: any): Promise<any> {
    const schema = z.object({
      name: z.string(),
      content: z.string().optional(),
      pages: z.array(pageSchema).optional(),
      folderName: z.string().optional(),
      playersCanSee: z.boolean().optional(),
    });
    const params = schema.parse(args);
    try {
      const result = await this.foundryClient.query(fq('createJournalDocument'), params);
      return {
        success: result.success,
        id: result.id,
        message: `📖 Created journal "${result.name}" (${result.pageCount} page(s)).`,
      };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'create-journal', 'journal create');
    }
  }

  async handleAddJournalPage(args: any): Promise<any> {
    const schema = z.object({
      journalId: z.string().optional(),
      journalName: z.string().optional(),
      name: z.string().optional(),
      type: z.enum(['text', 'image']).optional(),
      text: z.string().optional(),
      src: z.string().optional(),
    });
    const params = schema.parse(args);
    try {
      const result = await this.foundryClient.query(fq('addJournalPage'), params);
      return { success: result.success, pageId: result.pageId, message: '📄 Page added.' };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'add-journal-page', 'journal page add');
    }
  }

  async handleListJournalPages(args: any): Promise<any> {
    const schema = z.object({
      journalId: z.string().optional(),
      journalName: z.string().optional(),
    });
    const params = schema.parse(args);
    try {
      const result = await this.foundryClient.query(fq('listJournalPages'), params);
      return { success: true, ...result };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'list-journal-pages', 'journal read');
    }
  }

  async handleUpdateJournal(args: any): Promise<any> {
    const schema = z
      .object({
        journalId: z.string().optional(),
        journalName: z.string().optional(),
        entryName: z.string().optional(),
        playersCanSee: z.boolean().optional(),
        pageId: z.string().optional(),
        pageName: z.string().optional(),
        pageNewName: z.string().optional(),
        text: z.string().optional(),
        src: z.string().optional(),
      })
      .refine(v => !!v.journalId || !!v.journalName, {
        message: 'Provide journalId or journalName.',
      });
    const params = schema.parse(args);
    try {
      const result = await this.foundryClient.query(fq('updateJournal'), params);
      const changes =
        Array.isArray(result.changed) && result.changed.length
          ? result.changed.join(', ')
          : 'no changes';
      return {
        success: result.success,
        journalId: result.journalId,
        pageId: result.pageId,
        message: `📝 Journal updated (${changes}).`,
      };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'update-journal', 'journal update');
    }
  }
}
