import React, { useMemo, useState } from 'react';
import {
  Camera,
  LayoutGrid,
  List,
  Lock,
  MonitorPlay,
  Play,
  Plus,
  RotateCcw,
  Search,
  Square,
  Trash2,
} from 'lucide-react';
import type { CloudDevice, DeviceTemplate, ProxyEndpoint } from '../types/platform.ts';
import { AndroidPhoneCanvas } from './AndroidPhoneCanvas.tsx';
import { Button, Input, Modal, Select, cn } from './ui.tsx';

interface FleetManagerViewProps {
  devices: CloudDevice[];
  templates: DeviceTemplate[];
  proxies: ProxyEndpoint[];
  maxDevices: number;
  busyDeviceId: string | null;
  onOpenConsole: (deviceId: string) => void;
  onLifecycle: (deviceId: string, action: 'start' | 'stop' | 'snapshot' | 'wipe' | 'unlock') => Promise<void>;
  onDelete: (deviceId: string) => Promise<void>;
  onProvision: (payload: {
    name: string;
    templateId: string | null;
    proxyId: string | null;
    androidVersion: '13.0' | '14.0';
    arch: 'arm64' | 'x86_64';
    resolution: '1080x2400' | '1080x2340' | '720x1600';
    dpi: number;
    mockLat: number;
    mockLng: number;
  }) => Promise<void>;
  provisionModalOpen: boolean;
  setProvisionModalOpen: (open: boolean) => void;
}

export function FleetManagerView({
  devices,
  templates,
  proxies,
  maxDevices,
  busyDeviceId,
  onOpenConsole,
  onLifecycle,
  onDelete,
  onProvision,
  provisionModalOpen,
  setProvisionModalOpen,
}: FleetManagerViewProps) {
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [statusFilter, setStatusFilter] = useState<'all' | 'running' | 'stopped'>('all');
  const [search, setSearch] = useState('');

  // Provision form state
  const [name, setName] = useState('');
  const [templateId, setTemplateId] = useState<string>(templates[0]?.id ?? '');
  const [proxyId, setProxyId] = useState<string>(proxies[0]?.id ?? '');
  const [androidVersion, setAndroidVersion] = useState<'14.0' | '13.0'>('14.0');
  const [arch, setArch] = useState<'arm64' | 'x86_64'>('arm64');
  const [resolution, setResolution] = useState<'1080x2400' | '1080x2340' | '720x1600'>('1080x2400');
  const [mockLat, setMockLat] = useState('37.7749');
  const [mockLng, setMockLng] = useState('-122.4194');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const filteredDevices = useMemo(() => {
    const q = search.trim().toLowerCase();
    return devices.filter((d) => {
      if (statusFilter !== 'all' && d.status !== statusFilter) return false;
      if (!q) return true;
      return (
        d.name.toLowerCase().includes(q) ||
        d.containerId.toLowerCase().includes(q) ||
        (d.proxy?.label.toLowerCase().includes(q) ?? false) ||
        (d.proxy?.exitIp.includes(q) ?? false)
      );
    });
  }, [devices, search, statusFilter]);

  const runningCount = devices.filter((d) => d.status === 'running').length;
  const lockedCount = devices.filter((d) => Boolean(d.agentLockedBy)).length;

  const handleTemplateSelect = (id: string) => {
    setTemplateId(id);
    const t = templates.find((item) => item.id === id);
    if (t) {
      setAndroidVersion(t.androidVersion === '13.0' ? '13.0' : '14.0');
      setArch(t.arch);
      if (t.resolution === '1080x2400' || t.resolution === '1080x2340' || t.resolution === '720x1600') {
        setResolution(t.resolution);
      }
    }
  };

  const handleProvisionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const trimmed = name.trim();
    if (trimmed.length < 2) {
      setFormError('Device name must be at least 2 characters.');
      return;
    }
    const lat = Number(mockLat);
    const lng = Number(mockLng);
    if (Number.isNaN(lat) || Number.isNaN(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      setFormError('Enter valid GPS latitude (-90 to 90) and longitude (-180 to 180).');
      return;
    }
    setSubmitting(true);
    try {
      await onProvision({
        name: trimmed,
        templateId: templateId || null,
        proxyId: proxyId || null,
        androidVersion,
        arch,
        resolution,
        dpi: resolution === '720x1600' ? 320 : 420,
        mockLat: lat,
        mockLng: lng,
      });
      setName('');
      setProvisionModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Provisioning failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Fleet Summary Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white px-5 py-4">
          <div className="text-xs font-medium text-slate-500">Active Virtual Phones</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-semibold text-slate-900 tabular-nums">
              {runningCount}
            </span>
            <span className="text-xs text-slate-500 tabular-nums">
              of {devices.length} provisioned ({maxDevices} quota)
            </span>
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-5 py-4">
          <div className="text-xs font-medium text-slate-500">AI Agent Locks</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-semibold text-slate-900 tabular-nums">
              {lockedCount}
            </span>
            <span className="text-xs text-slate-500">MCP sessions holding control</span>
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-5 py-4">
          <div className="text-xs font-medium text-slate-500">Dedicated Proxies</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-semibold text-slate-900 tabular-nums">
              {proxies.length}
            </span>
            <span className="text-xs text-slate-500">SOCKS5 & HTTP egress pools</span>
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-5 py-4">
          <div className="text-xs font-medium text-slate-500">Storage & Snapshots</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-semibold text-slate-900 tabular-nums">
              {devices.filter((d) => Boolean(d.lastSnapshotAt)).length}
            </span>
            <span className="text-xs text-slate-500">ZFS CoW snapshots ready</span>
          </div>
        </div>
      </div>

      {/* Filter & View Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative w-64">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter devices, IPs, containers..."
              className="pl-9"
            />
          </div>
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            {(['all', 'running', 'stopped'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusFilter(tab)}
                className={cn(
                  'rounded-md px-3 py-1 text-xs font-medium capitalize transition-colors cursor-pointer whitespace-nowrap',
                  statusFilter === tab
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900',
                )}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              aria-label="Grid view"
              className={cn(
                'rounded-md p-1.5 transition-colors cursor-pointer',
                viewMode === 'grid' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-900',
              )}
            >
              <LayoutGrid className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              aria-label="List view"
              className={cn(
                'rounded-md p-1.5 transition-colors cursor-pointer',
                viewMode === 'list' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-900',
              )}
            >
              <List className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Empty State */}
      {filteredDevices.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white px-6 py-14 text-center">
          <h3 className="text-base font-semibold text-slate-900">No virtual Android instances found</h3>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-slate-500">
            Provision an isolated Redroid Android 14 container with dedicated SOCKS5 proxy routing and MCP vision access.
          </p>
          <div className="mt-5">
            <Button onClick={() => setProvisionModalOpen(true)}>
              <Plus className="h-4 w-4" />
              Provision Device
            </Button>
          </div>
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {filteredDevices.map((device) => {
            const isBusy = busyDeviceId === device.id;
            const isRunning = device.status === 'running';
            return (
              <div
                key={device.id}
                className="flex flex-col rounded-xl border border-slate-200 bg-white transition-colors hover:border-slate-300"
              >
                <div className="flex gap-4 p-5">
                  <div className="w-[110px] shrink-0">
                    <AndroidPhoneCanvas device={device} frame={null} showSomOverlay={device.somOverlayEnabled} compact />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="text-sm font-semibold text-slate-900 truncate">{device.name}</h3>
                    <div className="mt-1 flex flex-wrap items-center gap-x-1.5 text-xs text-slate-500">
                      <span className={cn('font-medium', isRunning ? 'text-emerald-700' : 'text-slate-600')}>
                        {isRunning ? 'Running' : 'Stopped'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>Android {device.androidVersion}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono uppercase">{device.arch}</span>
                    </div>

                    <dl className="mt-4 space-y-2 text-xs">
                      <div className="flex justify-between gap-2">
                        <dt className="text-slate-500">Proxy Egress</dt>
                        <dd className="font-mono text-slate-800 truncate tabular-nums">
                          {device.proxy ? `${device.proxy.exitIp} (${device.proxy.countryCode})` : 'Direct'}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt className="text-slate-500">ADB / WebRTC</dt>
                        <dd className="font-mono text-slate-800 tabular-nums">
                          :{device.adbPort} / :{device.webrtcPort}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt className="text-slate-500">Display</dt>
                        <dd className="font-mono text-slate-800 tabular-nums">
                          {device.resolution} · {device.dpi}dpi
                        </dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt className="text-slate-500">Agent Lock</dt>
                        <dd className="text-slate-800 truncate">
                          {device.agentLockedBy ? (
                            <span className="inline-flex items-center gap-1 font-medium text-amber-700">
                              <Lock className="h-3 w-3" />
                              {device.agentLockedBy}
                            </span>
                          ) : (
                            <span className="text-slate-400">Unlocked</span>
                          )}
                        </dd>
                      </div>
                    </dl>
                  </div>
                </div>

                <div className="mt-auto flex items-center justify-between gap-2 border-t border-slate-200 px-5 py-3">
                  <Button size="sm" onClick={() => onOpenConsole(device.id)}>
                    <MonitorPlay className="h-3.5 w-3.5" />
                    Open Console
                  </Button>
                  <div className="flex items-center gap-1">
                    <Button
                      size="icon"
                      variant="ghost"
                      disabled={isBusy}
                      title={isRunning ? 'Stop Container' : 'Start Container'}
                      aria-label={isRunning ? 'Stop Container' : 'Start Container'}
                      onClick={() => onLifecycle(device.id, isRunning ? 'stop' : 'start')}
                    >
                      {isRunning ? <Square className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      disabled={isBusy}
                      title="Take ZFS Snapshot"
                      aria-label="Take ZFS Snapshot"
                      onClick={() => onLifecycle(device.id, 'snapshot')}
                    >
                      <Camera className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      disabled={isBusy}
                      title="Wipe /data Volume"
                      aria-label="Wipe /data Volume"
                      onClick={() => onLifecycle(device.id, 'wipe')}
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      disabled={isBusy}
                      title="Delete Instance"
                      aria-label="Delete Instance"
                      onClick={() => onDelete(device.id)}
                      className="text-slate-500 hover:text-red-700 hover:bg-red-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
              <tr>
                <th className="px-4 py-3">Device</th>
                <th className="px-4 py-3">State</th>
                <th className="px-4 py-3">OS / Arch</th>
                <th className="px-4 py-3">Assigned Proxy</th>
                <th className="px-4 py-3">Agent Lock</th>
                <th className="px-4 py-3 text-right">Ports (ADB / RTC)</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredDevices.map((device) => {
                const isRunning = device.status === 'running';
                const isBusy = busyDeviceId === device.id;
                return (
                  <tr key={device.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{device.name}</div>
                      <div className="font-mono text-xs text-slate-500">{device.containerId}</div>
                    </td>
                    <td className="px-4 py-3 text-xs font-medium">
                      <span className={isRunning ? 'text-emerald-700' : 'text-slate-600'}>
                        {isRunning ? 'Running' : 'Stopped'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">
                      Android {device.androidVersion} · <span className="font-mono uppercase">{device.arch}</span>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-700 tabular-nums">
                      {device.proxy ? `${device.proxy.exitIp} (${device.proxy.countryCode})` : 'Direct'}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {device.agentLockedBy ? (
                        <span className="font-medium text-amber-700">{device.agentLockedBy}</span>
                      ) : (
                        <span className="text-slate-400">Unlocked</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-slate-700 tabular-nums">
                      :{device.adbPort} / :{device.webrtcPort}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <Button size="sm" variant="secondary" onClick={() => onOpenConsole(device.id)}>
                          Console
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={isBusy}
                          onClick={() => onLifecycle(device.id, isRunning ? 'stop' : 'start')}
                        >
                          {isRunning ? 'Stop' : 'Start'}
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Provision New Virtual Android Instance Modal */}
      <Modal
        open={provisionModalOpen}
        onClose={() => setProvisionModalOpen(false)}
        title="Provision Cloud Android Instance"
        description="Creates an isolated Redroid container with dedicated ZFS /data volume and dynamic hardware IDs."
      >
        <form onSubmit={handleProvisionSubmit} className="space-y-4">
          {formError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {formError}
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Device Name</label>
            <Input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. qa-payments-arm64-04"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Base Template</label>
              <Select value={templateId} onChange={(e) => handleTemplateSelect(e.target.value)}>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Egress Proxy</label>
              <Select value={proxyId} onChange={(e) => setProxyId(e.target.value)}>
                <option value="">Direct (No Proxy)</option>
                {proxies.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label} ({p.countryCode})
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Android OS</label>
              <Select
                value={androidVersion}
                onChange={(e) => setAndroidVersion(e.target.value as '14.0' | '13.0')}
              >
                <option value="14.0">Android 14.0</option>
                <option value="13.0">Android 13.0</option>
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Architecture</label>
              <Select value={arch} onChange={(e) => setArch(e.target.value as 'arm64' | 'x86_64')}>
                <option value="arm64">ARM64</option>
                <option value="x86_64">x86_64</option>
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Resolution</label>
              <Select
                value={resolution}
                onChange={(e) => setResolution(e.target.value as '1080x2400' | '1080x2340' | '720x1600')}
              >
                <option value="1080x2400">1080x2400</option>
                <option value="1080x2340">1080x2340</option>
                <option value="720x1600">720x1600 (720p)</option>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Initial Mock Latitude</label>
              <Input value={mockLat} onChange={(e) => setMockLat(e.target.value)} className="font-mono" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Initial Mock Longitude</label>
              <Input value={mockLng} onChange={(e) => setMockLng(e.target.value)} className="font-mono" />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setProvisionModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Provisioning...' : 'Create Instance'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
