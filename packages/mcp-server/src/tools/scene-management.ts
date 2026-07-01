import { z } from 'zod';
import { FoundryClient } from '../foundry-client.js';
import { Logger } from '../logger.js';
import { ErrorHandler } from '../utils/error-handler.js';

export interface SceneManagementToolsOptions {
  foundryClient: FoundryClient;
  logger: Logger;
}

/**
 * Scene creation / editing tools. (Reading scenes is handled by get-current-scene /
 * list-scenes; switching is switch-scene.) GM-gated on the Foundry side.
 */
export class SceneManagementTools {
  private foundryClient: FoundryClient;
  private logger: Logger;
  private errorHandler: ErrorHandler;

  constructor({ foundryClient, logger }: SceneManagementToolsOptions) {
    this.foundryClient = foundryClient;
    this.logger = logger.child({ component: 'SceneManagementTools' });
    this.errorHandler = new ErrorHandler(this.logger);
  }

  getToolDefinitions() {
    return [
      {
        name: 'create-scene',
        description:
          'Create a new scene. The background image (if given) must already exist in Foundry\'s data directory (e.g. an uploaded battlemap path like "worlds/<world>/maps/foo.webp"). Width/height are in pixels; grid size is pixels per square.',
        inputSchema: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'Scene name' },
            background: {
              type: 'string',
              description: 'Path to a background image already present in Foundry data (optional)',
            },
            width: {
              type: 'number',
              description: 'Scene width in pixels (optional; Foundry default if omitted)',
            },
            height: { type: 'number', description: 'Scene height in pixels (optional)' },
            gridSize: {
              type: 'number',
              description: 'Pixels per grid square (default 100, min 50)',
            },
            gridType: {
              type: 'string',
              enum: ['gridless', 'square', 'hexOddR', 'hexEvenR', 'hexOddQ', 'hexEvenQ'],
              description: 'Grid type (default square)',
            },
            padding: { type: 'number', description: 'Edge padding as a fraction 0–0.5 (optional)' },
            folderName: {
              type: 'string',
              description: 'Scene folder to place it in (created if missing)',
            },
            activate: {
              type: 'boolean',
              description: 'Make this the active scene (default false)',
            },
          },
          required: ['name'],
        },
      },
      {
        name: 'update-scene',
        description: 'Update properties of an existing scene by ID.',
        inputSchema: {
          type: 'object',
          properties: {
            sceneId: { type: 'string', description: 'ID of the scene to update' },
            name: { type: 'string' },
            background: {
              type: 'string',
              description: 'New background image path (must exist in Foundry data)',
            },
            width: { type: 'number' },
            height: { type: 'number' },
            gridSize: { type: 'number' },
            gridType: {
              type: 'string',
              enum: ['gridless', 'square', 'hexOddR', 'hexEvenR', 'hexOddQ', 'hexEvenQ'],
            },
            padding: { type: 'number' },
            navName: { type: 'string', description: 'Short navigation label' },
            active: { type: 'boolean', description: 'Activate/deactivate this scene' },
          },
          required: ['sceneId'],
        },
      },
    ];
  }

  async handleCreateScene(args: any): Promise<any> {
    const schema = z.object({
      name: z.string().min(1, 'name is required'),
      background: z.string().optional(),
      width: z.number().positive().optional(),
      height: z.number().positive().optional(),
      gridSize: z.number().min(50).optional(),
      gridType: z
        .enum(['gridless', 'square', 'hexOddR', 'hexEvenR', 'hexOddQ', 'hexEvenQ'])
        .optional(),
      padding: z.number().min(0).max(0.5).optional(),
      folderName: z.string().optional(),
      activate: z.boolean().optional(),
    });
    const params = schema.parse(args);
    this.logger.info('Creating scene', { name: params.name });
    try {
      const result = await this.foundryClient.query('foundry-mcp-bridge.createScene', params);
      return {
        success: result.success,
        scene: result.scene,
        message: `🗺️ Created scene "${result.scene?.name}"${result.scene?.active ? ' (now active)' : ''}.`,
      };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'create-scene', 'scene creation');
    }
  }

  async handleUpdateScene(args: any): Promise<any> {
    const schema = z.object({
      sceneId: z.string().min(1, 'sceneId is required'),
      name: z.string().optional(),
      background: z.string().optional(),
      width: z.number().positive().optional(),
      height: z.number().positive().optional(),
      gridSize: z.number().min(50).optional(),
      gridType: z
        .enum(['gridless', 'square', 'hexOddR', 'hexEvenR', 'hexOddQ', 'hexEvenQ'])
        .optional(),
      padding: z.number().min(0).max(0.5).optional(),
      navName: z.string().optional(),
      active: z.boolean().optional(),
    });
    const params = schema.parse(args);
    this.logger.info('Updating scene', { sceneId: params.sceneId });
    try {
      const result = await this.foundryClient.query('foundry-mcp-bridge.updateScene', params);
      return {
        success: result.success,
        scene: result.scene,
        message: `🗺️ Updated scene "${result.scene?.name}".`,
      };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'update-scene', 'scene update');
    }
  }
}
