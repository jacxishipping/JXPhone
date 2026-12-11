/**
 * DroidGrid Container Provisioner & ZFS Copy-on-Write Snapshot Orchestrator
 * Manages isolated Redroid Android 13/14 Docker containers, dynamic ADB/WebRTC
 * port allocation, ZFS dataset clones, and per-container SOCKS5/HTTP proxy injection.
 */

export interface ProvisionDeviceSpec {
  deviceId: string;
  workspaceId: string;
  androidVersion: '13.0' | '14.0';
  arch: 'arm64' | 'x86_64';
  resolution: string;
  dpi: number;
  imei: string;
  androidId: string;
  adbPort: number;
  webrtcPort: number;
  proxyUrl?: string;
}

export interface RedroidContainerConfig {
  image: string;
  name: string;
  zfsDataset: string;
  hostNetworkMode: string;
  capDrop: string[];
  capAdd: string[];
  mounts: Array<{ source: string; target: string }>;
  ports: Record<string, string>;
  env: Record<string, string>;
}

export function buildRedroidContainerSpec(spec: ProvisionDeviceSpec): RedroidContainerConfig {
  const [width = '1080', height = '2400'] = spec.resolution.split('x');
  const zfsRoot = process.env['ZFS_POOL_ROOT'] ?? '/tank/droidgrid';
  const zfsDataset = `${zfsRoot}/ws_${spec.workspaceId.slice(0, 8)}/dev_${spec.deviceId.slice(0, 8)}`;

  return {
    image: `droidgrid/redroid:${spec.androidVersion}-${spec.arch}`,
    name: `dg-android-${spec.deviceId.slice(0, 12)}`,
    zfsDataset,
    hostNetworkMode: 'android_isolated',
    capDrop: ['ALL'],
    capAdd: ['SYS_ADMIN', 'NET_ADMIN', 'MKNOD', 'SETUID', 'SETGID', 'CHOWN', 'DAC_OVERRIDE'],
    mounts: [{ source: zfsDataset, target: '/data' }],
    ports: {
      '5555/tcp': `127.0.0.1:${spec.adbPort}`,
    },
    env: {
      ANDROID_WIDTH: width,
      ANDROID_HEIGHT: height,
      ANDROID_DPI: String(spec.dpi),
      DEVICE_IMEI: spec.imei,
      DEVICE_ANDROID_ID: spec.androidId,
      PROXY_SOCKS5_URL: spec.proxyUrl ?? '',
    },
  };
}

export function buildZfsSnapshotCommand(zfsDataset: string, snapshotTag: string): string[] {
  const safeDataset = zfsDataset.replace(/[^a-zA-Z0-9/_-]/g, '');
  const safeTag = snapshotTag.replace(/[^a-zA-Z0-9._-]/g, '');
  return ['zfs', 'snapshot', `${safeDataset}@${safeTag}`];
}
