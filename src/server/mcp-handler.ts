import crypto from 'node:crypto';
import { z } from 'zod';
import { MCP_TOOL_DEFINITIONS } from '../../apps/mcp-server/src/index.ts';
import { androidRuntime } from './android-runtime.ts';
import {
  getWorkspaceDeviceById,
  listWorkspaceDevices,
  recordUsageLog,
  updateDeviceRecord,
} from './db-service.ts';

const STREAM_SIGNING_SECRET =
  process.env['STREAM_SIGNING_SECRET'] || crypto.randomBytes(32).toString('hex');

export interface McpAuthContext {
  workspaceId: string;
  actor: 'human' | 'ai_agent';
  mcpKeyId: string | null;
  scopedDeviceIds: string[] | null;
  origin: string;
}

export function createEphemeralStreamToken(params: {
  workspaceId: string;
  deviceId: string;
  ttlSeconds?: number;
}): { token: string; expiresAt: string } {
  const exp = Math.floor(Date.now() / 1000) + (params.ttlSeconds ?? 900);
  const payload = Buffer.from(
    JSON.stringify({ w: params.workspaceId, d: params.deviceId, exp }),
    'utf8',
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', STREAM_SIGNING_SECRET)
    .update(payload)
    .digest('base64url');
  return {
    token: `${payload}.${sig}`,
    expiresAt: new Date(exp * 1000).toISOString(),
  };
}

export function verifyEphemeralStreamToken(
  token: string,
  expectedDeviceId: string,
): { workspaceId: string; deviceId: string } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', STREAM_SIGNING_SECRET)
    .update(payload)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      w?: string;
      d?: string;
      exp?: number;
    };
    if (!parsed.w || !parsed.d || !parsed.exp) return null;
    if (parsed.exp < Math.floor(Date.now() / 1000)) return null;
    if (parsed.d !== expectedDeviceId) return null;
    return { workspaceId: parsed.w, deviceId: parsed.d };
  } catch {
    return null;
  }
}

function validateApkPackageOrUrl(value: string, action: string): void {
  if (action === 'install' && /^https?:\/\//i.test(value)) {
    let parsed: URL;
    try {
      parsed = new URL(value);
    } catch {
      throw new Error('Invalid APK URL format.');
    }
    if (parsed.protocol !== 'https:') {
      throw new Error('APK downloads must use HTTPS.');
    }
    const host = parsed.hostname.toLowerCase();
    const blockedHostPatterns = [
      /^localhost$/,
      /^127\./,
      /^10\./,
      /^192\.168\./,
      /^169\.254\./,
      /^0\./,
      /^\[?::1\]?$/,
      /^172\.(1[6-9]|2\d|3[01])\./,
      /metadata\.google\.internal$/,
    ];
    if (blockedHostPatterns.some((re) => re.test(host))) {
      throw new Error('Blocked private or metadata destination host.');
    }
  } else if (/^(javascript|data|file):/i.test(value)) {
    throw new Error('Unsupported URI scheme.');
  }
}

function assertDeviceScope(ctx: McpAuthContext, deviceId: string) {
  if (ctx.scopedDeviceIds && ctx.scopedDeviceIds.length > 0) {
    if (!ctx.scopedDeviceIds.includes(deviceId)) {
      throw new Error(`API key is not scoped to device ${deviceId}.`);
    }
  }
}

const observeSchema = z.object({
  device_id: z.string().uuid(),
  mode: z.enum(['annotated', 'raw', 'ui_tree']).default('annotated'),
  max_fps: z.number().min(0.5).max(10).default(2),
});

const waitChangeSchema = z.object({
  device_id: z.string().uuid(),
  timeout_ms: z.number().min(250).max(10000).default(3000),
  min_diff_pct: z.number().min(0.5).max(100).default(2.0),
});

const tapSchema = z.object({
  device_id: z.string().uuid(),
  x: z.number().min(0).max(1080),
  y: z.number().min(0).max(2400),
});

const tapMarkSchema = z.object({
  device_id: z.string().uuid(),
  mark_id: z.number().int().min(1),
});

const inputTextSchema = z.object({
  device_id: z.string().uuid(),
  text: z.string().min(1).max(500),
  press_enter: z.boolean().default(false),
});

const keyEventSchema = z.object({
  device_id: z.string().uuid(),
  keycode: z.enum(['HOME', 'BACK', 'APP_SWITCH', 'VOLUME_UP', 'VOLUME_DOWN', 'POWER', 'ENTER']),
});

const swipeSchema = z.object({
  device_id: z.string().uuid(),
  start_x: z.number().min(0).max(1080),
  start_y: z.number().min(0).max(2400),
  end_x: z.number().min(0).max(1080),
  end_y: z.number().min(0).max(2400),
  duration_ms: z.number().min(50).max(2000).default(320),
});

const manageAppSchema = z.object({
  device_id: z.string().uuid(),
  action: z.enum(['install', 'launch', 'force_stop', 'clear_data']),
  package_or_url: z.string().min(3).max(512),
});

const mockLocSchema = z.object({
  device_id: z.string().uuid(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

export async function listMcpResources(ctx: McpAuthContext) {
  const all = await listWorkspaceDevices(ctx.workspaceId);
  const allowed =
    ctx.scopedDeviceIds && ctx.scopedDeviceIds.length > 0
      ? all.filter((d) => ctx.scopedDeviceIds!.includes(d.id))
      : all;

  return allowed.flatMap((d) => [
    {
      uri: `android://devices/${d.id}/screen/live`,
      name: `${d.name} · Live Screen Subscription`,
      mimeType: 'application/json',
      description:
        'Subscribable MCP resource emitting notifications/resources/updated when perceptual frame diff exceeds threshold.',
    },
    {
      uri: `android://devices/${d.id}/stream/webrtc`,
      name: `${d.name} · WebRTC / WebSocket Vision Stream`,
      mimeType: 'application/json',
      description:
        'Returns short-lived signed WebSocket & WebRTC vision stream credentials for continuous multimodal model ingestion.',
    },
  ]);
}

export async function readMcpResource(ctx: McpAuthContext, uri: string) {
  const screenMatch = /^android:\/\/devices\/([0-9a-f-]{36})\/screen\/live$/i.exec(uri);
  if (screenMatch) {
    const deviceId = screenMatch[1];
    assertDeviceScope(ctx, deviceId);
    const device = await getWorkspaceDeviceById(ctx.workspaceId, deviceId);
    if (!device) throw new Error('Device not found in workspace.');

    androidRuntime.ensureDevice(device.id, { mockLat: device.mockLat, mockLng: device.mockLng });
    const frame = androidRuntime.getLatestFrame(device.id);
    const frameBase64 = androidRuntime.renderSvgSnapshotBase64(device.id, device.somOverlayEnabled);

    return {
      uri,
      mimeType: 'application/json',
      text: JSON.stringify({
        device_id: device.id,
        sequence: frame.sequence,
        timestamp_ms: frame.timestampMs,
        diff_pct: frame.diffPct,
        effective_fps: frame.effectiveFps,
        screen: frame.screen,
        mime_type: 'image/svg+xml',
        frame_base64: frameBase64,
        marks: frame.marks,
      }),
    };
  }

  const streamMatch = /^android:\/\/devices\/([0-9a-f-]{36})\/stream\/webrtc$/i.exec(uri);
  if (streamMatch) {
    const deviceId = streamMatch[1];
    assertDeviceScope(ctx, deviceId);
    const device = await getWorkspaceDeviceById(ctx.workspaceId, deviceId);
    if (!device) throw new Error('Device not found in workspace.');

    const { token, expiresAt } = createEphemeralStreamToken({
      workspaceId: ctx.workspaceId,
      deviceId: device.id,
    });
    const wsProtocol = ctx.origin.startsWith('https') ? 'wss' : 'ws';
    const hostPart = ctx.origin.replace(/^https?:\/\//, '');

    return {
      uri,
      mimeType: 'application/json',
      text: JSON.stringify({
        device_id: device.id,
        websocket_vision_url: `${wsProtocol}://${hostPart}/stream/agent/${device.id}?token=${token}`,
        webrtc_signaling_url: `${wsProtocol}://${hostPart}/stream/agent/${device.id}?mode=webrtc&token=${token}`,
        expires_at: expiresAt,
        adaptive_fps: {
          idle_fps: 0.5,
          burst_fps: 8.0,
          max_vlm_edge_px: 720,
        },
      }),
    };
  }

  throw new Error(`Unsupported MCP resource URI: ${uri}`);
}

export async function executeMcpTool(
  ctx: McpAuthContext,
  toolName: string,
  rawArgs: Record<string, unknown>,
) {
  const startedAt = Date.now();

  if (toolName === 'list_devices') {
    const all = await listWorkspaceDevices(ctx.workspaceId);
    const allowed =
      ctx.scopedDeviceIds && ctx.scopedDeviceIds.length > 0
        ? all.filter((d) => ctx.scopedDeviceIds!.includes(d.id))
        : all;

    const result = {
      devices: allowed.map((d) => ({
        device_id: d.id,
        name: d.name,
        status: d.status,
        android_version: d.androidVersion,
        arch: d.arch,
        resolution: d.resolution,
        proxy: d.proxy
          ? {
              label: d.proxy.label,
              protocol: d.proxy.protocol,
              exit_ip: d.proxy.exitIp,
              country_code: d.proxy.countryCode,
              status: d.proxy.status,
            }
          : null,
        agent_locked_by: d.agentLockedBy,
        resources: {
          live_screen: `android://devices/${d.id}/screen/live`,
          webrtc_stream: `android://devices/${d.id}/stream/webrtc`,
        },
      })),
    };

    await recordUsageLog({
      workspaceId: ctx.workspaceId,
      mcpKeyId: ctx.mcpKeyId,
      eventType: 'mcp_tool_call',
      toolName,
      actor: ctx.actor,
      latencyMs: Date.now() - startedAt,
      metadata: { count: result.devices.length },
    });
    return result;
  }

  const verifyDeviceAccess = async (deviceId: string) => {
    assertDeviceScope(ctx, deviceId);
    const device = await getWorkspaceDeviceById(ctx.workspaceId, deviceId);
    if (!device) {
      throw new Error(`Device ${deviceId} not found in workspace.`);
    }
    if (device.status !== 'running') {
      throw new Error(`Device ${device.name} is currently ${device.status}. Start it first.`);
    }
    androidRuntime.ensureDevice(device.id, { mockLat: device.mockLat, mockLng: device.mockLng });
    return device;
  };

  if (toolName === 'observe_screen') {
    const args = observeSchema.parse(rawArgs);
    const device = await verifyDeviceAccess(args.device_id);
    const frame = androidRuntime.getLatestFrame(device.id);
    const latencyMs = Math.max(8, Date.now() - startedAt);

    await recordUsageLog({
      workspaceId: ctx.workspaceId,
      deviceId: device.id,
      mcpKeyId: ctx.mcpKeyId,
      eventType: 'mcp_tool_call',
      toolName,
      actor: ctx.actor,
      latencyMs,
      frameDiffPct: frame.diffPct,
      metadata: { mode: args.mode, max_fps: args.max_fps, marks: frame.marks.length },
    });

    if (args.mode === 'ui_tree') {
      return {
        device_id: device.id,
        screen: frame.screen,
        sequence: frame.sequence,
        latency_ms: latencyMs,
        marks: frame.marks,
      };
    }

    return {
      device_id: device.id,
      screen: frame.screen,
      sequence: frame.sequence,
      timestamp_ms: frame.timestampMs,
      diff_pct: frame.diffPct,
      effective_fps: Math.min(args.max_fps, frame.effectiveFps),
      latency_ms: latencyMs,
      mime_type: 'image/svg+xml',
      frame_base64: androidRuntime.renderSvgSnapshotBase64(device.id, args.mode === 'annotated'),
      marks: args.mode === 'annotated' ? frame.marks : [],
    };
  }

  if (toolName === 'wait_for_screen_change') {
    const args = waitChangeSchema.parse(rawArgs);
    const device = await verifyDeviceAccess(args.device_id);
    const waitResult = await androidRuntime.waitForScreenChange(
      device.id,
      args.timeout_ms,
      args.min_diff_pct,
    );

    await recordUsageLog({
      workspaceId: ctx.workspaceId,
      deviceId: device.id,
      mcpKeyId: ctx.mcpKeyId,
      eventType: 'mcp_tool_call',
      toolName,
      actor: ctx.actor,
      latencyMs: waitResult.waitedMs,
      frameDiffPct: waitResult.frame.diffPct,
      metadata: { changed: waitResult.changed, min_diff_pct: args.min_diff_pct },
    });

    return {
      device_id: device.id,
      changed: waitResult.changed,
      waited_ms: waitResult.waitedMs,
      sequence: waitResult.frame.sequence,
      diff_pct: waitResult.frame.diffPct,
      screen: waitResult.frame.screen,
      marks: waitResult.frame.marks,
    };
  }

  if (toolName === 'tap') {
    const args = tapSchema.parse(rawArgs);
    const device = await verifyDeviceAccess(args.device_id);
    const frame = androidRuntime.tap(device.id, args.x, args.y, ctx.actor);
    const latencyMs = Math.max(12, Date.now() - startedAt);
    await recordUsageLog({
      workspaceId: ctx.workspaceId,
      deviceId: device.id,
      mcpKeyId: ctx.mcpKeyId,
      eventType: 'mcp_tool_call',
      toolName,
      actor: ctx.actor,
      latencyMs,
      frameDiffPct: frame.diffPct,
      metadata: { x: args.x, y: args.y, screen: frame.screen },
    });
    return { ok: true, screen: frame.screen, sequence: frame.sequence, diff_pct: frame.diffPct, toast: frame.state.toastMessage };
  }

  if (toolName === 'tap_mark') {
    const args = tapMarkSchema.parse(rawArgs);
    const device = await verifyDeviceAccess(args.device_id);
    const frame = androidRuntime.tapMark(device.id, args.mark_id, ctx.actor);
    const latencyMs = Math.max(11, Date.now() - startedAt);
    await recordUsageLog({
      workspaceId: ctx.workspaceId,
      deviceId: device.id,
      mcpKeyId: ctx.mcpKeyId,
      eventType: 'mcp_tool_call',
      toolName,
      actor: ctx.actor,
      latencyMs,
      frameDiffPct: frame.diffPct,
      metadata: { mark_id: args.mark_id, screen: frame.screen },
    });
    return {
      ok: true,
      mark_id: args.mark_id,
      screen: frame.screen,
      sequence: frame.sequence,
      diff_pct: frame.diffPct,
      toast: frame.state.toastMessage,
      marks: frame.marks,
    };
  }

  if (toolName === 'input_text') {
    const args = inputTextSchema.parse(rawArgs);
    const device = await verifyDeviceAccess(args.device_id);
    const frame = androidRuntime.inputText(device.id, args.text, args.press_enter, ctx.actor);
    const latencyMs = Math.max(14, Date.now() - startedAt);
    await recordUsageLog({
      workspaceId: ctx.workspaceId,
      deviceId: device.id,
      mcpKeyId: ctx.mcpKeyId,
      eventType: 'mcp_tool_call',
      toolName,
      actor: ctx.actor,
      latencyMs,
      frameDiffPct: frame.diffPct,
      metadata: { length: args.text.length, press_enter: args.press_enter },
    });
    return { ok: true, screen: frame.screen, sequence: frame.sequence, toast: frame.state.toastMessage };
  }

  if (toolName === 'key_event') {
    const args = keyEventSchema.parse(rawArgs);
    const device = await verifyDeviceAccess(args.device_id);
    const frame = androidRuntime.keyEvent(device.id, args.keycode, ctx.actor);
    const latencyMs = Math.max(9, Date.now() - startedAt);
    await recordUsageLog({
      workspaceId: ctx.workspaceId,
      deviceId: device.id,
      mcpKeyId: ctx.mcpKeyId,
      eventType: 'mcp_tool_call',
      toolName,
      actor: ctx.actor,
      latencyMs,
      frameDiffPct: frame.diffPct,
      metadata: { keycode: args.keycode, screen: frame.screen },
    });
    return { ok: true, keycode: args.keycode, screen: frame.screen, sequence: frame.sequence };
  }

  if (toolName === 'swipe') {
    const args = swipeSchema.parse(rawArgs);
    const device = await verifyDeviceAccess(args.device_id);
    const frame = androidRuntime.swipe(
      device.id,
      args.start_x,
      args.start_y,
      args.end_x,
      args.end_y,
      args.duration_ms,
      ctx.actor,
    );
    const latencyMs = Math.max(16, Date.now() - startedAt);
    await recordUsageLog({
      workspaceId: ctx.workspaceId,
      deviceId: device.id,
      mcpKeyId: ctx.mcpKeyId,
      eventType: 'mcp_tool_call',
      toolName,
      actor: ctx.actor,
      latencyMs,
      frameDiffPct: frame.diffPct,
      metadata: { start: [args.start_x, args.start_y], end: [args.end_x, args.end_y] },
    });
    return { ok: true, scroll_y: frame.state.scrollY, sequence: frame.sequence, diff_pct: frame.diffPct };
  }

  if (toolName === 'manage_app') {
    const args = manageAppSchema.parse(rawArgs);
    validateApkPackageOrUrl(args.package_or_url, args.action);
    const device = await verifyDeviceAccess(args.device_id);
    const frame = androidRuntime.manageApp(device.id, args.action, args.package_or_url, ctx.actor);
    const latencyMs = Math.max(24, Date.now() - startedAt);
    await recordUsageLog({
      workspaceId: ctx.workspaceId,
      deviceId: device.id,
      mcpKeyId: ctx.mcpKeyId,
      eventType: 'mcp_tool_call',
      toolName,
      actor: ctx.actor,
      latencyMs,
      frameDiffPct: frame.diffPct,
      metadata: { action: args.action, target: args.package_or_url },
    });
    return {
      ok: true,
      action: args.action,
      target: args.package_or_url,
      installed_apps: frame.state.installedApps,
      toast: frame.state.toastMessage,
    };
  }

  if (toolName === 'set_mock_location') {
    const args = mockLocSchema.parse(rawArgs);
    const device = await verifyDeviceAccess(args.device_id);
    const frame = androidRuntime.setMockLocation(device.id, args.lat, args.lng, ctx.actor);
    await updateDeviceRecord(ctx.workspaceId, device.id, {
      mockLat: args.lat,
      mockLng: args.lng,
    });
    const latencyMs = Math.max(15, Date.now() - startedAt);
    await recordUsageLog({
      workspaceId: ctx.workspaceId,
      deviceId: device.id,
      mcpKeyId: ctx.mcpKeyId,
      eventType: 'mcp_tool_call',
      toolName,
      actor: ctx.actor,
      latencyMs,
      frameDiffPct: frame.diffPct,
      metadata: { lat: args.lat, lng: args.lng },
    });
    return { ok: true, lat: args.lat, lng: args.lng, sequence: frame.sequence };
  }

  throw new Error(`Unknown MCP tool: ${toolName}`);
}

export async function handleMcpJsonRpc(
  ctx: McpAuthContext,
  body: { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> },
) {
  const id = body.id ?? null;
  const method = body.method ?? '';
  const params = body.params ?? {};

  try {
    if (method === 'initialize') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: '2025-03-26',
          capabilities: {
            tools: {},
            resources: { subscribe: true, listChanged: true },
          },
          serverInfo: {
            name: 'droidgrid-mcp-server',
            version: '1.0.0',
          },
        },
      };
    }

    if (method === 'tools/list') {
      return {
        jsonrpc: '2.0',
        id,
        result: { tools: MCP_TOOL_DEFINITIONS },
      };
    }

    if (method === 'resources/list') {
      const resources = await listMcpResources(ctx);
      return { jsonrpc: '2.0', id, result: { resources } };
    }

    if (method === 'resources/read') {
      const uri = String(params['uri'] ?? '');
      const content = await readMcpResource(ctx, uri);
      return { jsonrpc: '2.0', id, result: { contents: [content] } };
    }

    if (method === 'resources/subscribe') {
      const uri = String(params['uri'] ?? '');
      // Validate access before confirming subscription
      await readMcpResource(ctx, uri);
      return { jsonrpc: '2.0', id, result: { subscribed: true, uri } };
    }

    if (method === 'tools/call') {
      const name = String(params['name'] ?? '');
      const args = (params['arguments'] as Record<string, unknown>) ?? {};
      const data = await executeMcpTool(ctx, name, args);
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
          structuredContent: data,
        },
      };
    }

    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'MCP execution error';
    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32000, message },
    };
  }
}
