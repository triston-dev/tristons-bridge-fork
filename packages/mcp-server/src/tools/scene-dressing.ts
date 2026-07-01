import { z } from 'zod';
import { FoundryClient } from '../foundry-client.js';
import { Logger } from '../logger.js';
import { ErrorHandler } from '../utils/error-handler.js';
import { fq } from '../constants.js';

export interface SceneDressingToolsOptions {
  foundryClient: FoundryClient;
  logger: Logger;
}

/**
 * Scene-dressing tools: create walls, lights, tiles, measured templates, map notes, and drawings
 * as embedded documents on a scene. GM-gated on the Foundry side. All default to the active scene.
 */
export class SceneDressingTools {
  private foundryClient: FoundryClient;
  private logger: Logger;
  private errorHandler: ErrorHandler;

  constructor({ foundryClient, logger }: SceneDressingToolsOptions) {
    this.foundryClient = foundryClient;
    this.logger = logger.child({ component: 'SceneDressingTools' });
    this.errorHandler = new ErrorHandler(this.logger);
  }

  getToolDefinitions() {
    return [
      {
        name: 'create-walls',
        description:
          'Add walls to a scene. Each wall is a segment c: [x1,y1,x2,y2] in pixels, with optional movement/sight/sound/light restriction values and door settings (door: 0 none, 1 door, 2 secret).',
        inputSchema: {
          type: 'object',
          properties: {
            sceneId: { type: 'string', description: 'Target scene. Defaults to the active scene.' },
            walls: {
              type: 'array',
              description:
                'Walls to create. Each: { c: [x1,y1,x2,y2], move?, sight?, sound?, light?, dir?, door?, ds? }.',
              items: {
                type: 'object',
                properties: {
                  c: { type: 'array', items: { type: 'number' }, minItems: 4, maxItems: 4 },
                  move: { type: 'number' },
                  sight: { type: 'number' },
                  sound: { type: 'number' },
                  light: { type: 'number' },
                  dir: { type: 'number' },
                  door: { type: 'number' },
                  ds: { type: 'number' },
                },
                required: ['c'],
              },
            },
          },
          required: ['walls'],
        },
      },
      {
        name: 'create-light',
        description:
          'Place an ambient light on a scene at (x,y) with dim/bright radii (in grid distance units), color, alpha, angle, and optional animation.',
        inputSchema: {
          type: 'object',
          properties: {
            sceneId: { type: 'string', description: 'Target scene. Defaults to the active scene.' },
            x: { type: 'number' },
            y: { type: 'number' },
            dim: { type: 'number', description: 'Dim light radius.' },
            bright: { type: 'number', description: 'Bright light radius.' },
            color: { type: 'string', description: 'Hex color, e.g. "#ff9900".' },
            alpha: { type: 'number', description: 'Color intensity 0-1.' },
            angle: { type: 'number', description: 'Emission angle in degrees (default 360).' },
            rotation: { type: 'number', description: 'Rotation of the emission arc.' },
            animationType: {
              type: 'string',
              description: 'Animation type key (e.g. "torch", "pulse").',
            },
            animationSpeed: { type: 'number' },
            animationIntensity: { type: 'number' },
          },
          required: ['x', 'y'],
        },
      },
      {
        name: 'create-tile',
        description: 'Place an image tile on a scene (background decor or an overhead/roof tile).',
        inputSchema: {
          type: 'object',
          properties: {
            sceneId: { type: 'string', description: 'Target scene. Defaults to the active scene.' },
            src: { type: 'string', description: 'Image path.' },
            x: { type: 'number' },
            y: { type: 'number' },
            width: { type: 'number' },
            height: { type: 'number' },
            rotation: { type: 'number' },
            alpha: { type: 'number' },
            overhead: { type: 'boolean', description: 'Place above tokens (elevated).' },
            elevation: { type: 'number', description: 'Explicit elevation (overrides overhead).' },
            hidden: { type: 'boolean' },
          },
          required: ['src', 'x', 'y', 'width', 'height'],
        },
      },
      {
        name: 'create-measured-template',
        description:
          'Place a measured template (spell/effect area) on a scene: circle, cone, ray, or rect.',
        inputSchema: {
          type: 'object',
          properties: {
            sceneId: { type: 'string', description: 'Target scene. Defaults to the active scene.' },
            t: {
              type: 'string',
              enum: ['circle', 'cone', 'ray', 'rect'],
              description: 'Template shape.',
            },
            x: { type: 'number' },
            y: { type: 'number' },
            distance: { type: 'number', description: 'Size in grid distance units.' },
            direction: { type: 'number', description: 'Direction in degrees (for cone/ray).' },
            angle: { type: 'number', description: 'Cone angle in degrees.' },
            width: { type: 'number', description: 'Ray width in grid units.' },
            fillColor: { type: 'string', description: 'Hex fill color.' },
          },
          required: ['t', 'x', 'y', 'distance'],
        },
      },
      {
        name: 'create-note',
        description:
          'Place a map note (pin) on a scene, optionally linked to a journal entry (by id or name).',
        inputSchema: {
          type: 'object',
          properties: {
            sceneId: { type: 'string', description: 'Target scene. Defaults to the active scene.' },
            x: { type: 'number' },
            y: { type: 'number' },
            journalId: { type: 'string', description: 'Journal entry to link.' },
            journalName: {
              type: 'string',
              description: 'Journal entry name to link (if id omitted).',
            },
            text: { type: 'string', description: 'Label text (used if no journal linked).' },
            icon: { type: 'string', description: 'Icon image path.' },
            iconSize: { type: 'number' },
            fontSize: { type: 'number' },
          },
          required: ['x', 'y'],
        },
      },
      {
        name: 'create-drawing',
        description: 'Add a drawing to a scene: rectangle, ellipse, polygon, or text annotation.',
        inputSchema: {
          type: 'object',
          properties: {
            sceneId: { type: 'string', description: 'Target scene. Defaults to the active scene.' },
            type: {
              type: 'string',
              enum: ['rectangle', 'ellipse', 'polygon', 'text'],
              description: 'Drawing type.',
            },
            x: { type: 'number' },
            y: { type: 'number' },
            width: { type: 'number' },
            height: { type: 'number' },
            text: { type: 'string', description: 'Text content (for text drawings or labels).' },
            points: {
              type: 'array',
              description: 'Polygon points as [[x,y],...] relative to x,y.',
              items: { type: 'array', items: { type: 'number' } },
            },
            fillColor: { type: 'string' },
            strokeColor: { type: 'string' },
            fillAlpha: { type: 'number' },
          },
          required: ['x', 'y'],
        },
      },
    ];
  }

  private async run(
    method: string,
    params: any,
    tool: string,
    label: string,
    key: string
  ): Promise<any> {
    try {
      const result = await this.foundryClient.query(fq(method), params);
      return {
        success: result.success,
        id: result[key] ?? null,
        sceneId: result.sceneId,
        message: `🎨 ${label} created.`,
      };
    } catch (error) {
      this.errorHandler.handleToolError(error, tool, label);
    }
  }

  async handleCreateWalls(args: any): Promise<any> {
    const wall = z.object({
      c: z.array(z.number()).length(4),
      move: z.number().optional(),
      sight: z.number().optional(),
      sound: z.number().optional(),
      light: z.number().optional(),
      dir: z.number().optional(),
      door: z.number().optional(),
      ds: z.number().optional(),
    });
    const params = z
      .object({ sceneId: z.string().optional(), walls: z.array(wall).min(1) })
      .parse(args);
    try {
      const result = await this.foundryClient.query(fq('createWalls'), params);
      return {
        success: result.success,
        ids: result.ids,
        sceneId: result.sceneId,
        message: `🧱 Created ${result.created ?? 0} wall(s).`,
      };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'create-walls', 'walls');
    }
  }

  async handleCreateLight(args: any): Promise<any> {
    const params = z
      .object({
        sceneId: z.string().optional(),
        x: z.number(),
        y: z.number(),
        dim: z.number().optional(),
        bright: z.number().optional(),
        color: z.string().optional(),
        alpha: z.number().optional(),
        angle: z.number().optional(),
        rotation: z.number().optional(),
        animationType: z.string().optional(),
        animationSpeed: z.number().optional(),
        animationIntensity: z.number().optional(),
      })
      .parse(args);
    return this.run('createLight', params, 'create-light', 'Light', 'lightId');
  }

  async handleCreateTile(args: any): Promise<any> {
    const params = z
      .object({
        sceneId: z.string().optional(),
        src: z.string(),
        x: z.number(),
        y: z.number(),
        width: z.number(),
        height: z.number(),
        rotation: z.number().optional(),
        alpha: z.number().optional(),
        overhead: z.boolean().optional(),
        elevation: z.number().optional(),
        hidden: z.boolean().optional(),
      })
      .parse(args);
    return this.run('createTile', params, 'create-tile', 'Tile', 'tileId');
  }

  async handleCreateMeasuredTemplate(args: any): Promise<any> {
    const params = z
      .object({
        sceneId: z.string().optional(),
        t: z.enum(['circle', 'cone', 'ray', 'rect']),
        x: z.number(),
        y: z.number(),
        distance: z.number(),
        direction: z.number().optional(),
        angle: z.number().optional(),
        width: z.number().optional(),
        fillColor: z.string().optional(),
      })
      .parse(args);
    return this.run(
      'createMeasuredTemplate',
      params,
      'create-measured-template',
      'Template',
      'templateId'
    );
  }

  async handleCreateNote(args: any): Promise<any> {
    const params = z
      .object({
        sceneId: z.string().optional(),
        x: z.number(),
        y: z.number(),
        journalId: z.string().optional(),
        journalName: z.string().optional(),
        text: z.string().optional(),
        icon: z.string().optional(),
        iconSize: z.number().optional(),
        fontSize: z.number().optional(),
      })
      .parse(args);
    return this.run('createNote', params, 'create-note', 'Note', 'noteId');
  }

  async handleCreateDrawing(args: any): Promise<any> {
    const params = z
      .object({
        sceneId: z.string().optional(),
        type: z.enum(['rectangle', 'ellipse', 'polygon', 'text']).optional(),
        x: z.number(),
        y: z.number(),
        width: z.number().optional(),
        height: z.number().optional(),
        text: z.string().optional(),
        points: z.array(z.array(z.number())).optional(),
        fillColor: z.string().optional(),
        strokeColor: z.string().optional(),
        fillAlpha: z.number().optional(),
      })
      .parse(args);
    return this.run('createDrawing', params, 'create-drawing', 'Drawing', 'drawingId');
  }
}
