import React, { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Boxes,
  KeyRound,
  LogOut,
  MonitorPlay,
  Network,
  Plus,
  RefreshCw,
  Smartphone,
} from 'lucide-react';
import { auth, authFetch, logOut, signInWithGoogle } from './lib/firebase.ts';
import type { WorkspacePayload } from './types/platform.ts';
import { FleetManagerView } from './components/FleetManagerView.tsx';
import { LiveConsoleView } from './components/LiveConsoleView.tsx';
import { ArchitectureExplorerView, McpKeysView, ProxiesView } from './components/WorkspacePanels.tsx';
import { Button, cn } from './components/ui.tsx';

type NavSection = 'fleet' | 'console' | 'keys' | 'proxies' | 'architecture';

export default function App() {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [signingIn, setSigningIn] = useState(false);

  const [section, setSection] = useState<NavSection>('fleet');
  const [workspaceData, setWorkspaceData] = useState<WorkspacePayload | null>(null);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
  const [busyDeviceId, setBusyDeviceId] = useState<string | null>(null);
  const [provisionModalOpen, setProvisionModalOpen] = useState(false);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const fetchWorkspace = useCallback(async () => {
    if (!auth.currentUser) return;
    setLoadingWorkspace(true);
    setErrorBanner(null);
    try {
      const res = await authFetch('/api/workspace');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load workspace');
      setWorkspaceData(data);
      setSelectedDeviceId((prev) => prev ?? data.devices?.[0]?.id ?? null);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to reach DroidGrid control plane.');
    } finally {
      setLoadingWorkspace(false);
    }
  }, []);

  useEffect(() => {
    if (firebaseUser) {
      void fetchWorkspace();
    } else {
      setWorkspaceData(null);
    }
  }, [firebaseUser, fetchWorkspace]);

  const handleSignIn = async () => {
    setSigningIn(true);
    setErrorBanner(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Sign-in cancelled or blocked.');
    } finally {
      setSigningIn(false);
    }
  };

  const handleLifecycle = async (
    deviceId: string,
    action: 'start' | 'stop' | 'snapshot' | 'wipe' | 'lock' | 'unlock' | 'toggle_som' | 'set_location',
    extra?: Record<string, unknown>,
  ) => {
    setBusyDeviceId(deviceId);
    setErrorBanner(null);
    try {
      const res = await authFetch(`/api/devices/${deviceId}/lifecycle`, {
        method: 'POST',
        body: JSON.stringify({ action, ...(extra ?? {}) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Action failed');
      await fetchWorkspace();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Lifecycle action failed');
    } finally {
      setBusyDeviceId(null);
    }
  };

  const handleDeleteDevice = async (deviceId: string) => {
    setBusyDeviceId(deviceId);
    setErrorBanner(null);
    try {
      const res = await authFetch(`/api/devices/${deviceId}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Delete failed');
      if (selectedDeviceId === deviceId) setSelectedDeviceId(null);
      await fetchWorkspace();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to delete device');
    } finally {
      setBusyDeviceId(null);
    }
  };

  const handleProvision = async (payload: {
    name: string;
    templateId: string | null;
    proxyId: string | null;
    androidVersion: '13.0' | '14.0';
    arch: 'arm64' | 'x86_64';
    resolution: '1080x2400' | '1080x2340' | '720x1600';
    dpi: number;
    mockLat: number;
    mockLng: number;
  }) => {
    const res = await authFetch('/api/devices', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Provisioning failed');
    setSelectedDeviceId(data.device?.id ?? null);
    await fetchWorkspace();
  };

  if (!authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
        Loading DroidGrid...
      </div>
    );
  }

  // Authenticated Sign-In Gate
  if (!firebaseUser) {
    return (
      <div className="flex min-h-screen flex-col bg-slate-50">
        <header className="flex items-center justify-between gap-8 border-b border-slate-200 bg-white px-8 py-4">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            DroidGrid
          </span>
          <nav className="hidden items-center gap-6 text-sm font-medium text-slate-600 md:flex">
            <span>Redroid ARM64</span>
            <span>WebRTC Vision</span>
            <span>MCP Server</span>
            <span>Set-of-Mark</span>
          </nav>
          <Button onClick={handleSignIn} disabled={signingIn}>
            {signingIn ? 'Signing in...' : 'Sign in with Google'}
          </Button>
        </header>

        <main className="mx-auto grid w-full max-w-6xl flex-1 grid-cols-1 items-center gap-12 px-8 py-16 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <h1 className="max-w-xl text-4xl font-bold tracking-tight text-slate-900 [text-wrap:balance] sm:text-5xl">
              Cloud Android phones built for live AI agent vision and MCP control.
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-600">
              Provision isolated Android 14 containers with per-device SOCKS5 residential proxies, inspect screens
              over low-latency WebSocket and WebRTC streams, and expose Set-of-Mark visual overlays directly over the
              Model Context Protocol.
            </p>
            <div className="mt-8 grid grid-cols-1 gap-4 border-t border-slate-200 pt-6 sm:grid-cols-3">
              <div>
                <div className="font-mono text-sm font-semibold text-slate-900">Sub-50ms Ring Buffer</div>
                <p className="mt-1 text-xs text-slate-500">
                  Perceptual frame diffs push screen updates automatically without polling loops.
                </p>
              </div>
              <div>
                <div className="font-mono text-sm font-semibold text-slate-900">Set-of-Mark Overlays</div>
                <p className="mt-1 text-xs text-slate-500">
                  Clickable UI hierarchy nodes indexed and drawn live for reliable VLM tapping.
                </p>
              </div>
              <div>
                <div className="font-mono text-sm font-semibold text-slate-900">Scoped MCP Tokens</div>
                <p className="mt-1 text-xs text-slate-500">
                  Connect Claude Desktop, Cursor, or Gemini Live with per-device Bearer keys.
                </p>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-8 lg:col-span-5">
            <h2 className="text-lg font-semibold text-slate-900">Access your Cloud Fleet</h2>
            <p className="mt-1.5 text-sm text-slate-500">
              Sign in with Google to provision your multi-tenant workspace, manage virtual Android instances, and
              issue scoped MCP keys.
            </p>
            {errorBanner && (
              <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
                {errorBanner}
              </div>
            )}
            <div className="mt-6">
              <Button size="lg" className="w-full" onClick={handleSignIn} disabled={signingIn}>
                {signingIn ? 'Authenticating...' : 'Continue with Google'}
              </Button>
            </div>
            <p className="mt-4 text-xs text-slate-500">
              Your workspace devices, proxy pools, API key hashes, and audit logs persist in Cloud SQL PostgreSQL.
            </p>
          </div>
        </main>
      </div>
    );
  }

  const navItems: Array<{ id: NavSection; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'fleet', label: 'Fleet Manager', icon: Smartphone },
    { id: 'console', label: 'Live Console', icon: MonitorPlay },
    { id: 'keys', label: 'MCP Keys', icon: KeyRound },
    { id: 'proxies', label: 'Proxy Pool', icon: Network },
    { id: 'architecture', label: 'Architecture', icon: Boxes },
  ];

  const sectionTitleMap: Record<NavSection, string> = {
    fleet: 'Fleet Manager',
    console: 'Live Interactive Console',
    keys: 'MCP API Keys',
    proxies: 'Egress Proxy Pool',
    architecture: 'Monorepo & Infrastructure Blueprints',
  };

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      {/* Left Workspace Sidebar */}
      <aside className="flex w-[248px] shrink-0 flex-col border-r border-slate-200 bg-white">
        <div className="flex h-15 items-center border-b border-slate-200 px-5">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
            DroidGrid
          </span>
        </div>

        <nav className="flex-1 space-y-1 p-3" aria-label="Workspace navigation">
          {navItems.map((item) => {
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={cn(
                  'flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap',
                  active
                    ? 'bg-blue-50 text-blue-700'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
                )}
              >
                <item.icon className="h-4 w-4 shrink-0" />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 p-4">
          <div className="text-xs font-medium text-slate-900 truncate">
            {workspaceData?.workspace.name ?? firebaseUser.displayName ?? 'Cloud Fleet'}
          </div>
          <div className="mt-0.5 text-xs text-slate-500 truncate">{firebaseUser.email}</div>
          <button
            type="button"
            onClick={() => logOut()}
            className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign out
          </button>
        </div>
      </aside>

      {/* Main Workspace Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar Contract */}
        <header className="flex h-15 items-center justify-between gap-8 border-b border-slate-200 bg-white px-6">
          <div className="flex items-center gap-2 text-sm text-slate-500 whitespace-nowrap">
            <span>Workspace</span>
            <span aria-hidden="true">/</span>
            <span className="font-semibold text-slate-900">{sectionTitleMap[section]}</span>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <Button
              size="icon"
              variant="ghost"
              onClick={() => fetchWorkspace()}
              disabled={loadingWorkspace}
              aria-label="Refresh workspace"
              title="Refresh workspace"
            >
              <RefreshCw className={cn('h-4 w-4', loadingWorkspace && 'animate-spin')} />
            </Button>
            <Button
              size="sm"
              onClick={() => {
                setSection('fleet');
                setProvisionModalOpen(true);
              }}
            >
              <Plus className="h-4 w-4" />
              Provision Device
            </Button>
          </div>
        </header>

        <main className="flex-1 p-6">
          {errorBanner && (
            <div className="mb-5 flex items-center justify-between rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
              <span>{errorBanner}</span>
              <button
                type="button"
                onClick={() => setErrorBanner(null)}
                className="font-medium underline cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {loadingWorkspace && !workspaceData ? (
            <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-64 animate-pulse rounded-xl border border-slate-200 bg-white" />
              ))}
            </div>
          ) : workspaceData ? (
            <>
              {section === 'fleet' && (
                <FleetManagerView
                  devices={workspaceData.devices}
                  templates={workspaceData.templates}
                  proxies={workspaceData.proxies}
                  maxDevices={workspaceData.workspace.maxDevices}
                  busyDeviceId={busyDeviceId}
                  onOpenConsole={(id) => {
                    setSelectedDeviceId(id);
                    setSection('console');
                  }}
                  onLifecycle={(id, action) => handleLifecycle(id, action)}
                  onDelete={handleDeleteDevice}
                  onProvision={handleProvision}
                  provisionModalOpen={provisionModalOpen}
                  setProvisionModalOpen={setProvisionModalOpen}
                />
              )}

              {section === 'console' && (
                <LiveConsoleView
                  devices={workspaceData.devices}
                  selectedDeviceId={selectedDeviceId}
                  onSelectDevice={setSelectedDeviceId}
                  onRefreshWorkspace={fetchWorkspace}
                  onLifecycle={handleLifecycle}
                  initialLogs={workspaceData.usageLogs}
                />
              )}

              {section === 'keys' && (
                <McpKeysView
                  keys={workspaceData.mcpKeys}
                  devices={workspaceData.devices}
                  onRefresh={fetchWorkspace}
                />
              )}

              {section === 'proxies' && (
                <ProxiesView proxies={workspaceData.proxies} onRefresh={fetchWorkspace} />
              )}

              {section === 'architecture' && <ArchitectureExplorerView />}
            </>
          ) : null}
        </main>
      </div>
    </div>
  );
}
