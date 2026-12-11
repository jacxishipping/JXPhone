export interface WorkspaceUser {
  id: number;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  planTier: string;
}

export interface WorkspaceInfo {
  id: string;
  ownerId: number;
  name: string;
  slug: string;
  maxDevices: number;
  monthlyMinutesQuota: number;
  createdAt: string;
}

export interface DeviceTemplate {
  id: string;
  name: string;
  androidVersion: string;
  arch: 'arm64' | 'x86_64';
  imageTag: string;
  resolution: string;
  dpi: number;
  cpuCores: number;
  ramMb: number;
  isSystem: boolean;
}

export interface ProxyEndpoint {
  id: string;
  workspaceId: string;
  label: string;
  protocol: 'socks5' | 'http';
  host: string;
  port: number;
  username: string | null;
  exitIp: string;
  countryCode: string;
  providerType: 'residential' | 'mobile' | 'datacenter';
  status: string;
  createdAt: string;
}

export interface DeviceLiveSummary {
  screen: string;
  sequence: number;
  diffPct: number;
  effectiveFps: number;
  marksCount: number;
}

export interface CloudDevice {
  id: string;
  workspaceId: string;
  templateId: string | null;
  proxyId: string | null;
  name: string;
  status: 'running' | 'stopped' | 'provisioning' | 'error';
  androidVersion: string;
  arch: 'arm64' | 'x86_64';
  containerId: string;
  zfsVolume: string;
  adbPort: number;
  webrtcPort: number;
  imei: string;
  androidId: string;
  resolution: string;
  dpi: number;
  mockLat: number;
  mockLng: number;
  agentLockedBy: string | null;
  adaptiveFpsMode: string;
  somOverlayEnabled: boolean;
  lastSnapshotAt: string | null;
  createdAt: string;
  updatedAt: string;
  proxy: ProxyEndpoint | null;
  template: DeviceTemplate | null;
  live?: DeviceLiveSummary;
}

export interface McpApiKeyItem {
  id: string;
  workspaceId: string;
  name: string;
  keyPrefix: string;
  scopedDeviceIds: string[] | null;
  scopes: string[];
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface UsageLogItem {
  id: number;
  workspaceId: string;
  deviceId: string | null;
  mcpKeyId: string | null;
  eventType: string;
  toolName: string | null;
  actor: 'human' | 'ai_agent' | 'system';
  latencyMs: number;
  frameDiffPct: number | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface SomMark {
  mark_id: number;
  role: 'button' | 'input' | 'toggle' | 'app_icon' | 'card' | 'nav';
  label: string;
  resource_id: string;
  bounds: [number, number, number, number];
  center: { x: number; y: number };
  clickable: boolean;
  editable: boolean;
}

export interface AgentCursorEvent {
  id: string;
  x: number;
  y: number;
  markId?: number;
  actor: 'human' | 'ai_agent';
  action: 'tap' | 'swipe' | 'input' | 'key';
  timestampMs: number;
}

export interface InstalledApp {
  packageName: string;
  name: string;
  version: string;
  running: boolean;
  screenId?: string;
}

export interface VirtualAndroidState {
  deviceId: string;
  screen: 'home' | 'chrome' | 'maps' | 'settings' | 'apk_store' | 'notes' | 'recents';
  batteryPct: number;
  wifiEnabled: boolean;
  proxyActive: boolean;
  mockGpsEnabled: boolean;
  darkMode: boolean;
  volumeLevel: number;
  screenAwake: boolean;
  scrollY: number;
  browserUrl: string;
  browserTitle: string;
  browserSearchDraft: string;
  notesContent: string;
  focusedInput: string | null;
  mockLat: number;
  mockLng: number;
  toastMessage: string | null;
  installedApps: InstalledApp[];
  lastCursor: AgentCursorEvent | null;
  sequence: number;
  lastDiffPct: number;
  lastChangedAtMs: number;
  effectiveFps: number;
  frameHash: string;
}

export interface RingBufferFrame {
  sequence: number;
  timestampMs: number;
  width: number;
  height: number;
  diffPct: number;
  effectiveFps: number;
  frameHash: string;
  screen: VirtualAndroidState['screen'];
  marks: SomMark[];
  state: VirtualAndroidState;
}

export interface InfraFileItem {
  id: string;
  label: string;
  category: string;
  language: string;
  lines: number;
  content: string;
}

export interface WorkspacePayload {
  user: WorkspaceUser;
  workspace: WorkspaceInfo;
  devices: CloudDevice[];
  templates: DeviceTemplate[];
  proxies: ProxyEndpoint[];
  mcpKeys: McpApiKeyItem[];
  usageLogs: UsageLogItem[];
}
