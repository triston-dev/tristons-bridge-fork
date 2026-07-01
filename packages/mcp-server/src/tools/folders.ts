import { z } from 'zod';
import { FoundryClient } from '../foundry-client.js';
import { Logger } from '../logger.js';
import { ErrorHandler } from '../utils/error-handler.js';
import { fq } from '../constants.js';

export interface FolderToolsOptions {
  foundryClient: FoundryClient;
  logger: Logger;
}

const FOLDER_TYPES = [
  'Actor',
  'Item',
  'JournalEntry',
  'Scene',
  'RollTable',
  'Playlist',
  'Macro',
  'Cards',
] as const;

/**
 * Folder organization for any sidebar document type. GM-gated on the Foundry side.
 */
export class FolderTools {
  private foundryClient: FoundryClient;
  private logger: Logger;
  private errorHandler: ErrorHandler;

  constructor({ foundryClient, logger }: FolderToolsOptions) {
    this.foundryClient = foundryClient;
    this.logger = logger.child({ component: 'FolderTools' });
    this.errorHandler = new ErrorHandler(this.logger);
  }

  getToolDefinitions() {
    return [
      {
        name: 'create-folder',
        description:
          'Create a sidebar folder for a document type (Actor, Item, JournalEntry, Scene, RollTable, Playlist, Macro, Cards). Optionally nest under a parent folder.',
        inputSchema: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'Folder name.' },
            type: {
              type: 'string',
              enum: [...FOLDER_TYPES],
              description: 'Document type the folder holds.',
            },
            parentId: { type: 'string', description: 'Parent folder ID for nesting.' },
            color: { type: 'string', description: 'Hex color for the folder.' },
          },
          required: ['name', 'type'],
        },
      },
      {
        name: 'list-folders',
        description: 'List folders, optionally filtered by document type.',
        inputSchema: {
          type: 'object',
          properties: {
            type: {
              type: 'string',
              enum: [...FOLDER_TYPES],
              description: 'Filter to one document type.',
            },
          },
        },
      },
      {
        name: 'move-to-folder',
        description: 'Move a document into a folder (or to the root if folderId is omitted).',
        inputSchema: {
          type: 'object',
          properties: {
            documentType: {
              type: 'string',
              enum: [...FOLDER_TYPES],
              description: 'Document type to move.',
            },
            documentId: { type: 'string', description: 'Document ID to move.' },
            folderId: {
              type: 'string',
              description: 'Destination folder ID (omit to move to root).',
            },
          },
          required: ['documentType', 'documentId'],
        },
      },
    ];
  }

  async handleCreateFolder(args: any): Promise<any> {
    const params = z
      .object({
        name: z.string(),
        type: z.enum(FOLDER_TYPES),
        parentId: z.string().optional(),
        color: z.string().optional(),
      })
      .parse(args);
    try {
      const result = await this.foundryClient.query(fq('createFolder'), params);
      return {
        success: result.success,
        id: result.id,
        message: `📁 Created ${params.type} folder "${result.name}".`,
      };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'create-folder', 'folder create');
    }
  }

  async handleListFolders(args: any): Promise<any> {
    const params = z.object({ type: z.enum(FOLDER_TYPES).optional() }).parse(args ?? {});
    try {
      const result = await this.foundryClient.query(fq('listFolders'), params);
      return { success: true, folders: result };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'list-folders', 'folder read');
    }
  }

  async handleMoveToFolder(args: any): Promise<any> {
    const params = z
      .object({
        documentType: z.enum(FOLDER_TYPES),
        documentId: z.string(),
        folderId: z.string().optional(),
      })
      .parse(args);
    try {
      const result = await this.foundryClient.query(fq('moveDocumentToFolder'), params);
      return { success: result.success, message: `📁 Moved ${params.documentType}.` };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'move-to-folder', 'folder move');
    }
  }
}
