import { relations } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(), // Firebase Auth UID
  email: text('email').notNull(),
  displayName: text('display_name').notNull().default('Engineer'),
  avatarUrl: text('avatar_url'),
  planTier: text('plan_tier').notNull().default('pro'), // free | pro | enterprise
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const workspaces = pgTable(
  'workspaces',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    ownerId: integer('owner_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    slug: text('slug').notNull().unique(),
    maxDevices: integer('max_devices').notNull().default(12),
    monthlyMinutesQuota: integer('monthly_minutes_quota').notNull().default(10000),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('workspaces_owner_idx').on(table.ownerId)],
);

export const deviceTemplates = pgTable('device_templates', {
  id: uuid('id').defaultRandom().primaryKey(),
  workspaceId: uuid('workspace_id').references(() => workspaces.id, {
    onDelete: 'cascade',
  }),
  name: text('name').notNull(),
  androidVersion: text('android_version').notNull(), // e.g. '14.0' | '13.0'
  arch: text('arch').notNull().default('arm64'), // arm64 | x86_64
  imageTag: text('image_tag').notNull(), // e.g. 'redroid/redroid:14.0.0-latest'
  resolution: text('resolution').notNull().default('1080x2400'),
  dpi: integer('dpi').notNull().default(420),
  cpuCores: integer('cpu_cores').notNull().default(4),
  ramMb: integer('ram_mb').notNull().default(4096),
  isSystem: boolean('is_system').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const proxies = pgTable(
  'proxies',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    label: text('label').notNull(),
    protocol: text('protocol').notNull().default('socks5'), // socks5 | http
    host: text('host').notNull(),
    port: integer('port').notNull(),
    username: text('username'),
    passwordEncrypted: text('password_encrypted'),
    exitIp: text('exit_ip').notNull(),
    countryCode: text('country_code').notNull().default('US'),
    providerType: text('provider_type').notNull().default('residential'), // residential | mobile | datacenter
    status: text('status').notNull().default('healthy'), // healthy | degraded | offline
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('proxies_workspace_idx').on(table.workspaceId)],
);

export const devices = pgTable(
  'devices',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    templateId: uuid('template_id').references(() => deviceTemplates.id, {
      onDelete: 'set null',
    }),
    proxyId: uuid('proxy_id').references(() => proxies.id, {
      onDelete: 'set null',
    }),
    name: text('name').notNull(),
    status: text('status').notNull().default('running'), // running | stopped | provisioning | error
    androidVersion: text('android_version').notNull().default('14.0'),
    arch: text('arch').notNull().default('arm64'), // arm64 | x86_64
    containerId: text('container_id').notNull(),
    zfsVolume: text('zfs_volume').notNull(),
    adbPort: integer('adb_port').notNull(),
    webrtcPort: integer('webrtc_port').notNull(),
    imei: text('imei').notNull(),
    androidId: text('android_id').notNull(),
    resolution: text('resolution').notNull().default('1080x2400'),
    dpi: integer('dpi').notNull().default(420),
    mockLat: doublePrecision('mock_lat').notNull().default(37.7749),
    mockLng: doublePrecision('mock_lng').notNull().default(-122.4194),
    agentLockedBy: text('agent_locked_by'),
    adaptiveFpsMode: text('adaptive_fps_mode').notNull().default('adaptive'), // adaptive | fixed_2fps | fixed_10fps
    somOverlayEnabled: boolean('som_overlay_enabled').notNull().default(true),
    lastSnapshotAt: timestamp('last_snapshot_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('devices_workspace_idx').on(table.workspaceId),
    index('devices_status_idx').on(table.status),
  ],
);

export const mcpApiKeys = pgTable(
  'mcp_api_keys',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    createdByUserId: integer('created_by_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    keyPrefix: text('key_prefix').notNull(), // e.g. dg_mcp_live_8f3a
    keyHash: text('key_hash').notNull().unique(), // SHA-256 hex digest
    scopedDeviceIds: jsonb('scoped_device_ids').$type<string[] | null>().default(null),
    scopes: jsonb('scopes')
      .$type<string[]>()
      .notNull()
      .default(['screen:read', 'input:write', 'apps:manage']),
    lastUsedAt: timestamp('last_used_at'),
    revokedAt: timestamp('revoked_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('mcp_keys_workspace_idx').on(table.workspaceId)],
);

export const usageLogs = pgTable(
  'usage_logs',
  {
    id: serial('id').primaryKey(),
    workspaceId: uuid('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    deviceId: uuid('device_id').references(() => devices.id, {
      onDelete: 'set null',
    }),
    mcpKeyId: uuid('mcp_key_id').references(() => mcpApiKeys.id, {
      onDelete: 'set null',
    }),
    eventType: text('event_type').notNull(), // mcp_tool_call | frame_pushed | lifecycle_action | stream_session
    toolName: text('tool_name'),
    actor: text('actor').notNull().default('human'), // human | ai_agent | system
    latencyMs: integer('latency_ms').notNull().default(0),
    frameDiffPct: doublePrecision('frame_diff_pct'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().default({}),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('usage_logs_workspace_created_idx').on(table.workspaceId, table.createdAt),
    index('usage_logs_device_idx').on(table.deviceId),
  ],
);

// Drizzle Relations
export const usersRelations = relations(users, ({ many }) => ({
  workspaces: many(workspaces),
  mcpApiKeys: many(mcpApiKeys),
}));

export const workspacesRelations = relations(workspaces, ({ one, many }) => ({
  owner: one(users, {
    fields: [workspaces.ownerId],
    references: [users.id],
  }),
  devices: many(devices),
  deviceTemplates: many(deviceTemplates),
  proxies: many(proxies),
  mcpApiKeys: many(mcpApiKeys),
  usageLogs: many(usageLogs),
}));

export const deviceTemplatesRelations = relations(deviceTemplates, ({ one, many }) => ({
  workspace: one(workspaces, {
    fields: [deviceTemplates.workspaceId],
    references: [workspaces.id],
  }),
  devices: many(devices),
}));

export const proxiesRelations = relations(proxies, ({ one, many }) => ({
  workspace: one(workspaces, {
    fields: [proxies.workspaceId],
    references: [workspaces.id],
  }),
  devices: many(devices),
}));

export const devicesRelations = relations(devices, ({ one, many }) => ({
  workspace: one(workspaces, {
    fields: [devices.workspaceId],
    references: [workspaces.id],
  }),
  template: one(deviceTemplates, {
    fields: [devices.templateId],
    references: [deviceTemplates.id],
  }),
  proxy: one(proxies, {
    fields: [devices.proxyId],
    references: [proxies.id],
  }),
  usageLogs: many(usageLogs),
}));

export const mcpApiKeysRelations = relations(mcpApiKeys, ({ one, many }) => ({
  workspace: one(workspaces, {
    fields: [mcpApiKeys.workspaceId],
    references: [workspaces.id],
  }),
  createdBy: one(users, {
    fields: [mcpApiKeys.createdByUserId],
    references: [users.id],
  }),
  usageLogs: many(usageLogs),
}));

export const usageLogsRelations = relations(usageLogs, ({ one }) => ({
  workspace: one(workspaces, {
    fields: [usageLogs.workspaceId],
    references: [workspaces.id],
  }),
  device: one(devices, {
    fields: [usageLogs.deviceId],
    references: [devices.id],
  }),
  mcpKey: one(mcpApiKeys, {
    fields: [usageLogs.mcpKeyId],
    references: [mcpApiKeys.id],
  }),
}));

export type UserRecord = typeof users.$inferSelect;
export type WorkspaceRecord = typeof workspaces.$inferSelect;
export type DeviceTemplateRecord = typeof deviceTemplates.$inferSelect;
export type ProxyRecord = typeof proxies.$inferSelect;
export type DeviceRecord = typeof devices.$inferSelect;
export type McpApiKeyRecord = typeof mcpApiKeys.$inferSelect;
export type UsageLogRecord = typeof usageLogs.$inferSelect;
