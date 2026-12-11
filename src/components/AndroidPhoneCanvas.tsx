import React, { useRef } from 'react';
import {
  Camera,
  ChevronLeft,
  Circle,
  Compass,
  FileText,
  Globe,
  MapPin,
  Package,
  Power,
  RefreshCw,
  Settings,
  ShieldCheck,
  Square,
  Volume1,
  Volume2,
  Wifi,
} from 'lucide-react';
import type { CloudDevice, RingBufferFrame } from '../types/platform.ts';
import { cn } from './ui.tsx';

interface AndroidPhoneCanvasProps {
  device: CloudDevice;
  frame: RingBufferFrame | null;
  showSomOverlay: boolean;
  onTap?: (x: number, y: number) => void;
  onTapMark?: (markId: number) => void;
  onKeyEvent?: (keycode: 'HOME' | 'BACK' | 'APP_SWITCH' | 'VOLUME_UP' | 'VOLUME_DOWN' | 'POWER') => void;
  onSnapshot?: () => void;
  compact?: boolean;
}

export function AndroidPhoneCanvas({
  device,
  frame,
  showSomOverlay,
  onTap,
  onTapMark,
  onKeyEvent,
  onSnapshot,
  compact = false,
}: AndroidPhoneCanvasProps) {
  const screenRef = useRef<HTMLDivElement | null>(null);
  const state = frame?.state;
  const marks = frame?.marks ?? [];
  const isRunning = device.status === 'running';
  const dark = state?.darkMode ?? false;

  const handleSurfaceClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (compact || !onTap || !isRunning || !screenRef.current) return;
    const rect = screenRef.current.getBoundingClientRect();
    const x = Math.round(((e.clientX - rect.left) / rect.width) * 1080);
    const y = Math.round(((e.clientY - rect.top) / rect.height) * 2400);
    onTap(Math.max(0, Math.min(1080, x)), Math.max(0, Math.min(2400, y)));
  };

  if (compact) {
    return (
      <div className="relative mx-auto aspect-[9/19.5] w-full max-w-[144px] overflow-hidden rounded-[18px] border-[4px] border-slate-900 bg-slate-950 shadow-sm">
        {!isRunning ? (
          <div className="flex h-full flex-col items-center justify-center bg-slate-900 px-2 text-center">
            <Power className="h-4 w-4 text-slate-500" />
            <span className="mt-1.5 text-[10px] font-medium text-slate-400">Powered Off</span>
          </div>
        ) : (
          <div className="flex h-full flex-col bg-slate-50 text-slate-900">
            <div className="flex items-center justify-between bg-slate-900 px-2 py-1 text-[8px] font-mono text-slate-200">
              <span>Android {device.androidVersion}</span>
              <span>{device.arch}</span>
            </div>
            <div className="flex-1 p-2">
              <div className="rounded bg-white p-1.5 border border-slate-200">
                <div className="text-[9px] font-semibold text-slate-800 truncate">
                  {device.live?.screen ? `Screen: ${device.live.screen}` : 'Home Launcher'}
                </div>
                <div className="mt-1 grid grid-cols-4 gap-1">
                  <div className="aspect-square rounded bg-blue-600/15 border border-blue-600/30" />
                  <div className="aspect-square rounded bg-emerald-600/15 border border-emerald-600/30" />
                  <div className="aspect-square rounded bg-slate-200" />
                  <div className="aspect-square rounded bg-amber-500/15 border border-amber-500/30" />
                </div>
              </div>
              <div className="mt-1.5 rounded bg-slate-900/5 p-1.5 text-[8px] font-mono text-slate-600">
                {device.mockLat.toFixed(2)}, {device.mockLng.toFixed(2)}
              </div>
            </div>
            {device.somOverlayEnabled && (
              <div className="pointer-events-none absolute inset-x-2 top-8 bottom-4 rounded border border-dashed border-blue-600/70" />
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex items-start justify-center gap-4">
      {/* Dark Metallic Hardware Bezel */}
      <div className="relative w-[332px] shrink-0 rounded-[36px] border-[8px] border-slate-900 bg-slate-950 p-1.5 shadow-lg">
        {/* Top Speaker / Camera Notch */}
        <div className="mx-auto mb-1.5 h-1.5 w-16 rounded-full bg-slate-800" />

        {/* Interactive 1080x2400 Mapped Display Canvas */}
        <div
          ref={screenRef}
          onClick={handleSurfaceClick}
          className={cn(
            'relative aspect-[9/20] w-full overflow-hidden rounded-[24px] select-none transition-colors',
            !isRunning || !state?.screenAwake
              ? 'bg-slate-950 text-slate-200'
              : dark
                ? 'bg-slate-900 text-slate-100'
                : 'bg-slate-50 text-slate-900',
            isRunning ? 'cursor-crosshair' : 'cursor-not-allowed',
          )}
        >
          {!isRunning ? (
            <div className="flex h-full flex-col items-center justify-center px-6 text-center">
              <Power className="h-8 w-8 text-slate-600" />
              <p className="mt-3 text-sm font-semibold text-slate-200">Container Stopped</p>
              <p className="mt-1 text-xs text-slate-400">
                Start this Redroid instance to resume WebRTC playback and MCP vision streaming.
              </p>
            </div>
          ) : !state?.screenAwake ? (
            <div className="flex h-full flex-col items-center justify-center px-6 text-center">
              <p className="font-mono text-2xl font-semibold text-slate-300 tabular-nums">
                {new Date().toTimeString().slice(0, 5)}
              </p>
              <p className="mt-2 text-xs text-slate-400">Display asleep · Click or press Power to wake</p>
            </div>
          ) : (
            <div className="flex h-full flex-col">
              {/* Android Status Bar */}
              <div className="flex h-[4.6%] items-center justify-between bg-slate-950 px-3 text-[10px] font-mono text-slate-200 tabular-nums">
                <span>16:04</span>
                <div className="flex items-center gap-2">
                  {state.proxyActive && <ShieldCheck className="h-3 w-3 text-emerald-400" />}
                  {state.wifiEnabled && <Wifi className="h-3 w-3 text-slate-200" />}
                  <span>{state.batteryPct}%</span>
                </div>
              </div>

              {/* Active Android Screen Body */}
              <div className="relative flex-1 overflow-hidden px-3 pt-3 pb-10">
                {state.screen === 'home' && (
                  <div className="flex h-full flex-col">
                    {/* Launcher Search Bar */}
                    <div
                      className={cn(
                        'mt-[4%] flex h-10 items-center justify-between rounded-xl border px-3 text-xs',
                        dark ? 'border-slate-700 bg-slate-800 text-slate-300' : 'border-slate-200 bg-white text-slate-500',
                      )}
                    >
                      <span>{state.browserSearchDraft || 'Search apps or web...'}</span>
                      <Globe className="h-3.5 w-3.5 text-slate-400" />
                    </div>

                    {/* App Icon Grid */}
                    <div className="mt-8 grid grid-cols-4 gap-3 text-center">
                      {[
                        { label: 'Chrome', icon: Globe, tone: 'bg-blue-600 text-white' },
                        { label: 'Maps', icon: Compass, tone: 'bg-emerald-600 text-white' },
                        { label: 'Settings', icon: Settings, tone: 'bg-slate-700 text-white' },
                        { label: 'APK Hub', icon: Package, tone: 'bg-amber-600 text-white' },
                        { label: 'Notes', icon: FileText, tone: 'bg-indigo-600 text-white' },
                      ].map((app) => (
                        <div key={app.label} className="flex flex-col items-center">
                          <div className={cn('flex h-11 w-11 items-center justify-center rounded-xl shadow-xs', app.tone)}>
                            <app.icon className="h-5 w-5" />
                          </div>
                          <span className="mt-1.5 text-[10px] font-medium truncate w-full">{app.label}</span>
                        </div>
                      ))}
                    </div>

                    {/* GPS & Proxy Widgets */}
                    <div
                      className={cn(
                        'mt-auto mb-3 rounded-xl border p-3',
                        dark ? 'border-slate-700 bg-slate-800/90' : 'border-slate-200 bg-white',
                      )}
                    >
                      <div className="flex items-center justify-between text-[10px] font-semibold">
                        <span className="flex items-center gap-1.5">
                          <MapPin className="h-3.5 w-3.5 text-blue-600" />
                          Mock GPS Provider
                        </span>
                        <span className="font-mono text-emerald-600">ACTIVE</span>
                      </div>
                      <p className="mt-1 font-mono text-xs tabular-nums">
                        {state.mockLat.toFixed(4)}, {state.mockLng.toFixed(4)}
                      </p>
                    </div>

                    <div
                      className={cn(
                        'mb-4 rounded-xl border p-3',
                        dark ? 'border-slate-700 bg-slate-800/90' : 'border-slate-200 bg-white',
                      )}
                    >
                      <div className="flex items-center justify-between text-[10px] font-semibold">
                        <span>Egress Proxy Tunnel</span>
                        <span className="font-mono text-slate-500">
                          {device.proxy ? device.proxy.protocol.toUpperCase() : 'DIRECT'}
                        </span>
                      </div>
                      <p className="mt-1 font-mono text-[11px] text-slate-500 truncate">
                        {device.proxy ? `${device.proxy.exitIp} · ${device.proxy.countryCode}` : 'No proxy assigned'}
                      </p>
                    </div>
                  </div>
                )}

                {state.screen === 'chrome' && (
                  <div className="flex h-full flex-col gap-3">
                    <div className="flex items-center gap-1.5">
                      <div
                        className={cn(
                          'flex-1 rounded-lg border px-2.5 py-2 font-mono text-[10px] truncate',
                          dark ? 'border-slate-700 bg-slate-800 text-slate-200' : 'border-slate-200 bg-white text-slate-700',
                        )}
                      >
                        {state.browserUrl}
                      </div>
                      <div
                        className={cn(
                          'flex h-8 w-8 items-center justify-center rounded-lg border',
                          dark ? 'border-slate-700 bg-slate-800' : 'border-slate-200 bg-white',
                        )}
                      >
                        <RefreshCw className="h-3.5 w-3.5 text-slate-500" />
                      </div>
                    </div>

                    <div className="text-xs font-semibold">{state.browserTitle}</div>

                    <div
                      className={cn(
                        'rounded-xl border p-3',
                        dark ? 'border-slate-700 bg-slate-800' : 'border-slate-200 bg-white',
                      )}
                    >
                      <div className="text-xs font-semibold">Pro Sensor Kit v2</div>
                      <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
                        <span>Qty 1 · Express Shipping</span>
                        <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">$129.00</span>
                      </div>
                    </div>

                    <div
                      className={cn(
                        'rounded-xl border p-3',
                        dark ? 'border-slate-700 bg-slate-800' : 'border-slate-200 bg-white',
                      )}
                    >
                      <div className="text-xs font-semibold">USB-C Capture Dock</div>
                      <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
                        <span>Qty 1 · In Stock</span>
                        <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">$55.00</span>
                      </div>
                    </div>

                    <div className="flex gap-2">
                      <div
                        className={cn(
                          'flex-1 rounded-lg border px-2.5 py-2 text-[11px]',
                          dark ? 'border-slate-700 bg-slate-800 text-slate-300' : 'border-slate-200 bg-white text-slate-500',
                        )}
                      >
                        {state.browserSearchDraft || 'Promo code (e.g. AGENT15)'}
                      </div>
                      <div className="flex items-center rounded-lg bg-slate-900 px-3 text-[11px] font-medium text-white">
                        Apply
                      </div>
                    </div>

                    <div className="mt-3 rounded-xl bg-blue-600 py-3 text-center text-xs font-semibold text-white">
                      Complete Checkout ($184.00)
                    </div>
                  </div>
                )}

                {state.screen === 'maps' && (
                  <div className="flex h-full flex-col gap-3">
                    <div
                      className={cn(
                        'rounded-xl border px-3 py-2 text-xs',
                        dark ? 'border-slate-700 bg-slate-800 text-slate-300' : 'border-slate-200 bg-white text-slate-500',
                      )}
                    >
                      Search destination...
                    </div>
                    <div className="relative flex-1 overflow-hidden rounded-xl border border-slate-200 bg-slate-200/70">
                      <div
                        className="absolute inset-0 opacity-35"
                        style={{
                          backgroundImage:
                            'linear-gradient(to right, #94a3b8 1px, transparent 1px), linear-gradient(to bottom, #94a3b8 1px, transparent 1px)',
                          backgroundSize: '24px 24px',
                        }}
                      />
                      <div className="relative flex h-full flex-col items-center justify-center p-4 text-center">
                        <div className="flex h-9 w-9 items-center justify-center rounded-full bg-blue-600 text-white shadow">
                          <MapPin className="h-4 w-4" />
                        </div>
                        <div className="mt-2 rounded-lg bg-white/95 px-2.5 py-1 font-mono text-[11px] font-semibold text-slate-900 shadow-xs tabular-nums">
                          {state.mockLat.toFixed(4)}, {state.mockLng.toFixed(4)}
                        </div>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-[11px] font-medium">
                      {['San Francisco', 'Tokyo', 'London', 'New York'].map((city) => (
                        <div
                          key={city}
                          className={cn(
                            'rounded-lg border px-2.5 py-2 text-center',
                            dark ? 'border-slate-700 bg-slate-800' : 'border-slate-200 bg-white',
                          )}
                        >
                          {city}
                        </div>
                      ))}
                    </div>
                    <div className="rounded-lg bg-blue-600 py-2.5 text-center text-xs font-semibold text-white">
                      Recenter GPS Pin
                    </div>
                  </div>
                )}

                {state.screen === 'settings' && (
                  <div className="flex h-full flex-col gap-2.5">
                    <div className="text-sm font-semibold">System Settings</div>
                    {[
                      { label: 'Wi-Fi Radio', value: state.wifiEnabled ? 'Connected' : 'Off', active: state.wifiEnabled },
                      { label: 'SOCKS5 Proxy Tunnel', value: state.proxyActive ? 'Enforced' : 'Bypassed', active: state.proxyActive },
                      { label: 'Mock GPS Provider', value: state.mockGpsEnabled ? 'Enabled' : 'Disabled', active: state.mockGpsEnabled },
                      { label: 'Dark Theme', value: state.darkMode ? 'On' : 'Off', active: state.darkMode },
                    ].map((row) => (
                      <div
                        key={row.label}
                        className={cn(
                          'flex items-center justify-between rounded-xl border px-3 py-3',
                          dark ? 'border-slate-700 bg-slate-800' : 'border-slate-200 bg-white',
                        )}
                      >
                        <div>
                          <div className="text-xs font-semibold">{row.label}</div>
                          <div className="text-[10px] text-slate-500">{row.value}</div>
                        </div>
                        <div
                          className={cn(
                            'h-5 w-9 rounded-full p-0.5 transition-colors',
                            row.active ? 'bg-blue-600' : 'bg-slate-300',
                          )}
                        >
                          <div
                            className={cn(
                              'h-4 w-4 rounded-full bg-white transition-transform',
                              row.active ? 'translate-x-4' : 'translate-x-0',
                            )}
                          />
                        </div>
                      </div>
                    ))}
                    <div className="mt-2 rounded-xl border border-slate-300 py-2.5 text-center text-xs font-medium">
                      Reset App Cache
                    </div>
                  </div>
                )}

                {state.screen === 'apk_store' && (
                  <div className="flex h-full flex-col gap-2.5">
                    <div className="text-sm font-semibold">APK Hub & Sideload</div>
                    <div
                      className={cn(
                        'rounded-xl border p-3',
                        dark ? 'border-slate-700 bg-slate-800' : 'border-slate-200 bg-white',
                      )}
                    >
                      <div className="text-xs font-semibold">Install com.demo.fintech</div>
                      <div className="mt-0.5 font-mono text-[10px] text-slate-500">ARM64 signed APK · 28.4 MB</div>
                    </div>
                    <div
                      className={cn(
                        'rounded-xl border p-3',
                        dark ? 'border-slate-700 bg-slate-800' : 'border-slate-200 bg-white',
                      )}
                    >
                      <div className="text-xs font-semibold">Install com.demo.delivery</div>
                      <div className="mt-0.5 font-mono text-[10px] text-slate-500">Universal APK · 19.1 MB</div>
                    </div>
                    <div className="mt-2 text-[11px] font-semibold text-slate-500">
                      Installed Packages ({state.installedApps.length})
                    </div>
                    <div className="space-y-1 overflow-y-auto text-[10px] font-mono">
                      {state.installedApps.map((app) => (
                        <div key={app.packageName} className="flex justify-between border-b border-slate-200/70 py-1">
                          <span className="truncate">{app.packageName}</span>
                          <span className="text-slate-500">{app.version}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {state.screen === 'notes' && (
                  <div className="flex h-full flex-col gap-3">
                    <div className="text-sm font-semibold">Field Notes</div>
                    <div
                      className={cn(
                        'h-56 rounded-xl border p-3 font-mono text-[11px] whitespace-pre-wrap overflow-y-auto',
                        dark ? 'border-slate-700 bg-slate-800 text-slate-200' : 'border-slate-200 bg-white text-slate-700',
                      )}
                    >
                      {state.notesContent || 'Empty note. Use input_text via MCP to write here.'}
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-xs font-medium">
                      <div className="rounded-lg bg-blue-600 py-2 text-center text-white">Append Time</div>
                      <div className="rounded-lg border border-slate-300 py-2 text-center">Clear</div>
                    </div>
                  </div>
                )}

                {state.screen === 'recents' && (
                  <div className="flex h-full flex-col gap-3 pt-4">
                    <div className="text-xs font-semibold text-slate-500">Recent Tasks</div>
                    <div className="rounded-xl border border-slate-300 bg-white p-4 text-slate-900">
                      <div className="text-xs font-semibold">Chrome · Mobile Checkout</div>
                      <div className="mt-1 font-mono text-[10px] text-slate-500 truncate">{state.browserUrl}</div>
                    </div>
                    <div className="rounded-xl border border-slate-300 bg-white p-4 text-slate-900">
                      <div className="text-xs font-semibold">Maps · Mock GPS</div>
                      <div className="mt-1 font-mono text-[10px] text-slate-500">
                        {state.mockLat.toFixed(4)}, {state.mockLng.toFixed(4)}
                      </div>
                    </div>
                    <div className="mt-4 rounded-lg bg-slate-900 py-2.5 text-center text-xs font-medium text-white">
                      Clear All Apps
                    </div>
                  </div>
                )}

                {/* Android Toast */}
                {state.toastMessage && (
                  <div className="pointer-events-none absolute inset-x-4 bottom-12 rounded-lg bg-slate-900/92 px-3 py-1.5 text-center text-[11px] font-medium text-white shadow">
                    {state.toastMessage}
                  </div>
                )}
              </div>

              {/* Android Software Navigation Bar */}
              <div className="flex h-[7.2%] items-center justify-around border-t border-slate-800/30 bg-slate-950 text-slate-300">
                <ChevronLeft className="h-4 w-4" />
                <Circle className="h-3.5 w-3.5" />
                <Square className="h-3.5 w-3.5" />
              </div>
            </div>
          )}

          {/* Live Toggleable AI Agent Set-of-Mark (SoM) Vision Overlay */}
          {isRunning && showSomOverlay && marks.length > 0 && (
            <div className="pointer-events-none absolute inset-0 z-10">
              {marks.map((m) => {
                const leftPct = (m.bounds[0] / 1080) * 100;
                const topPct = (m.bounds[1] / 2400) * 100;
                const widthPct = ((m.bounds[2] - m.bounds[0]) / 1080) * 100;
                const heightPct = ((m.bounds[3] - m.bounds[1]) / 2400) * 100;
                const isInput = m.editable;
                return (
                  <button
                    key={m.mark_id}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onTapMark?.(m.mark_id);
                    }}
                    title={`#${m.mark_id} · ${m.label} (${m.resource_id})`}
                    style={{
                      left: `${leftPct}%`,
                      top: `${topPct}%`,
                      width: `${widthPct}%`,
                      height: `${heightPct}%`,
                    }}
                    className={cn(
                      'pointer-events-auto absolute rounded border-[1.5px] transition-colors cursor-pointer',
                      isInput
                        ? 'border-amber-500 bg-amber-500/10 hover:bg-amber-500/20'
                        : 'border-blue-600 bg-blue-600/10 hover:bg-blue-600/20',
                    )}
                  >
                    <span
                      className={cn(
                        'absolute -top-3.5 -left-[1px] rounded-t px-1 py-0.2 font-mono text-[9px] font-semibold leading-tight text-white tabular-nums',
                        isInput ? 'bg-amber-600' : 'bg-blue-600',
                      )}
                    >
                      {m.mark_id}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Live AI Agent / Human Cursor Tap Ripple */}
          {isRunning && state?.lastCursor && (
            <div
              key={state.lastCursor.id}
              style={{
                left: `${(state.lastCursor.x / 1080) * 100}%`,
                top: `${(state.lastCursor.y / 2400) * 100}%`,
              }}
              className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-1/2"
            >
              <div
                className={cn(
                  'h-7 w-7 rounded-full border-2 animate-ping opacity-75',
                  state.lastCursor.actor === 'ai_agent' ? 'border-amber-500 bg-amber-500/25' : 'border-blue-600 bg-blue-600/25',
                )}
              />
              <div
                className={cn(
                  'absolute top-1/2 left-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full',
                  state.lastCursor.actor === 'ai_agent' ? 'bg-amber-500' : 'bg-blue-600',
                )}
              />
            </div>
          )}
        </div>
      </div>

      {/* Virtual Hardware Control Rail */}
      <div className="flex flex-col gap-2 pt-4">
        {[
          { label: 'Back', icon: ChevronLeft, action: () => onKeyEvent?.('BACK') },
          { label: 'Home', icon: Circle, action: () => onKeyEvent?.('HOME') },
          { label: 'Recents', icon: Square, action: () => onKeyEvent?.('APP_SWITCH') },
          { label: 'Volume Up', icon: Volume2, action: () => onKeyEvent?.('VOLUME_UP') },
          { label: 'Volume Down', icon: Volume1, action: () => onKeyEvent?.('VOLUME_DOWN') },
          { label: 'Power', icon: Power, action: () => onKeyEvent?.('POWER') },
          { label: 'Snapshot', icon: Camera, action: () => onSnapshot?.() },
        ].map((ctrl) => (
          <button
            key={ctrl.label}
            type="button"
            disabled={!isRunning}
            onClick={ctrl.action}
            title={ctrl.label}
            aria-label={ctrl.label}
            className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:text-slate-900 disabled:opacity-40 cursor-pointer transition-colors"
          >
            <ctrl.icon className="h-4 w-4" />
          </button>
        ))}
      </div>
    </div>
  );
}
