/**
 * Standalone Compliant MCP Server for DroidGrid (/apps/mcp-server)
 * Implements Model Context Protocol over Streamable HTTP / SSE with:
 * - Scoped Bearer API key authentication
 * - Live subscribable resource: android://devices/{device_id}/screen/live
 * - WebRTC/WebSocket stream descriptor: android://devices/{device_id}/stream/webrtc
 * - Tools: list_devices, observe_screen, wait_for_screen_change, tap, tap_mark,
 *          input_text, key_event, swipe, manage_app, set_mock_location
 */

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import {
  CallToolRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema,
  SubscribeRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';

export const MCP_TOOL_DEFINITIONS = [
  {
    name: 'list_devices',
    description:
      'Return active virtual Android instances, Android version, IP/proxy status, and active stream endpoints.',
    inputSchema: {
      type: 'object' as const,
      properties: {},
    },
  },
  {
    name: 'observe_screen',
    description:
      'Capture the latest frame from the ring buffer immediately (sub-50ms) with optional Set-of-Mark numbered bounding boxes overlaid on clickable elements, paired with a compact element index map.',
    inputSchema: {
      type: 'object' as const,
      properties: {
        device_id: { type: 'string', description: 'Target virtual Android device UUID' },
        mode: {
          type: 'string',
          enum: ['annotated', 'raw', 'ui_tree'],
          default: 'annotated',
        },
        max_fps: { type: 'number', minimum: 0.5, maximum: 10, default: 2 },
      },
      required: ['device_id'],
    },
  },
  {
    name: 'wait_for_screen_change',
    description:
      'Block until the live framebuffer detects a visual state transition and return the new frame immediately.',
    inputSchema: {
      type: 'object' as const,
      properties: {
        device_id: { type: 'string' },
        timeout_ms: { type: 'number', minimum: 250, maximum: 15000, default: 5000 },
        min_diff_pct: { type: 'number', minimum: 0.5, maximum: 100, default: 2.0 },
      },
      required: ['device_id'],
    },
  },
  {
    name: 'tap',
    description: 'Tap raw screen coordinates (1080x2400 virtual canvas) on the target device.',
    inputSchema: {
      type: 'object' as const,
      properties: {
        device_id: { type: 'string' },
        x: { type: 'number', minimum: 0, maximum: 1080 },
        y: { type: 'number', minimum: 0, maximum: 2400 },
      },
      required: ['device_id', 'x', 'y'],
    },
  },
  {
    name: 'tap_mark',
    description: 'Tap a numbered Set-of-Mark interactive element directly from the live visual feed.',
    inputSchema: {
      type: 'object' as const,
      properties: {
        device_id: { type: 'string' },
        mark_id: { type: 'number', minimum: 1 },
      },
      required: ['device_id', 'mark_id'],
    },
  },
  {
    name: 'input_text',
    description: 'Type text into the currently focused field on the virtual Android device.',
    inputSchema: {
      type: 'object' as const,
      properties: {
        device_id: { type: 'string' },
        text: { type: 'string', maxLength: 500 },
        press_enter: { type: 'boolean', default: false },
      },
      required: ['device_id', 'text'],
    },
  },
  {
    name: 'key_event',
    description: 'Trigger Android hardware keycodes (HOME, BACK, APP_SWITCH, VOLUME_UP, VOLUME_DOWN, POWER).',
    inputSchema: {
      type: 'object' as const,
      properties: {
        device_id: { type: 'string' },
        keycode: {
          type: 'string',
          enum: ['HOME', 'BACK', 'APP_SWITCH', 'VOLUME_UP', 'VOLUME_DOWN', 'POWER', 'ENTER'],
        },
      },
      required: ['device_id', 'keycode'],
    },
  },
  {
    name: 'swipe',
    description: 'Perform a scroll or swipe gesture between two coordinate points.',
    inputSchema: {
      type: 'object' as const,
      properties: {
        device_id: { type: 'string' },
        start_x: { type: 'number', minimum: 0, maximum: 1080 },
        start_y: { type: 'number', minimum: 0, maximum: 2400 },
        end_x: { type: 'number', minimum: 0, maximum: 1080 },
        end_y: { type: 'number', minimum: 0, maximum: 2400 },
        duration_ms: { type: 'number', minimum: 50, maximum: 2000, default: 320 },
      },
      required: ['device_id', 'start_x', 'start_y', 'end_x', 'end_y'],
    },
  },
  {
    name: 'manage_app',
    description: 'Install an APK from an HTTPS URL, launch a package, force-stop, or clear app data.',
    inputSchema: {
      type: 'object' as const,
      properties: {
        device_id: { type: 'string' },
        action: {
          type: 'string',
          enum: ['install', 'launch', 'force_stop', 'clear_data'],
        },
        package_or_url: { type: 'string', minLength: 3, maxLength: 512 },
      },
      required: ['device_id', 'action', 'package_or_url'],
    },
  },
  {
    name: 'set_mock_location',
    description: 'Spoof GPS latitude and longitude on the virtual Android instance in real time.',
    inputSchema: {
      type: 'object' as const,
      properties: {
        device_id: { type: 'string' },
        lat: { type: 'number', minimum: -90, maximum: 90 },
        lng: { type: 'number', minimum: -180, maximum: 180 },
      },
      required: ['device_id', 'lat', 'lng'],
    },
  },
];

export function createDroidGridMcpServer(handlers: {
  listResources: () => Promise<Array<{ uri: string; name: string; mimeType: string; description: string }>>;
  readResource: (uri: string) => Promise<{ uri: string; mimeType: string; text: string }>;
  subscribeResource: (uri: string) => Promise<void>;
  callTool: (name: string, args: Record<string, unknown>) => Promise<Record<string, unknown>>;
}) {
  const server = new Server(
    { name: 'droidgrid-mcp-server', version: '1.0.0' },
    {
      capabilities: {
        tools: {},
        resources: { subscribe: true, listChanged: true },
      },
    },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: MCP_TOOL_DEFINITIONS,
  }));

  server.setRequestHandler(ListResourcesRequestSchema, async () => ({
    resources: await handlers.listResources(),
  }));

  server.setRequestHandler(ReadResourceRequestSchema, async (req) => {
    const content = await handlers.readResource(req.params.uri);
    return { contents: [content] };
  });

  server.setRequestHandler(SubscribeRequestSchema, async (req) => {
    await handlers.subscribeResource(req.params.uri);
    return {};
  });

  server.setRequestHandler(CallToolRequestSchema, async (req) => {
    const result = await handlers.callTool(
      req.params.name,
      (req.params.arguments as Record<string, unknown>) ?? {},
    );
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(result, null, 2),
        },
      ],
    };
  });

  return server;
}
