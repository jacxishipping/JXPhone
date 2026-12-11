import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  Lock,
  Play,
  Send,
  Terminal,
  Unlock,
  Zap,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { CloudDevice, RingBufferFrame, UsageLogItem } from '../types/platform.ts';
import { AndroidPhoneCanvas } from './AndroidPhoneCanvas.tsx';
import { Button, Input, Select, cn } from './ui.tsx';

interface LiveConsoleViewProps {
  devices: CloudDevice[];
  selectedDeviceId: string | null;
  onSelectDevice: (id: string) => void;
  onRefreshWorkspace: () => Promise<void>;
  onLifecycle: (
    deviceId: string,
    action: 'start' | 'stop' | 'snapshot' | 'wipe' | 'lock' | 'unlock' | 'toggle_som' | 'set_location',
    extra?: Record<string, unknown>,
  ) => Promise<void>;
  initialLogs: UsageLogItem[];
}

interface StreamTimelineEntry {
  id: string;
  timestamp: string;
  kind: 'frame' | 'tool';
  label: string;
  detail: string;
  actor: string;
}

export function LiveConsoleView({
  devices,
  selectedDeviceId,
  onSelectDevice,
  onRefreshWorkspace,
  onLifecycle,
  initialLogs,
}: LiveConsoleViewProps) {
  const activeDevice = useMemo(
    () => devices.find((d) => d.id === selectedDeviceId) ?? devices[0] ?? null,
    [devices, selectedDeviceId],
  );

  const [frame, setFrame] = useState<RingBufferFrame | null>(null);
  const [showSom, setShowSom] = useState(true);
  const [wsConnected, setWsConnected] = useState(false);
  const [effectiveFps, setEffectiveFps] = useState<number>(2.0);
  const [streamInfo, setStreamInfo] = useState<{
    mcpUrl: string;
    sseUrl: string;
    wsUrl: string;
    expiresAt: string;
  } | null>(null);

  const [inspectorTab, setInspectorTab] = useState<'connect' | 'playground' | 'timeline'>('connect');
  const [snippetTarget, setSnippetTarget] = useState<'claude' | 'cursor' | 'gemini'>('claude');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Direct text input bar
  const [quickText, setQuickText] = useState('');

  // MCP Tool Playground state
  const [selectedTool, setSelectedTool] = useState<string>('observe_screen');
  const [toolMarkId, setToolMarkId] = useState('2');
  const [toolText, setToolText] = useState('AGENT15');
  const [toolPackage, setToolPackage] = useState('com.android.chrome');
  const [toolAppAction, setToolAppAction] = useState<'install' | 'launch' | 'force_stop' | 'clear_data'>('launch');
  const [toolLat, setToolLat] = useState('35.6762');
  const [toolLng, setToolLng] = useState('139.6503');
  const [toolOutput, setToolOutput] = useState<string>('');
  const [runningTool, setRunningTool] = useState(false);
  const [runningDemo, setRunningDemo] = useState(false);

  // Timeline
  const [frameEvents, setFrameEvents] = useState<StreamTimelineEntry[]>([]);
  const [dbLogs, setDbLogs] = useState<UsageLogItem[]>(initialLogs);
  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    setDbLogs(initialLogs);
  }, [initialLogs]);

  useEffect(() => {
    if (!activeDevice) return;
    setShowSom(activeDevice.somOverlayEnabled);

    let cancelled = false;
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }

    (async () => {
      try {
        const res = await authFetch(`/api/devices/${activeDevice.id}/stream-token`);
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (cancelled) return;

        setStreamInfo({
          mcpUrl: data.mcpUrl,
          sseUrl: data.sseUrl,
          wsUrl: data.wsUrl,
          expiresAt: data.expiresAt,
        });
        if (data.frame) {
          setFrame(data.frame);
          setEffectiveFps(data.frame.effectiveFps ?? 2.0);
        }

        const ws = new WebSocket(data.wsUrl);
        wsRef.current = ws;
        ws.onopen = () => {
          if (!cancelled) setWsConnected(true);
        };
        ws.onclose = () => {
          if (!cancelled) setWsConnected(false);
        };
        ws.onmessage = (evt) => {
          try {
            const msg = JSON.parse(evt.data);
            if (msg.type === 'vision_frame' && msg.frame) {
              const incoming = msg.frame as RingBufferFrame;
              setFrame(incoming);
              setEffectiveFps(incoming.effectiveFps);
              setFrameEvents((prev) => [
                {
                  id: `f-${incoming.sequence}-${incoming.timestampMs}`,
                  timestamp: new Date(incoming.timestampMs).toTimeString().slice(0, 8),
                  kind: 'frame',
                  label: `Frame #${incoming.sequence} (${incoming.screen})`,
                  detail: `diff ${incoming.diffPct.toFixed(1)}% · ${incoming.marks.length} SoM nodes · ${incoming.effectiveFps} FPS`,
                  actor: incoming.state.lastCursor?.actor ?? 'system',
                },
                ...prev.slice(0, 29),
              ]);
            } else if (msg.type === 'adaptive_fps_tick') {
              setEffectiveFps(msg.effective_fps);
            }
          } catch {
            // ignore malformed frame
          }
        };
      } catch {
        setWsConnected(false);
      }
    })();

    return () => {
      cancelled = true;
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [activeDevice?.id]);

  const refreshDeviceLogs = async (deviceId: string) => {
    try {
      const res = await authFetch(`/api/logs?deviceId=${encodeURIComponent(deviceId)}`);
      if (res.ok) {
        const data = await res.json();
        setDbLogs(data.logs ?? []);
      }
    } catch {
      // ignore
    }
  };

  const sendHumanInput = async (payload: Record<string, unknown>) => {
    if (!activeDevice) return;
    const res = await authFetch(`/api/devices/${activeDevice.id}/input`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      const data = await res.json();
      if (data.frame) setFrame(data.frame);
      await refreshDeviceLogs(activeDevice.id);
    }
  };

  const handleToggleSom = async () => {
    if (!activeDevice) return;
    const next = !showSom;
    setShowSom(next);
    await onLifecycle(activeDevice.id, 'toggle_som', { somEnabled: next });
  };

  const handleCopy = async (id: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
  };

  const invokePlaygroundTool = async (tool: string, args: Record<string, unknown>) => {
    setRunningTool(true);
    try {
      const res = await authFetch('/api/mcp/playground', {
        method: 'POST',
        body: JSON.stringify({ tool, arguments: args }),
      });
      const data = await res.json();
      setToolOutput(JSON.stringify(data, null, 2));
      if (activeDevice) await refreshDeviceLogs(activeDevice.id);
      return data;
    } finally {
      setRunningTool(false);
    }
  };

  const handleRunPlayground = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDevice) return;
    let args: Record<string, unknown> = {};
    if (selectedTool === 'list_devices') {
      args = {};
    } else if (selectedTool === 'observe_screen') {
      args = { device_id: activeDevice.id, mode: showSom ? 'annotated' : 'raw', max_fps: 2 };
    } else if (selectedTool === 'tap_mark') {
      args = { device_id: activeDevice.id, mark_id: Number(toolMarkId) || 1 };
    } else if (selectedTool === 'input_text') {
      args = { device_id: activeDevice.id, text: toolText, press_enter: false };
    } else if (selectedTool === 'swipe') {
      args = { device_id: activeDevice.id, start_x: 540, start_y: 1700, end_x: 540, end_y: 650, duration_ms: 320 };
    } else if (selectedTool === 'manage_app') {
      args = { device_id: activeDevice.id, action: toolAppAction, package_or_url: toolPackage };
    } else if (selectedTool === 'set_mock_location') {
      args = { device_id: activeDevice.id, lat: Number(toolLat), lng: Number(toolLng) };
    } else if (selectedTool === 'key_event') {
      args = { device_id: activeDevice.id, keycode: 'HOME' };
    } else if (selectedTool === 'wait_for_screen_change') {
      args = { device_id: activeDevice.id, timeout_ms: 2500, min_diff_pct: 2.0 };
    }
    await invokePlaygroundTool(selectedTool, args);
    await onRefreshWorkspace();
  };

  const runAutonomousAgentDemo = async () => {
    if (!activeDevice || activeDevice.status !== 'running' || runningDemo) return;
    setRunningDemo(true);
    setShowSom(true);
    setInspectorTab('playground');
    const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));
    try {
      await onLifecycle(activeDevice.id, 'lock', { agentName: 'gemini-vision-agent' });
      await invokePlaygroundTool('key_event', { device_id: activeDevice.id, keycode: 'HOME' });
      await delay(650);
      await invokePlaygroundTool('observe_screen', { device_id: activeDevice.id, mode: 'annotated', max_fps: 5 });
      await delay(650);
      await invokePlaygroundTool('tap_mark', { device_id: activeDevice.id, mark_id: 2 }); // Chrome
      await delay(750);
      await invokePlaygroundTool('tap_mark', { device_id: activeDevice.id, mark_id: 5 }); // Promo input
      await delay(600);
      await invokePlaygroundTool('input_text', { device_id: activeDevice.id, text: 'DROID2026', press_enter: false });
      await delay(650);
      await invokePlaygroundTool('tap_mark', { device_id: activeDevice.id, mark_id: 6 }); // Apply code
      await delay(750);
      await invokePlaygroundTool('tap_mark', { device_id: activeDevice.id, mark_id: 7 }); // Complete checkout
      await onRefreshWorkspace();
    } finally {
      setRunningDemo(false);
    }
  };

  if (!activeDevice) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-12 text-center">
        <h3 className="text-base font-semibold text-slate-900">No virtual devices available</h3>
        <p className="mt-1 text-sm text-slate-500">Provision a device in the Fleet Manager to open the Live Console.</p>
      </div>
    );
  }

  const originMcp = streamInfo?.mcpUrl ?? `${window.location.origin}/api/mcp`;
  const configSnippets: Record<'claude' | 'cursor' | 'gemini', string> = {
    claude: JSON.stringify(
      {
        mcpServers: {
          droidgrid: {
            url: originMcp,
            headers: {
              Authorization: 'Bearer <YOUR_DG_MCP_LIVE_KEY>',
            },
          },
        },
      },
      null,
      2,
    ),
    cursor: JSON.stringify(
      {
        mcpServers: {
          'droidgrid-android': {
            type: 'streamable-http',
            url: originMcp,
            headers: {
              Authorization: 'Bearer <YOUR_DG_MCP_LIVE_KEY>',
            },
          },
        },
      },
      null,
      2,
    ),
    gemini: `// Subscribe to live frames & call MCP tools for ${activeDevice.name}
const streamUrl = "${streamInfo?.wsUrl ?? 'wss://<host>/stream/agent/' + activeDevice.id}";
const mcpEndpoint = "${originMcp}";
// Resource URI: android://devices/${activeDevice.id}/screen/live
// Stream URI:   android://devices/${activeDevice.id}/stream/webrtc`,
  };

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
      {/* Left Column: Live WebRTC / WebSocket Phone Canvas & Agent Vision Controls */}
      <div className="flex flex-col rounded-xl border border-slate-200 bg-white xl:col-span-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <Select
              value={activeDevice.id}
              onChange={(e) => onSelectDevice(e.target.value)}
              className="h-8 w-56 text-xs font-medium"
              aria-label="Select active device"
            >
              {devices.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.status})
                </option>
              ))}
            </Select>
            <div className="flex items-center gap-1.5 text-xs text-slate-600 whitespace-nowrap">
              <span
                className={cn(
                  'inline-block h-2 w-2 rounded-full',
                  wsConnected && activeDevice.status === 'running' ? 'bg-emerald-600' : 'bg-slate-400',
                )}
              />
              <span className="font-mono tabular-nums">
                {wsConnected && activeDevice.status === 'running' ? `${effectiveFps.toFixed(1)} FPS` : 'Idle'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant={showSom ? 'primary' : 'secondary'}
              onClick={handleToggleSom}
              title="Toggle Set-of-Mark AI Agent Vision Overlay"
            >
              {showSom ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
              Agent Vision Overlay
            </Button>
            {activeDevice.agentLockedBy ? (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => onLifecycle(activeDevice.id, 'unlock')}
                title="Release AI Agent Control Lock"
              >
                <Unlock className="h-3.5 w-3.5 text-amber-600" />
                Release Lock
              </Button>
            ) : (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => onLifecycle(activeDevice.id, 'lock', { agentName: 'mcp-agent-session' })}
              >
                <Lock className="h-3.5 w-3.5" />
                Lock for Agent
              </Button>
            )}
          </div>
        </div>

        {/* Canvas Viewport */}
        <div className="flex flex-1 flex-col items-center justify-center bg-slate-50/70 px-6 py-6">
          <AndroidPhoneCanvas
            device={activeDevice}
            frame={frame}
            showSomOverlay={showSom}
            onTap={(x, y) => sendHumanInput({ type: 'tap', x, y })}
            onTapMark={(markId) => sendHumanInput({ type: 'tap_mark', markId })}
            onKeyEvent={(keycode) => sendHumanInput({ type: 'key_event', keycode })}
            onSnapshot={() => onLifecycle(activeDevice.id, 'snapshot')}
          />

          {/* Quick Keyboard Input Bar */}
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!quickText.trim()) return;
              await sendHumanInput({ type: 'input_text', text: quickText.trim(), pressEnter: true });
              setQuickText('');
            }}
            className="mt-5 flex w-full max-w-[388px] items-center gap-2"
          >
            <Input
              value={quickText}
              onChange={(e) => setQuickText(e.target.value)}
              disabled={activeDevice.status !== 'running'}
              placeholder="Send text to focused Android field..."
              className="h-9 text-xs"
            />
            <Button type="submit" size="sm" variant="secondary" disabled={activeDevice.status !== 'running'}>
              <Send className="h-3.5 w-3.5" />
              Type
            </Button>
          </form>
        </div>

        {/* Telemetry Footer (Real frame metrics only) */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-5 py-2.5 text-xs text-slate-500">
          <div className="flex items-center gap-2 font-mono tabular-nums">
            <span>Seq #{frame?.sequence ?? 0}</span>
            <span aria-hidden="true">·</span>
            <span>Diff {(frame?.diffPct ?? 0).toFixed(1)}%</span>
            <span aria-hidden="true">·</span>
            <span>{frame?.marks.length ?? 0} SoM elements</span>
          </div>
          <div className="font-mono tabular-nums">
            GPS {activeDevice.mockLat.toFixed(4)}, {activeDevice.mockLng.toFixed(4)}
          </div>
        </div>
      </div>

      {/* Right Column: MCP & Live Stream Inspector */}
      <div className="flex flex-col rounded-xl border border-slate-200 bg-white xl:col-span-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3">
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            {[
              { id: 'connect', label: 'Stream & Snippets' },
              { id: 'playground', label: 'MCP Playground' },
              { id: 'timeline', label: 'Live Timeline' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setInspectorTab(tab.id as 'connect' | 'playground' | 'timeline')}
                className={cn(
                  'rounded-md px-3 py-1 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap',
                  inspectorTab === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900',
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <Button
            size="sm"
            variant="secondary"
            disabled={activeDevice.status !== 'running' || runningDemo}
            onClick={runAutonomousAgentDemo}
          >
            <Zap className="h-3.5 w-3.5 text-amber-600" />
            {runningDemo ? 'Agent Running...' : 'Simulate MCP Agent'}
          </Button>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {inspectorTab === 'connect' && (
            <div className="space-y-5">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">MCP Endpoints & Live Vision Resources</h3>
                <p className="mt-1 text-xs text-slate-500">
                  Authenticate with a workspace-scoped Bearer token from the MCP Keys tab.
                </p>

                <div className="mt-3 divide-y divide-slate-200 rounded-lg border border-slate-200">
                  {[
                    { id: 'mcp', label: 'MCP Streamable HTTP', value: originMcp },
                    { id: 'sse', label: 'MCP SSE Notifications', value: streamInfo?.sseUrl ?? `${window.location.origin}/api/mcp/sse?device_id=${activeDevice.id}` },
                    { id: 'res1', label: 'Live Screen Resource', value: `android://devices/${activeDevice.id}/screen/live` },
                    { id: 'res2', label: 'WebRTC Stream Resource', value: `android://devices/${activeDevice.id}/stream/webrtc` },
                    { id: 'ws', label: 'Signed Vision WebSocket', value: streamInfo?.wsUrl ?? 'Loading stream token...' },
                  ].map((row) => (
                    <div key={row.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                      <div className="min-w-0 flex-1">
                        <div className="text-[11px] font-medium text-slate-500">{row.label}</div>
                        <div className="mt-0.5 truncate font-mono text-xs text-slate-900">{row.value}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopy(row.id, row.value)}
                        className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer shrink-0"
                        aria-label={`Copy ${row.label}`}
                      >
                        {copiedId === row.id ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Client Integration Snippets */}
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900">One-Click Client Configuration</h3>
                  <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                    {([
                      ['claude', 'Claude Desktop'],
                      ['cursor', 'Cursor'],
                      ['gemini', 'Gemini Live'],
                    ] as const).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setSnippetTarget(key)}
                        className={cn(
                          'rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer whitespace-nowrap',
                          snippetTarget === key ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900',
                        )}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="relative mt-3 overflow-hidden rounded-lg border border-slate-200 bg-slate-950">
                  <button
                    type="button"
                    onClick={() => handleCopy(`snippet-${snippetTarget}`, configSnippets[snippetTarget])}
                    className="absolute top-2.5 right-2.5 inline-flex items-center gap-1.5 rounded-md bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700 cursor-pointer"
                  >
                    {copiedId === `snippet-${snippetTarget}` ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        Copy
                      </>
                    )}
                  </button>
                  <pre className="overflow-x-auto p-4 font-mono text-xs leading-relaxed text-slate-200">
                    {configSnippets[snippetTarget]}
                  </pre>
                </div>
              </div>

              {/* Active Set-of-Mark Element Index */}
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Current Set-of-Mark Index ({frame?.marks.length ?? 0} nodes)
                </h3>
                <div className="mt-2 max-h-48 overflow-y-auto rounded-lg border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-slate-500">
                      <tr>
                        <th className="px-3 py-2 font-medium">#</th>
                        <th className="px-3 py-2 font-medium">Label</th>
                        <th className="px-3 py-2 font-medium">Role</th>
                        <th className="px-3 py-2 text-right font-medium">Center (x, y)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {(frame?.marks ?? []).map((m) => (
                        <tr
                          key={m.mark_id}
                          onClick={() => sendHumanInput({ type: 'tap_mark', markId: m.mark_id })}
                          className="cursor-pointer hover:bg-blue-50/50"
                        >
                          <td className="px-3 py-1.5 font-mono font-semibold text-blue-700 tabular-nums">
                            {m.mark_id}
                          </td>
                          <td className="px-3 py-1.5 text-slate-900">{m.label}</td>
                          <td className="px-3 py-1.5 font-mono text-slate-500">{m.role}</td>
                          <td className="px-3 py-1.5 text-right font-mono text-slate-600 tabular-nums">
                            {m.center.x}, {m.center.y}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {inspectorTab === 'playground' && (
            <div className="space-y-4">
              <form onSubmit={handleRunPlayground} className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/70 p-4">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-slate-800">MCP Tool Invocation</label>
                  <span className="font-mono text-[11px] text-slate-500">POST /api/mcp</span>
                </div>

                <Select value={selectedTool} onChange={(e) => setSelectedTool(e.target.value)}>
                  <option value="observe_screen">observe_screen(device_id, mode, max_fps)</option>
                  <option value="tap_mark">tap_mark(device_id, mark_id)</option>
                  <option value="input_text">input_text(device_id, text, press_enter)</option>
                  <option value="swipe">swipe(device_id, start_x, start_y, end_x, end_y)</option>
                  <option value="manage_app">manage_app(device_id, action, package_or_url)</option>
                  <option value="set_mock_location">set_mock_location(device_id, lat, lng)</option>
                  <option value="key_event">key_event(device_id, keycode)</option>
                  <option value="wait_for_screen_change">wait_for_screen_change(device_id, timeout_ms)</option>
                  <option value="list_devices">list_devices()</option>
                </Select>

                {selectedTool === 'tap_mark' && (
                  <div>
                    <label className="mb-1 block text-xs text-slate-600">Mark ID (from Set-of-Mark overlay)</label>
                    <Input
                      type="number"
                      min={1}
                      value={toolMarkId}
                      onChange={(e) => setToolMarkId(e.target.value)}
                      className="font-mono"
                    />
                  </div>
                )}

                {selectedTool === 'input_text' && (
                  <div>
                    <label className="mb-1 block text-xs text-slate-600">Text to type</label>
                    <Input value={toolText} onChange={(e) => setToolText(e.target.value)} />
                  </div>
                )}

                {selectedTool === 'manage_app' && (
                  <div className="grid grid-cols-2 gap-2">
                    <Select
                      value={toolAppAction}
                      onChange={(e) => setToolAppAction(e.target.value as 'install' | 'launch' | 'force_stop' | 'clear_data')}
                    >
                      <option value="launch">launch</option>
                      <option value="install">install</option>
                      <option value="force_stop">force_stop</option>
                      <option value="clear_data">clear_data</option>
                    </Select>
                    <Input
                      value={toolPackage}
                      onChange={(e) => setToolPackage(e.target.value)}
                      placeholder="Package name or HTTPS APK URL"
                    />
                  </div>
                )}

                {selectedTool === 'set_mock_location' && (
                  <div className="grid grid-cols-2 gap-2">
                    <Input value={toolLat} onChange={(e) => setToolLat(e.target.value)} placeholder="Latitude" className="font-mono" />
                    <Input value={toolLng} onChange={(e) => setToolLng(e.target.value)} placeholder="Longitude" className="font-mono" />
                  </div>
                )}

                <Button type="submit" disabled={runningTool} className="w-full">
                  <Play className="h-3.5 w-3.5" />
                  {runningTool ? 'Executing MCP Tool...' : `Execute ${selectedTool}`}
                </Button>
              </form>

              <div>
                <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                  <Terminal className="h-3.5 w-3.5 text-slate-500" />
                  MCP Response Payload
                </div>
                <pre className="max-h-[380px] overflow-auto rounded-lg border border-slate-200 bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-200">
                  {toolOutput || '// Execute any MCP tool above or click "Simulate MCP Agent" to inspect structured responses.'}
                </pre>
              </div>
            </div>
          )}

          {inspectorTab === 'timeline' && (
            <div className="space-y-5">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Real-Time Frame Push Stream</h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Adaptive rate throttling drops to 0.5 FPS on idle screens and bursts up to 8.0 FPS during transitions.
                </p>
                {frameEvents.length === 0 ? (
                  <div className="mt-3 rounded-lg border border-slate-200 px-4 py-6 text-center text-xs text-slate-500">
                    Interact with the phone or invoke an MCP tool to observe live frame delta events.
                  </div>
                ) : (
                  <div className="mt-3 max-h-56 divide-y divide-slate-200 overflow-y-auto rounded-lg border border-slate-200">
                    {frameEvents.map((ev) => (
                      <div key={ev.id} className="flex items-center justify-between gap-3 px-3.5 py-2 text-xs">
                        <div className="min-w-0">
                          <div className="font-medium text-slate-900 truncate">{ev.label}</div>
                          <div className="font-mono text-[11px] text-slate-500">{ev.detail}</div>
                        </div>
                        <div className="text-right font-mono text-[11px] text-slate-500 shrink-0 tabular-nums">
                          {ev.timestamp}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <h3 className="text-sm font-semibold text-slate-900">Persisted Action Audit Log</h3>
                <div className="mt-2 max-h-72 overflow-y-auto rounded-lg border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-slate-500">
                      <tr>
                        <th className="px-3 py-2 font-medium">Action / Tool</th>
                        <th className="px-3 py-2 font-medium">Actor</th>
                        <th className="px-3 py-2 text-right font-medium">Latency</th>
                        <th className="px-3 py-2 text-right font-medium">Time</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {dbLogs.map((log) => (
                        <tr key={log.id}>
                          <td className="px-3 py-2 font-mono text-slate-900">{log.toolName ?? log.eventType}</td>
                          <td className="px-3 py-2 text-slate-600">{log.actor}</td>
                          <td className="px-3 py-2 text-right font-mono text-slate-700 tabular-nums">
                            {log.latencyMs}ms
                          </td>
                          <td className="px-3 py-2 text-right font-mono text-slate-500 tabular-nums">
                            {new Date(log.createdAt).toTimeString().slice(0, 8)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
