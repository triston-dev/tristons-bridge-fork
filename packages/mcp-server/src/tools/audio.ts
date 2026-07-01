import { z } from 'zod';
import { FoundryClient } from '../foundry-client.js';
import { Logger } from '../logger.js';
import { ErrorHandler } from '../utils/error-handler.js';
import { fq } from '../constants.js';

export interface AudioToolsOptions {
  foundryClient: FoundryClient;
  logger: Logger;
}

/**
 * Playlist / ambiance control. Playback broadcasts to all connected clients (native Foundry
 * behavior). GM-gated on the Foundry side.
 */
export class AudioTools {
  private foundryClient: FoundryClient;
  private logger: Logger;
  private errorHandler: ErrorHandler;

  constructor({ foundryClient, logger }: AudioToolsOptions) {
    this.foundryClient = foundryClient;
    this.logger = logger.child({ component: 'AudioTools' });
    this.errorHandler = new ErrorHandler(this.logger);
  }

  getToolDefinitions() {
    return [
      {
        name: 'list-playlists',
        description: 'List playlists with their sounds and current playing state.',
        inputSchema: { type: 'object', properties: {} },
      },
      {
        name: 'play-playlist',
        description:
          'Start a playlist (by id or name). Optionally play just one sound within it (by soundId or soundName) instead of the whole playlist.',
        inputSchema: {
          type: 'object',
          properties: {
            playlistId: { type: 'string', description: 'Playlist ID.' },
            playlistName: {
              type: 'string',
              description: 'Playlist name (used if playlistId omitted).',
            },
            soundId: { type: 'string', description: 'Play only this sound in the playlist.' },
            soundName: { type: 'string', description: 'Play only the sound with this name.' },
          },
        },
      },
      {
        name: 'stop-playlist',
        description:
          'Stop a playlist (by id or name), or stop all currently playing playlists if none is specified.',
        inputSchema: {
          type: 'object',
          properties: {
            playlistId: { type: 'string', description: 'Playlist ID to stop.' },
            playlistName: { type: 'string', description: 'Playlist name to stop.' },
            all: { type: 'boolean', description: 'Stop every currently playing playlist.' },
          },
        },
      },
      {
        name: 'set-playlist-volume',
        description: 'Set the volume (0.0-1.0) for all sounds in a playlist (by id or name).',
        inputSchema: {
          type: 'object',
          properties: {
            playlistId: { type: 'string', description: 'Playlist ID.' },
            playlistName: {
              type: 'string',
              description: 'Playlist name (used if playlistId omitted).',
            },
            volume: { type: 'number', description: 'Volume from 0.0 (silent) to 1.0 (full).' },
          },
          required: ['volume'],
        },
      },
    ];
  }

  async handleListPlaylists(args: any): Promise<any> {
    z.object({}).parse(args ?? {});
    try {
      const result = await this.foundryClient.query(fq('listPlaylists'), {});
      return { success: true, playlists: result };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'list-playlists', 'playlist read');
    }
  }

  async handlePlayPlaylist(args: any): Promise<any> {
    const schema = z.object({
      playlistId: z.string().optional(),
      playlistName: z.string().optional(),
      soundId: z.string().optional(),
      soundName: z.string().optional(),
    });
    const params = schema.parse(args);
    try {
      const result = await this.foundryClient.query(fq('playPlaylist'), params);
      return { success: result.success, message: `🎵 Playing ${result.playing}.` };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'play-playlist', 'playlist play');
    }
  }

  async handleStopPlaylist(args: any): Promise<any> {
    const schema = z.object({
      playlistId: z.string().optional(),
      playlistName: z.string().optional(),
      all: z.boolean().optional(),
    });
    const params = schema.parse(args);
    try {
      const result = await this.foundryClient.query(fq('stopPlaylist'), params);
      const stopped =
        result.stoppedCount != null ? `${result.stoppedCount} playlist(s)` : 'playlist';
      return { success: result.success, message: `⏹️ Stopped ${stopped}.` };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'stop-playlist', 'playlist stop');
    }
  }

  async handleSetPlaylistVolume(args: any): Promise<any> {
    const schema = z.object({
      playlistId: z.string().optional(),
      playlistName: z.string().optional(),
      volume: z.number().min(0).max(1),
    });
    const params = schema.parse(args);
    try {
      const result = await this.foundryClient.query(fq('setPlaylistVolume'), params);
      return { success: result.success, message: `🔊 Volume set to ${result.volume}.` };
    } catch (error) {
      this.errorHandler.handleToolError(error, 'set-playlist-volume', 'playlist volume');
    }
  }
}
