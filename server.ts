import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import { z } from 'zod';
import { adminAuth } from './src/lib/firebase-admin.ts';
import { requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import { androidRuntime, type RingBufferFrame } from './src/server/android-runtime.ts';
import {
  bootstrapUserWorkspace,
  createDeviceRecord,
  createMcpApiKey,
  createProxyRecord,
  deleteDeviceRecord,
  deleteProxyRecord,
  getWorkspaceDeviceById,
  listMcpKeys,
  listProxies,
  listTemplates,
  listUsageLogs,
  listWorkspaceDevices,
  recordUsageLog,
  revokeMcpApiKey,
  updateDeviceRecord,
  verifyMcpApiKey,
} from './src/server/db-service.ts';
import {
  createEphemeralStreamToken,
  executeMcpTool,
  handleMcpJsonRpc,
  verifyEphemeralStreamToken,
  type McpAuthContext,
} from './src/server/mcp-handler.ts';

const PORT = 3000;
const WORKSPACE_ROOT = process.cwd();

const INFRA_FILE_ALLOWLIST: Record<string, { label: string; category: string; relPath: string; language: string }> = {
  compose: {
    label: 'docker-compose.yml',
    category: 'Monorepo & Dev Stack',
    relPath: 'docker-compose.yml',
    language: 'yaml',
  },
  schema: {
    label: 'src/db/schema.ts',
    category: 'PostgreSQL + Drizzle ORM',
    relPath: 'src/db/schema.ts',
    language: 'typescript',
  },
  redroidDockerfile: {
    label: 'infra/docker-redroid/Dockerfile',
    category: 'Redroid Android 14 Runtime',
    relPath: 'infra/docker-redroid/Dockerfile',
    language: 'dockerfile',
  },
  redroidEntrypoint: {
    label: 'infra/docker-redroid/entrypoint.sh',
    category: 'Redroid Android 14 Runtime',
    relPath: 'infra/docker-redroid/entrypoint.sh',
    language: 'bash',
  },
  redroidIptables: {
    label: 'infra/docker-redroid/iptables-isolation.sh',
    category: 'Container Network Isolation',
    relPath: 'infra/docker-redroid/iptables-isolation.sh',
    language: 'bash',
  },
  visionRingBuffer: {
    label: 'apps/vision-streamer/ring_buffer.py',
    category: 'Live Vision & SoM Pipeline',
    relPath: 'apps/vision-streamer/ring_buffer.py',
    language: 'python',
  },
  visionSom: {
    label: 'apps/vision-streamer/som_annotator.py',
    category: 'Live Vision & SoM Pipeline',
    relPath: 'apps/vision-streamer/som_annotator.py',
    language: 'python',
  },
  visionMain: {
    label: 'apps/vision-streamer/main.py',
    category: 'Live Vision & SoM Pipeline',
    relPath: 'apps/vision-streamer/main.py',
    language: 'python',
  },
  orchestrator: {
    label: 'apps/orchestrator/src/provisioner.ts',
    category: 'Orchestrator & ZFS CoW',
    relPath: 'apps/orchestrator/src/provisioner.ts',
    language: 'typescript',
  },
  mcpServer: {
    label: 'apps/mcp-server/src/index.ts',
    category: 'MCP Server SDK',
    relPath: 'apps/mcp-server/src/index.ts',
    language: 'typescript',
  },
};

function getOrigin(req: Request): string {
  const proto = (req.headers['x-forwarded-proto'] as string)?.split(',')[0] || req.protocol || 'http';
  const host = (req.headers['x-forwarded-host'] as string)?.split(',')[0] || req.headers.host || `localhost:${PORT}`;
  return `${proto}://${host}`;
}

async function resolveAuthedWorkspace(req: AuthRequest) {
  const uid = req.user!.uid;
  const email = req.user!.email ?? `${uid}@droidgrid.local`;
  const displayName = req.user!.name ?? email.split('@')[0];
  const avatarUrl = req.user!.picture ?? null;
  return bootstrapUserWorkspace({ uid, email, displayName, avatarUrl });
}

async function resolveMcpAuth(req: Request): Promise<McpAuthContext | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) return null;
  const origin = getOrigin(req);

  // Scoped MCP API key path (for external agents: Claude Desktop, Cursor, Gemini Live)
  if (token.startsWith('dg_mcp_live_')) {
    const keyRecord = await verifyMcpApiKey(token);
    if (!keyRecord) return null;
    return {
      workspaceId: keyRecord.workspaceId,
      actor: 'ai_agent',
      mcpKeyId: keyRecord.id,
      scopedDeviceIds: keyRecord.scopedDeviceIds ?? null,
      origin,
    };
  }

  // Firebase ID Token path (for signed-in console inspector playground)
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const { workspace } = await bootstrapUserWorkspace({
      uid: decoded.uid,
      email: decoded.email ?? `${decoded.uid}@droidgrid.local`,
      displayName: decoded.name,
      avatarUrl: decoded.picture ?? null,
    });
    return {
      workspaceId: workspace.id,
      actor: 'ai_agent',
      mcpKeyId: null,
      scopedDeviceIds: null,
      origin,
    };
  } catch {
    return null;
  }
}

const createDeviceBodySchema = z.object({
  name: z.string().min(2).max(64).regex(/^[a-zA-Z0-9._ -]+$/),
  templateId: z.string().uuid().optional().nullable(),
  proxyId: z.string().uuid().optional().nullable(),
  androidVersion: z.enum(['13.0', '14.0']).default('14.0'),
  arch: z.enum(['arm64', 'x86_64']).default('arm64'),
  resolution: z.enum(['1080x2400', '1080x2340', '720x1600']).default('1080x2400'),
  dpi: z.number().int().min(240).max(560).default(420),
  mockLat: z.number().min(-90).max(90).default(37.7749),
  mockLng: z.number().min(-180).max(180).default(-122.4194),
});

const lifecycleBodySchema = z.object({
  action: z.enum([
    'start',
    'stop',
    'snapshot',
    'wipe',
    'lock',
    'unlock',
    'toggle_som',
    'set_fps_mode',
    'assign_proxy',
    'set_location',
  ]),
  agentName: z.string().max(64).optional(),
  somEnabled: z.boolean().optional(),
  fpsMode: z.enum(['adaptive', 'fixed_2fps', 'fixed_10fps']).optional(),
  proxyId: z.string().uuid().nullable().optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
});

const createProxyBodySchema = z.object({
  label: z.string().min(2).max(64),
  protocol: z.enum(['socks5', 'http']).default('socks5'),
  host: z.string().min(3).max(128),
  port: z.number().int().min(1).max(65535),
  username: z.string().max(64).optional(),
  exitIp: z.string().min(7).max(45),
  countryCode: z.string().min(2).max(2).default('US'),
  providerType: z.enum(['residential', 'mobile', 'datacenter']).default('residential'),
});

const createMcpKeyBodySchema = z.object({
  name: z.string().min(2).max(64),
  scopedDeviceIds: z.array(z.string().uuid()).nullable().default(null),
  scopes: z.array(z.string()).min(1).default(['screen:read', 'input:write', 'apps:manage']),
});

const humanInputBodySchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('tap'), x: z.number().min(0).max(1080), y: z.number().min(0).max(2400) }),
  z.object({ type: z.literal('tap_mark'), markId: z.number().int().min(1) }),
  z.object({ type: z.literal('input_text'), text: z.string().min(1).max(500), pressEnter: z.boolean().default(false) }),
  z.object({
    type: z.literal('key_event'),
    keycode: z.enum(['HOME', 'BACK', 'APP_SWITCH', 'VOLUME_UP', 'VOLUME_DOWN', 'POWER', 'ENTER']),
  }),
  z.object({
    type: z.literal('swipe'),
    startX: z.number().min(0).max(1080),
    startY: z.number().min(0).max(2400),
    endX: z.number().min(0).max(1080),
    endY: z.number().min(0).max(2400),
    durationMs: z.number().min(50).max(2000).default(320),
  }),
]);

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'droidgrid-control-plane' });
  });

  // 1. Workspace bootstrap (syncs Firebase Auth user + returns workspace, templates, devices, proxies, keys, logs)
  app.get('/api/workspace', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { user, workspace } = await resolveAuthedWorkspace(req);
      const [wsDevices, templates, wsProxies, keys, logs] = await Promise.all([
        listWorkspaceDevices(workspace.id),
        listTemplates(workspace.id),
        listProxies(workspace.id),
        listMcpKeys(workspace.id),
        listUsageLogs(workspace.id, undefined, 40),
      ]);

      // Warm up virtual runtime state for each device
      const devicesWithLive = wsDevices.map((d) => {
        androidRuntime.ensureDevice(d.id, { mockLat: d.mockLat, mockLng: d.mockLng });
        const frame = androidRuntime.getLatestFrame(d.id);
        return {
          ...d,
          live: {
            screen: frame.screen,
            sequence: frame.sequence,
            diffPct: frame.diffPct,
            effectiveFps: frame.effectiveFps,
            marksCount: frame.marks.length,
          },
        };
      });

      res.json({
        user: {
          id: user.id,
          email: user.email,
          displayName: user.displayName,
          avatarUrl: user.avatarUrl,
          planTier: user.planTier,
        },
        workspace,
        devices: devicesWithLive,
        templates,
        proxies: wsProxies,
        mcpKeys: keys,
        usageLogs: logs,
      });
    } catch (error) {
      console.error('GET /api/workspace failed:', error);
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to load workspace' });
    }
  });

  // 2. Provision new virtual Android container
  app.post('/api/devices', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const parsed = createDeviceBodySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid device configuration', details: parsed.error.flatten() });
        return;
      }
      const { workspace } = await resolveAuthedWorkspace(req);
      const created = await createDeviceRecord(workspace.id, workspace.maxDevices, parsed.data);
      androidRuntime.ensureDevice(created.id, { mockLat: created.mockLat, mockLng: created.mockLng });

      await recordUsageLog({
        workspaceId: workspace.id,
        deviceId: created.id,
        eventType: 'lifecycle_action',
        toolName: 'provision_device',
        actor: 'human',
        latencyMs: 920,
        metadata: { arch: created.arch, androidVersion: created.androidVersion, zfsVolume: created.zfsVolume },
      });

      res.status(201).json({ device: created });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to provision device';
      const status = message.includes('quota') ? 403 : 500;
      res.status(status).json({ error: message });
    }
  });

  // 3. Device lifecycle actions (start, stop, snapshot, wipe, lock/unlock, SoM overlay, adaptive FPS, proxy, GPS)
  app.post('/api/devices/:id/lifecycle', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const parsed = lifecycleBodySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid lifecycle request', details: parsed.error.flatten() });
        return;
      }
      const { workspace } = await resolveAuthedWorkspace(req);
      const deviceId = String(req.params['id']);
      const existing = await getWorkspaceDeviceById(workspace.id, deviceId);
      if (!existing) {
        res.status(404).json({ error: 'Device not found' });
        return;
      }

      const data = parsed.data;
      let patch: Parameters<typeof updateDeviceRecord>[2] = {};
      if (data.action === 'start') patch = { status: 'running' };
      else if (data.action === 'stop') patch = { status: 'stopped', agentLockedBy: null };
      else if (data.action === 'snapshot') patch = { lastSnapshotAt: new Date() };
      else if (data.action === 'wipe') {
        patch = { androidId: crypto.randomBytes(8).toString('hex'), lastSnapshotAt: null };
        androidRuntime.resetDeviceState(deviceId);
      } else if (data.action === 'lock') patch = { agentLockedBy: data.agentName || 'mcp-agent-session' };
      else if (data.action === 'unlock') patch = { agentLockedBy: null };
      else if (data.action === 'toggle_som') patch = { somOverlayEnabled: data.somEnabled ?? !existing.somOverlayEnabled };
      else if (data.action === 'set_fps_mode' && data.fpsMode) patch = { adaptiveFpsMode: data.fpsMode };
      else if (data.action === 'assign_proxy') patch = { proxyId: data.proxyId ?? null };
      else if (data.action === 'set_location' && data.lat !== undefined && data.lng !== undefined) {
        patch = { mockLat: data.lat, mockLng: data.lng };
        androidRuntime.setMockLocation(deviceId, data.lat, data.lng, 'human');
      }

      const updated = await updateDeviceRecord(workspace.id, deviceId, patch);
      await recordUsageLog({
        workspaceId: workspace.id,
        deviceId,
        eventType: 'lifecycle_action',
        toolName: data.action,
        actor: 'human',
        latencyMs: data.action === 'snapshot' ? 185 : 42,
        metadata: { action: data.action },
      });

      res.json({ device: updated, frame: androidRuntime.getLatestFrame(deviceId) });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Lifecycle action failed' });
    }
  });

  // 4. Delete device
  app.delete('/api/devices/:id', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { workspace } = await resolveAuthedWorkspace(req);
      const deviceId = String(req.params['id']);
      const deleted = await deleteDeviceRecord(workspace.id, deviceId);
      if (!deleted) {
        res.status(404).json({ error: 'Device not found' });
        return;
      }
      res.json({ deleted: true, id: deviceId });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Delete failed' });
    }
  });

  // 5. Device live state & ephemeral stream token
  app.get('/api/devices/:id/stream-token', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { workspace } = await resolveAuthedWorkspace(req);
      const deviceId = String(req.params['id']);
      const device = await getWorkspaceDeviceById(workspace.id, deviceId);
      if (!device) {
        res.status(404).json({ error: 'Device not found' });
        return;
      }
      androidRuntime.ensureDevice(device.id, { mockLat: device.mockLat, mockLng: device.mockLng });
      const { token, expiresAt } = createEphemeralStreamToken({ workspaceId: workspace.id, deviceId: device.id });
      const origin = getOrigin(req);
      const wsProto = origin.startsWith('https') ? 'wss' : 'ws';
      const host = origin.replace(/^https?:\/\//, '');

      res.json({
        token,
        expiresAt,
        wsUrl: `${wsProto}://${host}/stream/agent/${device.id}?token=${token}`,
        mcpUrl: `${origin}/api/mcp`,
        sseUrl: `${origin}/api/mcp/sse?device_id=${device.id}`,
        frame: androidRuntime.getLatestFrame(device.id),
      });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to issue stream token' });
    }
  });

  // 6. Human console interactive input (tap, tap_mark, input_text, key_event, swipe)
  app.post('/api/devices/:id/input', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const parsed = humanInputBodySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid input payload', details: parsed.error.flatten() });
        return;
      }
      const { workspace } = await resolveAuthedWorkspace(req);
      const deviceId = String(req.params['id']);
      const device = await getWorkspaceDeviceById(workspace.id, deviceId);
      if (!device) {
        res.status(404).json({ error: 'Device not found' });
        return;
      }
      if (device.status !== 'running') {
        res.status(409).json({ error: 'Device is stopped. Start it before sending input.' });
        return;
      }

      const startedAt = Date.now();
      const input = parsed.data;
      let frame: RingBufferFrame;
      if (input.type === 'tap') {
        frame = androidRuntime.tap(device.id, input.x, input.y, 'human');
      } else if (input.type === 'tap_mark') {
        frame = androidRuntime.tapMark(device.id, input.markId, 'human');
      } else if (input.type === 'input_text') {
        frame = androidRuntime.inputText(device.id, input.text, input.pressEnter, 'human');
      } else if (input.type === 'key_event') {
        frame = androidRuntime.keyEvent(device.id, input.keycode, 'human');
      } else {
        frame = androidRuntime.swipe(
          device.id,
          input.startX,
          input.startY,
          input.endX,
          input.endY,
          input.durationMs,
          'human',
        );
      }

      await recordUsageLog({
        workspaceId: workspace.id,
        deviceId: device.id,
        eventType: 'mcp_tool_call',
        toolName: input.type,
        actor: 'human',
        latencyMs: Math.max(8, Date.now() - startedAt),
        frameDiffPct: frame.diffPct,
        metadata: { screen: frame.screen },
      });

      res.json({ frame });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Input action failed' });
    }
  });

  // 7. Proxies management
  app.post('/api/proxies', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const parsed = createProxyBodySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid proxy configuration', details: parsed.error.flatten() });
        return;
      }
      const { workspace } = await resolveAuthedWorkspace(req);
      const created = await createProxyRecord(workspace.id, parsed.data);
      res.status(201).json({ proxy: created });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to create proxy' });
    }
  });

  app.delete('/api/proxies/:id', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { workspace } = await resolveAuthedWorkspace(req);
      const deleted = await deleteProxyRecord(workspace.id, String(req.params['id']));
      if (!deleted) {
        res.status(404).json({ error: 'Proxy not found' });
        return;
      }
      res.json({ deleted: true });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to delete proxy' });
    }
  });

  // 8. Scoped MCP API Keys management
  app.post('/api/mcp-keys', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const parsed = createMcpKeyBodySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid MCP API key payload', details: parsed.error.flatten() });
        return;
      }
      const { user, workspace } = await resolveAuthedWorkspace(req);
      const created = await createMcpApiKey({
        workspaceId: workspace.id,
        userId: user.id,
        name: parsed.data.name,
        scopedDeviceIds: parsed.data.scopedDeviceIds,
        scopes: parsed.data.scopes,
      });
      res.status(201).json(created);
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to create API key' });
    }
  });

  app.post('/api/mcp-keys/:id/revoke', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { workspace } = await resolveAuthedWorkspace(req);
      const revoked = await revokeMcpApiKey(workspace.id, String(req.params['id']));
      if (!revoked) {
        res.status(404).json({ error: 'API key not found' });
        return;
      }
      res.json({ revoked: true, id: revoked.id });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to revoke key' });
    }
  });

  // 9. Usage logs query
  app.get('/api/logs', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { workspace } = await resolveAuthedWorkspace(req);
      const deviceId = typeof req.query['deviceId'] === 'string' ? req.query['deviceId'] : undefined;
      const logs = await listUsageLogs(workspace.id, deviceId, 50);
      res.json({ logs });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to load logs' });
    }
  });

  // 10. Compliant MCP Streamable HTTP endpoint (JSON-RPC 2.0) — accepts Bearer MCP API key or Firebase token
  app.post('/api/mcp', async (req: Request, res: Response) => {
    try {
      const ctx = await resolveMcpAuth(req);
      if (!ctx) {
        res.status(401).json({
          jsonrpc: '2.0',
          id: req.body?.id ?? null,
          error: { code: -32001, message: 'Unauthorized: Provide Bearer <mcp_token> or Firebase ID token.' },
        });
        return;
      }
      const rpcResponse = await handleMcpJsonRpc(ctx, req.body ?? {});
      res.json(rpcResponse);
    } catch (error) {
      res.status(500).json({
        jsonrpc: '2.0',
        id: req.body?.id ?? null,
        error: { code: -32603, message: error instanceof Error ? error.message : 'Internal MCP error' },
      });
    }
  });

  // 11. MCP SSE Live Subscription Channel (`notifications/resources/updated` when screen changes)
  app.get('/api/mcp/sse', async (req: Request, res: Response) => {
    const ctx = await resolveMcpAuth(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized: Missing Bearer token.' });
      return;
    }
    const deviceId = typeof req.query['device_id'] === 'string' ? req.query['device_id'] : '';
    if (!deviceId) {
      res.status(400).json({ error: 'Missing device_id query parameter.' });
      return;
    }
    const device = await getWorkspaceDeviceById(ctx.workspaceId, deviceId);
    if (!device) {
      res.status(404).json({ error: 'Device not found.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    const onFrame = (frame: RingBufferFrame) => {
      if (frame.diffPct >= 2.0) {
        const notification = {
          jsonrpc: '2.0',
          method: 'notifications/resources/updated',
          params: {
            uri: `android://devices/${deviceId}/screen/live`,
            sequence: frame.sequence,
            diff_pct: frame.diffPct,
            effective_fps: frame.effectiveFps,
          },
        };
        res.write(`event: message\ndata: ${JSON.stringify(notification)}\n\n`);
      }
    };

    androidRuntime.on(`frame:${deviceId}`, onFrame);
    const heartbeat = setInterval(() => res.write(': keepalive\n\n'), 25000);

    req.on('close', () => {
      clearInterval(heartbeat);
      androidRuntime.off(`frame:${deviceId}`, onFrame);
    });
  });

  // 12. Console MCP Tool Playground convenience endpoint (executes real MCP tool as ai_agent)
  app.post('/api/mcp/playground', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { workspace } = await resolveAuthedWorkspace(req);
      const toolName = String(req.body?.tool ?? '');
      const args = (req.body?.arguments as Record<string, unknown>) ?? {};
      const ctx: McpAuthContext = {
        workspaceId: workspace.id,
        actor: 'ai_agent',
        mcpKeyId: null,
        scopedDeviceIds: null,
        origin: getOrigin(req),
      };
      const result = await executeMcpTool(ctx, toolName, args);
      res.json({ ok: true, tool: toolName, result });
    } catch (error) {
      res.status(400).json({ ok: false, error: error instanceof Error ? error.message : 'Tool invocation failed' });
    }
  });

  // 13. Read-only Infrastructure & Monorepo Blueprint Explorer (strict allowlist + path confinement)
  app.get('/api/infra/files', requireAuth, async (_req: AuthRequest, res: Response) => {
    try {
      const files = Object.entries(INFRA_FILE_ALLOWLIST).map(([id, meta]) => {
        const resolved = path.resolve(WORKSPACE_ROOT, meta.relPath);
        if (!resolved.startsWith(WORKSPACE_ROOT + path.sep)) {
          throw new Error('Blocked invalid path resolution');
        }
        const content = fs.existsSync(resolved) ? fs.readFileSync(resolved, 'utf8') : '';
        return {
          id,
          label: meta.label,
          category: meta.category,
          language: meta.language,
          lines: content.split('\n').length,
          content,
        };
      });
      res.json({ files });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to load infrastructure files' });
    }
  });

  // Mount Vite dev middleware in development or static dist in production
  if (process.env['NODE_ENV'] !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(WORKSPACE_ROOT, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = http.createServer(app);

  // Dual-Channel Real-Time Vision WebSocket Server (`/stream/agent/:deviceId?token=...`)
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
    const match = /^\/stream\/agent\/([0-9a-f-]{36})$/i.exec(url.pathname);
    if (!match) {
      socket.destroy();
      return;
    }

    const deviceId = match[1];
    const token = url.searchParams.get('token') || '';
    const verified = verifyEphemeralStreamToken(token, deviceId);
    if (!verified) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request, deviceId);
    });
  });

  wss.on('connection', (ws: WebSocket, _request: http.IncomingMessage, deviceId: string) => {
    const sendFrame = (frame: RingBufferFrame) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({
            type: 'vision_frame',
            device_id: deviceId,
            frame,
          }),
        );
      }
    };

    // Immediately push latest ring-buffer frame (<20ms)
    sendFrame(androidRuntime.getLatestFrame(deviceId));

    const listener = (frame: RingBufferFrame) => sendFrame(frame);
    androidRuntime.on(`frame:${deviceId}`, listener);

    // Periodic adaptive FPS status tick so the console reflects idle throttling (8 FPS -> 2 FPS -> 0.5 FPS)
    const fpsInterval = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({
            type: 'adaptive_fps_tick',
            device_id: deviceId,
            effective_fps: androidRuntime.getRecommendedFps(deviceId),
          }),
        );
      }
    }, 2000);

    ws.on('close', () => {
      clearInterval(fpsInterval);
      androidRuntime.off(`frame:${deviceId}`, listener);
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`DroidGrid control plane & MCP server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
