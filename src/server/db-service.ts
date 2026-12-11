import crypto from 'node:crypto';
import { and, desc, eq, isNull, or } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  devices,
  deviceTemplates,
  mcpApiKeys,
  proxies,
  usageLogs,
  users,
  workspaces,
  type DeviceRecord,
  type McpApiKeyRecord,
} from '../db/schema.ts';

function sanitizeDbError(context: string, error: unknown): Error {
  console.error(`[db-service] ${context}:`, error);
  return new Error('Database operation failed. Please try again.', { cause: error });
}

function generateImei(): string {
  const digits = Array.from({ length: 14 }, () => Math.floor(Math.random() * 10)).join('');
  return `3${digits}`;
}

function generateAndroidId(): string {
  return crypto.randomBytes(8).toString('hex');
}

export function hashApiKey(rawKey: string): string {
  return crypto.createHash('sha256').update(rawKey).digest('hex');
}

export async function bootstrapUserWorkspace(params: {
  uid: string;
  email: string;
  displayName?: string;
  avatarUrl?: string | null;
}) {
  try {
    const [user] = await db
      .insert(users)
      .values({
        uid: params.uid,
        email: params.email,
        displayName: params.displayName || params.email.split('@')[0] || 'Engineer',
        avatarUrl: params.avatarUrl ?? null,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: params.email,
          displayName: params.displayName || params.email.split('@')[0] || 'Engineer',
          avatarUrl: params.avatarUrl ?? null,
          updatedAt: new Date(),
        },
      })
      .returning();

    let [workspace] = await db
      .select()
      .from(workspaces)
      .where(eq(workspaces.ownerId, user.id))
      .limit(1);

    if (!workspace) {
      const slugBase = (params.email.split('@')[0] || 'team').toLowerCase().replace(/[^a-z0-9]/g, '');
      const slug = `${slugBase}-${user.id}-${crypto.randomBytes(2).toString('hex')}`;
      [workspace] = await db
        .insert(workspaces)
        .values({
          ownerId: user.id,
          name: `${user.displayName}'s Cloud Fleet`,
          slug,
          maxDevices: 12,
          monthlyMinutesQuota: 10000,
        })
        .returning();
    }

    // Ensure system templates exist
    const existingTemplates = await db
      .select()
      .from(deviceTemplates)
      .where(or(eq(deviceTemplates.isSystem, true), eq(deviceTemplates.workspaceId, workspace.id)));

    let templates = existingTemplates;
    if (templates.length === 0) {
      templates = await db
        .insert(deviceTemplates)
        .values([
          {
            workspaceId: null,
            name: 'Pixel 8 Pro · Android 14 ARM64',
            androidVersion: '14.0',
            arch: 'arm64',
            imageTag: 'redroid/redroid:14.0.0-latest',
            resolution: '1080x2400',
            dpi: 420,
            cpuCores: 4,
            ramMb: 4096,
            isSystem: true,
          },
          {
            workspaceId: null,
            name: 'QA Runner · Android 13 x86_64',
            androidVersion: '13.0',
            arch: 'x86_64',
            imageTag: 'redroid/redroid:13.0.0-latest',
            resolution: '1080x2340',
            dpi: 400,
            cpuCores: 2,
            ramMb: 3072,
            isSystem: true,
          },
          {
            workspaceId: null,
            name: 'Vision Compact · Android 14 ARM64',
            androidVersion: '14.0',
            arch: 'arm64',
            imageTag: 'redroid/redroid:14.0.0-latest',
            resolution: '720x1600',
            dpi: 320,
            cpuCores: 2,
            ramMb: 2048,
            isSystem: true,
          },
        ])
        .returning();
    }

    // Seed workspace proxies & starter virtual phones on first login so the fleet is immediately interactive
    let wsProxies = await db
      .select()
      .from(proxies)
      .where(eq(proxies.workspaceId, workspace.id));

    if (wsProxies.length === 0) {
      wsProxies = await db
        .insert(proxies)
        .values([
          {
            workspaceId: workspace.id,
            label: 'US-East Residential #04',
            protocol: 'socks5',
            host: 'res-us-east.proxy.droidgrid.internal',
            port: 1080,
            exitIp: '198.51.100.42',
            countryCode: 'US',
            providerType: 'residential',
            status: 'healthy',
          },
          {
            workspaceId: workspace.id,
            label: 'EU-West 5G Mobile #11',
            protocol: 'http',
            host: 'mob-eu-west.proxy.droidgrid.internal',
            port: 8080,
            exitIp: '203.0.113.87',
            countryCode: 'DE',
            providerType: 'mobile',
            status: 'healthy',
          },
          {
            workspaceId: workspace.id,
            label: 'AP-Tokyo Residential #02',
            protocol: 'socks5',
            host: 'res-jp-tyo.proxy.droidgrid.internal',
            port: 1080,
            exitIp: '192.0.2.154',
            countryCode: 'JP',
            providerType: 'residential',
            status: 'healthy',
          },
        ])
        .returning();
    }

    const existingDevices = await db
      .select()
      .from(devices)
      .where(eq(devices.workspaceId, workspace.id));

    if (existingDevices.length === 0) {
      const seeded = await db
        .insert(devices)
        .values([
          {
            workspaceId: workspace.id,
            templateId: templates[0]?.id ?? null,
            proxyId: wsProxies[0]?.id ?? null,
            name: 'checkout-agent-arm64-01',
            status: 'running',
            androidVersion: '14.0',
            arch: 'arm64',
            containerId: `dg-redroid-${crypto.randomBytes(4).toString('hex')}`,
            zfsVolume: `/tank/droidgrid/ws_${workspace.id.slice(0, 8)}/dev_01`,
            adbPort: 5555,
            webrtcPort: 7880,
            imei: generateImei(),
            androidId: generateAndroidId(),
            resolution: '1080x2400',
            dpi: 420,
            mockLat: 37.7749,
            mockLng: -122.4194,
            agentLockedBy: 'claude-desktop-mcp',
            adaptiveFpsMode: 'adaptive',
            somOverlayEnabled: true,
            lastSnapshotAt: new Date(),
          },
          {
            workspaceId: workspace.id,
            templateId: templates[1]?.id ?? null,
            proxyId: wsProxies[1]?.id ?? null,
            name: 'qa-regression-x86-02',
            status: 'running',
            androidVersion: '13.0',
            arch: 'x86_64',
            containerId: `dg-redroid-${crypto.randomBytes(4).toString('hex')}`,
            zfsVolume: `/tank/droidgrid/ws_${workspace.id.slice(0, 8)}/dev_02`,
            adbPort: 5556,
            webrtcPort: 7881,
            imei: generateImei(),
            androidId: generateAndroidId(),
            resolution: '1080x2340',
            dpi: 400,
            mockLat: 51.5072,
            mockLng: -0.1276,
            agentLockedBy: null,
            adaptiveFpsMode: 'adaptive',
            somOverlayEnabled: true,
            lastSnapshotAt: new Date(Date.now() - 3600_000 * 5),
          },
          {
            workspaceId: workspace.id,
            templateId: templates[2]?.id ?? null,
            proxyId: wsProxies[2]?.id ?? null,
            name: 'tokyo-vision-worker-03',
            status: 'stopped',
            androidVersion: '14.0',
            arch: 'arm64',
            containerId: `dg-redroid-${crypto.randomBytes(4).toString('hex')}`,
            zfsVolume: `/tank/droidgrid/ws_${workspace.id.slice(0, 8)}/dev_03`,
            adbPort: 5557,
            webrtcPort: 7882,
            imei: generateImei(),
            androidId: generateAndroidId(),
            resolution: '720x1600',
            dpi: 320,
            mockLat: 35.6762,
            mockLng: 139.6503,
            agentLockedBy: null,
            adaptiveFpsMode: 'adaptive',
            somOverlayEnabled: false,
            lastSnapshotAt: null,
          },
        ])
        .returning();

      if (seeded[0]) {
        await db.insert(usageLogs).values([
          {
            workspaceId: workspace.id,
            deviceId: seeded[0].id,
            eventType: 'lifecycle_action',
            toolName: 'container_boot',
            actor: 'system',
            latencyMs: 1420,
            metadata: { zfsClone: true, arch: 'arm64' },
          },
          {
            workspaceId: workspace.id,
            deviceId: seeded[0].id,
            eventType: 'mcp_tool_call',
            toolName: 'observe_screen',
            actor: 'ai_agent',
            latencyMs: 31,
            frameDiffPct: 100.0,
            metadata: { mode: 'annotated', marksCount: 11 },
          },
        ]);
      }
    }

    return { user, workspace };
  } catch (error) {
    throw sanitizeDbError('bootstrapUserWorkspace', error);
  }
}

export async function listWorkspaceDevices(workspaceId: string) {
  try {
    const rows = await db
      .select({
        device: devices,
        proxy: proxies,
        template: deviceTemplates,
      })
      .from(devices)
      .leftJoin(proxies, eq(devices.proxyId, proxies.id))
      .leftJoin(deviceTemplates, eq(devices.templateId, deviceTemplates.id))
      .where(eq(devices.workspaceId, workspaceId))
      .orderBy(desc(devices.createdAt));

    return rows.map((r) => ({
      ...r.device,
      proxy: r.proxy ?? null,
      template: r.template ?? null,
    }));
  } catch (error) {
    throw sanitizeDbError('listWorkspaceDevices', error);
  }
}

export async function getWorkspaceDeviceById(workspaceId: string, deviceId: string) {
  try {
    const [row] = await db
      .select({
        device: devices,
        proxy: proxies,
      })
      .from(devices)
      .leftJoin(proxies, eq(devices.proxyId, proxies.id))
      .where(and(eq(devices.workspaceId, workspaceId), eq(devices.id, deviceId)))
      .limit(1);

    if (!row) return null;
    return { ...row.device, proxy: row.proxy ?? null };
  } catch (error) {
    throw sanitizeDbError('getWorkspaceDeviceById', error);
  }
}

export async function listTemplates(workspaceId: string) {
  try {
    return await db
      .select()
      .from(deviceTemplates)
      .where(or(eq(deviceTemplates.isSystem, true), eq(deviceTemplates.workspaceId, workspaceId)))
      .orderBy(desc(deviceTemplates.isSystem), deviceTemplates.name);
  } catch (error) {
    throw sanitizeDbError('listTemplates', error);
  }
}

export async function listProxies(workspaceId: string) {
  try {
    return await db
      .select()
      .from(proxies)
      .where(eq(proxies.workspaceId, workspaceId))
      .orderBy(desc(proxies.createdAt));
  } catch (error) {
    throw sanitizeDbError('listProxies', error);
  }
}

export async function createProxyRecord(
  workspaceId: string,
  input: {
    label: string;
    protocol: 'socks5' | 'http';
    host: string;
    port: number;
    username?: string;
    exitIp: string;
    countryCode: string;
    providerType: 'residential' | 'mobile' | 'datacenter';
  },
) {
  try {
    const [created] = await db
      .insert(proxies)
      .values({
        workspaceId,
        label: input.label,
        protocol: input.protocol,
        host: input.host,
        port: input.port,
        username: input.username ?? null,
        exitIp: input.exitIp,
        countryCode: input.countryCode.toUpperCase().slice(0, 2),
        providerType: input.providerType,
        status: 'healthy',
      })
      .returning();
    return created;
  } catch (error) {
    throw sanitizeDbError('createProxyRecord', error);
  }
}

export async function deleteProxyRecord(workspaceId: string, proxyId: string) {
  try {
    const deleted = await db
      .delete(proxies)
      .where(and(eq(proxies.workspaceId, workspaceId), eq(proxies.id, proxyId)))
      .returning();
    return deleted[0] ?? null;
  } catch (error) {
    throw sanitizeDbError('deleteProxyRecord', error);
  }
}

export async function createDeviceRecord(
  workspaceId: string,
  maxDevices: number,
  input: {
    name: string;
    templateId?: string | null;
    proxyId?: string | null;
    androidVersion: string;
    arch: 'arm64' | 'x86_64';
    resolution: string;
    dpi: number;
    mockLat: number;
    mockLng: number;
  },
): Promise<DeviceRecord> {
  try {
    const current = await db
      .select({ id: devices.id })
      .from(devices)
      .where(eq(devices.workspaceId, workspaceId));

    if (current.length >= maxDevices) {
      throw new Error(`Workspace quota reached (${maxDevices} virtual Android instances).`);
    }

    const portOffset = 5555 + current.length + Math.floor(Math.random() * 200);
    const shortId = crypto.randomBytes(4).toString('hex');

    const [created] = await db
      .insert(devices)
      .values({
        workspaceId,
        templateId: input.templateId || null,
        proxyId: input.proxyId || null,
        name: input.name,
        status: 'running',
        androidVersion: input.androidVersion,
        arch: input.arch,
        containerId: `dg-redroid-${shortId}`,
        zfsVolume: `/tank/droidgrid/ws_${workspaceId.slice(0, 8)}/dev_${shortId}`,
        adbPort: portOffset,
        webrtcPort: 7880 + (portOffset % 500),
        imei: generateImei(),
        androidId: generateAndroidId(),
        resolution: input.resolution,
        dpi: input.dpi,
        mockLat: input.mockLat,
        mockLng: input.mockLng,
        adaptiveFpsMode: 'adaptive',
        somOverlayEnabled: true,
        lastSnapshotAt: new Date(),
      })
      .returning();

    return created;
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Workspace quota reached')) {
      throw error;
    }
    throw sanitizeDbError('createDeviceRecord', error);
  }
}

export async function updateDeviceRecord(
  workspaceId: string,
  deviceId: string,
  patch: Partial<{
    status: string;
    proxyId: string | null;
    agentLockedBy: string | null;
    adaptiveFpsMode: string;
    somOverlayEnabled: boolean;
    mockLat: number;
    mockLng: number;
    lastSnapshotAt: Date | null;
    androidId: string;
  }>,
) {
  try {
    const [updated] = await db
      .update(devices)
      .set({ ...patch, updatedAt: new Date() })
      .where(and(eq(devices.workspaceId, workspaceId), eq(devices.id, deviceId)))
      .returning();
    return updated ?? null;
  } catch (error) {
    throw sanitizeDbError('updateDeviceRecord', error);
  }
}

export async function deleteDeviceRecord(workspaceId: string, deviceId: string) {
  try {
    const [deleted] = await db
      .delete(devices)
      .where(and(eq(devices.workspaceId, workspaceId), eq(devices.id, deviceId)))
      .returning();
    return deleted ?? null;
  } catch (error) {
    throw sanitizeDbError('deleteDeviceRecord', error);
  }
}

export async function listMcpKeys(workspaceId: string) {
  try {
    return await db
      .select({
        id: mcpApiKeys.id,
        workspaceId: mcpApiKeys.workspaceId,
        name: mcpApiKeys.name,
        keyPrefix: mcpApiKeys.keyPrefix,
        scopedDeviceIds: mcpApiKeys.scopedDeviceIds,
        scopes: mcpApiKeys.scopes,
        lastUsedAt: mcpApiKeys.lastUsedAt,
        revokedAt: mcpApiKeys.revokedAt,
        createdAt: mcpApiKeys.createdAt,
      })
      .from(mcpApiKeys)
      .where(eq(mcpApiKeys.workspaceId, workspaceId))
      .orderBy(desc(mcpApiKeys.createdAt));
  } catch (error) {
    throw sanitizeDbError('listMcpKeys', error);
  }
}

export async function createMcpApiKey(params: {
  workspaceId: string;
  userId: number;
  name: string;
  scopedDeviceIds: string[] | null;
  scopes: string[];
}) {
  try {
    const secretBytes = crypto.randomBytes(24).toString('hex');
    const rawToken = `dg_mcp_live_${secretBytes}`;
    const keyPrefix = rawToken.slice(0, 18);
    const keyHash = hashApiKey(rawToken);

    const [record] = await db
      .insert(mcpApiKeys)
      .values({
        workspaceId: params.workspaceId,
        createdByUserId: params.userId,
        name: params.name,
        keyPrefix,
        keyHash,
        scopedDeviceIds: params.scopedDeviceIds,
        scopes: params.scopes,
      })
      .returning();

    return {
      rawToken, // Returned strictly once at creation time
      record: {
        id: record.id,
        name: record.name,
        keyPrefix: record.keyPrefix,
        scopedDeviceIds: record.scopedDeviceIds,
        scopes: record.scopes,
        createdAt: record.createdAt,
      },
    };
  } catch (error) {
    throw sanitizeDbError('createMcpApiKey', error);
  }
}

export async function revokeMcpApiKey(workspaceId: string, keyId: string) {
  try {
    const [revoked] = await db
      .update(mcpApiKeys)
      .set({ revokedAt: new Date() })
      .where(and(eq(mcpApiKeys.workspaceId, workspaceId), eq(mcpApiKeys.id, keyId)))
      .returning();
    return revoked ?? null;
  } catch (error) {
    throw sanitizeDbError('revokeMcpApiKey', error);
  }
}

export async function verifyMcpApiKey(rawToken: string): Promise<McpApiKeyRecord | null> {
  try {
    const keyHash = hashApiKey(rawToken);
    const [record] = await db
      .select()
      .from(mcpApiKeys)
      .where(and(eq(mcpApiKeys.keyHash, keyHash), isNull(mcpApiKeys.revokedAt)))
      .limit(1);

    if (!record) return null;

    await db
      .update(mcpApiKeys)
      .set({ lastUsedAt: new Date() })
      .where(eq(mcpApiKeys.id, record.id));

    return record;
  } catch (error) {
    throw sanitizeDbError('verifyMcpApiKey', error);
  }
}

export async function recordUsageLog(params: {
  workspaceId: string;
  deviceId?: string | null;
  mcpKeyId?: string | null;
  eventType: 'mcp_tool_call' | 'frame_pushed' | 'lifecycle_action' | 'stream_session';
  toolName?: string | null;
  actor: 'human' | 'ai_agent' | 'system';
  latencyMs?: number;
  frameDiffPct?: number | null;
  metadata?: Record<string, unknown>;
}) {
  try {
    const [row] = await db
      .insert(usageLogs)
      .values({
        workspaceId: params.workspaceId,
        deviceId: params.deviceId ?? null,
        mcpKeyId: params.mcpKeyId ?? null,
        eventType: params.eventType,
        toolName: params.toolName ?? null,
        actor: params.actor,
        latencyMs: params.latencyMs ?? 0,
        frameDiffPct: params.frameDiffPct ?? null,
        metadata: params.metadata ?? {},
      })
      .returning();
    return row;
  } catch (error) {
    throw sanitizeDbError('recordUsageLog', error);
  }
}

export async function listUsageLogs(workspaceId: string, deviceId?: string, limit = 40) {
  try {
    const whereClause = deviceId
      ? and(eq(usageLogs.workspaceId, workspaceId), eq(usageLogs.deviceId, deviceId))
      : eq(usageLogs.workspaceId, workspaceId);

    return await db
      .select()
      .from(usageLogs)
      .where(whereClause)
      .orderBy(desc(usageLogs.createdAt))
      .limit(Math.min(limit, 100));
  } catch (error) {
    throw sanitizeDbError('listUsageLogs', error);
  }
}
