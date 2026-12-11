import { EventEmitter } from 'node:events';
import crypto from 'node:crypto';

export type AndroidScreenId =
  | 'home'
  | 'chrome'
  | 'maps'
  | 'settings'
  | 'apk_store'
  | 'notes'
  | 'recents';

export interface SomMark {
  mark_id: number;
  role: 'button' | 'input' | 'toggle' | 'app_icon' | 'card' | 'nav';
  label: string;
  resource_id: string;
  bounds: [number, number, number, number]; // [x1, y1, x2, y2] in 1080x2400 space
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
  screenId?: AndroidScreenId;
}

export interface VirtualAndroidState {
  deviceId: string;
  screen: AndroidScreenId;
  history: AndroidScreenId[];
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
  screen: AndroidScreenId;
  marks: SomMark[];
  state: VirtualAndroidState;
}

export class AndroidRuntimeManager extends EventEmitter {
  private states = new Map<string, VirtualAndroidState>();
  private ringBuffers = new Map<string, RingBufferFrame[]>();
  private readonly maxBuffer = 60;

  ensureDevice(deviceId: string, initial?: { mockLat?: number; mockLng?: number }): VirtualAndroidState {
    let state = this.states.get(deviceId);
    if (!state) {
      state = {
        deviceId,
        screen: 'home',
        history: [],
        batteryPct: 94,
        wifiEnabled: true,
        proxyActive: true,
        mockGpsEnabled: true,
        darkMode: false,
        volumeLevel: 70,
        screenAwake: true,
        scrollY: 0,
        browserUrl: 'https://shop.demo.droidgrid.dev/checkout',
        browserTitle: 'Acme Mobile Checkout — Cart (2)',
        browserSearchDraft: '',
        notesContent: 'QA Run #412: Verify residential proxy egress & OTP autofill.',
        focusedInput: null,
        mockLat: initial?.mockLat ?? 37.7749,
        mockLng: initial?.mockLng ?? -122.4194,
        toastMessage: null,
        installedApps: [
          { packageName: 'com.android.chrome', name: 'Chrome', version: '131.0', running: true, screenId: 'chrome' },
          { packageName: 'com.google.android.apps.maps', name: 'Maps', version: '11.152', running: false, screenId: 'maps' },
          { packageName: 'com.android.settings', name: 'Settings', version: '14.0', running: false, screenId: 'settings' },
          { packageName: 'dev.droidgrid.apkstore', name: 'APK Hub', version: '2.4.1', running: false, screenId: 'apk_store' },
          { packageName: 'dev.droidgrid.notes', name: 'Field Notes', version: '1.8.0', running: false, screenId: 'notes' },
        ],
        lastCursor: null,
        sequence: 1,
        lastDiffPct: 100,
        lastChangedAtMs: Date.now(),
        effectiveFps: 5.0,
        frameHash: '',
      };
      state.frameHash = this.computeStateHash(state);
      this.states.set(deviceId, state);
      this.pushFrame(deviceId, state, 100);
    }
    return state;
  }

  private computeStateHash(state: VirtualAndroidState): string {
    const digestInput = JSON.stringify({
      screen: state.screen,
      wifi: state.wifiEnabled,
      proxy: state.proxyActive,
      gps: state.mockGpsEnabled,
      dark: state.darkMode,
      awake: state.screenAwake,
      scrollY: state.scrollY,
      url: state.browserUrl,
      draft: state.browserSearchDraft,
      notes: state.notesContent,
      lat: state.mockLat,
      lng: state.mockLng,
      apps: state.installedApps.map((a) => `${a.packageName}:${a.running}`),
      toast: state.toastMessage,
    });
    return crypto.createHash('sha256').update(digestInput).digest('hex').slice(0, 16);
  }

  getRecommendedFps(deviceId: string): number {
    const state = this.ensureDevice(deviceId);
    const idleMs = Date.now() - state.lastChangedAtMs;
    if (idleMs < 2000) return 8.0;
    if (idleMs < 6000) return 2.0;
    return 0.5;
  }

  getMarks(deviceId: string): SomMark[] {
    const state = this.ensureDevice(deviceId);
    if (!state.screenAwake) {
      return [
        this.makeMark(1, 'button', 'Wake Screen', 'com.android.systemui:id/wake', [160, 960, 920, 1180], true, false),
      ];
    }

    const marks: SomMark[] = [];
    let id = 1;
    const add = (
      role: SomMark['role'],
      label: string,
      resourceId: string,
      bounds: [number, number, number, number],
      editable = false,
    ) => {
      marks.push(this.makeMark(id++, role, label, resourceId, bounds, true, editable));
    };

    if (state.screen === 'home') {
      add('input', 'Search apps or web', 'com.google.android.launcher:id/search_bar', [72, 260, 1008, 404], true);
      add('app_icon', 'Chrome', 'com.android.chrome', [90, 560, 290, 790]);
      add('app_icon', 'Maps', 'com.google.android.apps.maps', [320, 560, 520, 790]);
      add('app_icon', 'Settings', 'com.android.settings', [560, 560, 760, 790]);
      add('app_icon', 'APK Hub', 'dev.droidgrid.apkstore', [790, 560, 990, 790]);
      add('app_icon', 'Field Notes', 'dev.droidgrid.notes', [90, 860, 290, 1090]);
      add('card', 'GPS Spoofer Widget', 'dev.droidgrid.gps:id/widget', [72, 1210, 1008, 1510]);
      add('card', 'Active Proxy Tunnel', 'dev.droidgrid.proxy:id/status_card', [72, 1560, 1008, 1810]);
    } else if (state.screen === 'chrome') {
      add('input', 'Address Bar', 'com.android.chrome:id/url_bar', [72, 190, 840, 310], true);
      add('button', 'Reload Page', 'com.android.chrome:id/refresh_button', [864, 190, 1008, 310]);
      add('card', 'Item 1: Pro Sensor Kit', 'shop:id/cart_item_1', [72, 460, 1008, 760]);
      add('card', 'Item 2: USB-C Dock', 'shop:id/cart_item_2', [72, 800, 1008, 1100]);
      add('input', 'Promo Code Input', 'shop:id/promo_input', [72, 1160, 710, 1295], true);
      add('button', 'Apply Code', 'shop:id/apply_promo_btn', [734, 1160, 1008, 1295]);
      add('button', 'Complete Checkout ($184.00)', 'shop:id/checkout_cta', [72, 1460, 1008, 1620]);
    } else if (state.screen === 'maps') {
      add('input', 'Search destination', 'com.google.android.apps.maps:id/search_omnibox', [72, 190, 1008, 320], true);
      add('button', 'Preset: San Francisco', 'maps:id/preset_sf', [72, 1340, 520, 1475]);
      add('button', 'Preset: Tokyo', 'maps:id/preset_tokyo', [556, 1340, 1008, 1475]);
      add('button', 'Preset: London', 'maps:id/preset_london', [72, 1510, 520, 1645]);
      add('button', 'Preset: New York', 'maps:id/preset_nyc', [556, 1510, 1008, 1645]);
      add('button', 'Recenter GPS Pin', 'maps:id/recenter_btn', [72, 1700, 1008, 1840]);
    } else if (state.screen === 'settings') {
      add('toggle', `Wi-Fi (${state.wifiEnabled ? 'On' : 'Off'})`, 'settings:id/wifi_switch', [72, 340, 1008, 520]);
      add('toggle', `SOCKS5 Proxy Tunnel (${state.proxyActive ? 'Active' : 'Bypassed'})`, 'settings:id/proxy_switch', [72, 550, 1008, 730]);
      add('toggle', `Mock GPS Provider (${state.mockGpsEnabled ? 'Enabled' : 'Disabled'})`, 'settings:id/gps_switch', [72, 760, 1008, 940]);
      add('toggle', `Dark Theme (${state.darkMode ? 'On' : 'Off'})`, 'settings:id/theme_switch', [72, 970, 1008, 1150]);
      add('button', 'Reset App Cache', 'settings:id/reset_cache', [72, 1240, 1008, 1390]);
    } else if (state.screen === 'apk_store') {
      add('button', 'Install: com.demo.fintech', 'apk:id/install_fintech', [72, 390, 1008, 560]);
      add('button', 'Install: com.demo.delivery', 'apk:id/install_delivery', [72, 600, 1008, 770]);
      add('button', 'Launch: Chrome', 'apk:id/launch_chrome', [72, 920, 1008, 1080]);
      add('button', 'Force Stop All Background', 'apk:id/force_stop_all', [72, 1140, 1008, 1300]);
    } else if (state.screen === 'notes') {
      add('input', 'Note Editor', 'notes:id/editor_body', [72, 340, 1008, 1160], true);
      add('button', 'Append Timestamp', 'notes:id/append_ts', [72, 1230, 520, 1375]);
      add('button', 'Clear Note', 'notes:id/clear_note', [556, 1230, 1008, 1375]);
    } else if (state.screen === 'recents') {
      add('card', 'Resume Chrome', 'recents:id/chrome', [110, 420, 970, 820]);
      add('card', 'Resume Maps', 'recents:id/maps', [110, 870, 970, 1270]);
      add('button', 'Clear All Apps', 'recents:id/clear_all', [280, 1400, 800, 1540]);
    }

    // Android bottom navigation bar marks
    add('nav', 'Back', 'com.android.systemui:id/back', [120, 2170, 340, 2340]);
    add('nav', 'Home', 'com.android.systemui:id/home', [430, 2170, 650, 2340]);
    add('nav', 'App Switch', 'com.android.systemui:id/recent_apps', [740, 2170, 960, 2340]);

    return marks;
  }

  private makeMark(
    mark_id: number,
    role: SomMark['role'],
    label: string,
    resource_id: string,
    bounds: [number, number, number, number],
    clickable: boolean,
    editable: boolean,
  ): SomMark {
    return {
      mark_id,
      role,
      label,
      resource_id,
      bounds,
      center: {
        x: Math.round((bounds[0] + bounds[2]) / 2),
        y: Math.round((bounds[1] + bounds[3]) / 2),
      },
      clickable,
      editable,
    };
  }

  private pushFrame(deviceId: string, state: VirtualAndroidState, diffPct: number): RingBufferFrame {
    const marks = this.getMarks(deviceId);
    state.effectiveFps = this.getRecommendedFps(deviceId);
    const frame: RingBufferFrame = {
      sequence: state.sequence,
      timestampMs: Date.now(),
      width: 1080,
      height: 2400,
      diffPct,
      effectiveFps: state.effectiveFps,
      frameHash: state.frameHash,
      screen: state.screen,
      marks,
      state: structuredClone(state),
    };
    const buf = this.ringBuffers.get(deviceId) ?? [];
    buf.push(frame);
    if (buf.length > this.maxBuffer) buf.shift();
    this.ringBuffers.set(deviceId, buf);
    this.emit(`frame:${deviceId}`, frame);
    this.emit('frame', { deviceId, frame });
    return frame;
  }

  private commitMutation(
    deviceId: string,
    state: VirtualAndroidState,
    cursor: AgentCursorEvent | null,
    estimatedDiffPct: number,
  ): RingBufferFrame {
    const prevHash = state.frameHash;
    const nextHash = this.computeStateHash(state);
    const actualDiff = prevHash === nextHash ? Math.min(estimatedDiffPct, 1.2) : Math.max(estimatedDiffPct, 4.5);
    state.sequence += 1;
    state.frameHash = nextHash;
    state.lastDiffPct = Number(actualDiff.toFixed(2));
    state.lastCursor = cursor;
    if (actualDiff >= 2.0) {
      state.lastChangedAtMs = Date.now();
    }
    return this.pushFrame(deviceId, state, state.lastDiffPct);
  }

  getLatestFrame(deviceId: string): RingBufferFrame {
    this.ensureDevice(deviceId);
    const buf = this.ringBuffers.get(deviceId);
    if (!buf || buf.length === 0) {
      const state = this.ensureDevice(deviceId);
      return this.pushFrame(deviceId, state, 0);
    }
    const latest = buf[buf.length - 1];
    latest.effectiveFps = this.getRecommendedFps(deviceId);
    return latest;
  }

  renderSvgSnapshotBase64(deviceId: string, annotated: boolean): string {
    const frame = this.getLatestFrame(deviceId);
    const s = frame.state;
    const bg = s.darkMode ? '#0f172a' : '#f8fafc';
    const fg = s.darkMode ? '#f1f5f9' : '#0f172a';
    const card = s.darkMode ? '#1e293b' : '#ffffff';
    const esc = (str: string) =>
      str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

    const somRects = annotated
      ? frame.marks
          .map((m) => {
            const [x1, y1, x2, y2] = m.bounds;
            const color = m.editable ? '#d97706' : '#2563eb';
            return `<rect x="${x1}" y="${y1}" width="${x2 - x1}" height="${y2 - y1}" rx="12" fill="${color}" fill-opacity="0.10" stroke="${color}" stroke-width="5"/>
            <rect x="${x1}" y="${Math.max(0, y1 - 36)}" width="54" height="36" rx="6" fill="${color}"/>
            <text x="${x1 + 14}" y="${Math.max(26, y1 - 10)}" fill="#ffffff" font-family="monospace" font-size="24" font-weight="700">${m.mark_id}</text>`;
          })
          .join('')
      : '';

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="540" height="1200" viewBox="0 0 1080 2400">
      <rect width="1080" height="2400" fill="${bg}"/>
      <rect x="0" y="0" width="1080" height="110" fill="#0f172a"/>
      <text x="48" y="72" fill="#f8fafc" font-family="sans-serif" font-size="34" font-weight="600">DroidGrid Android 14 · ${esc(s.screen.toUpperCase())}</text>
      <text x="860" y="72" fill="#94a3b8" font-family="monospace" font-size="30">${s.batteryPct}%</text>
      <rect x="48" y="160" width="984" height="1960" rx="28" fill="${card}" stroke="#cbd5e1" stroke-width="2"/>
      <text x="88" y="250" fill="${fg}" font-family="sans-serif" font-size="40" font-weight="700">Screen: ${esc(s.screen)}</text>
      <text x="88" y="315" fill="#64748b" font-family="monospace" font-size="28">GPS: ${s.mockLat.toFixed(4)}, ${s.mockLng.toFixed(4)} | Seq #${s.sequence}</text>
      ${s.toastMessage ? `<rect x="88" y="1980" width="904" height="84" rx="16" fill="#0f172a"/><text x="128" y="2034" fill="#ffffff" font-family="sans-serif" font-size="30">${esc(s.toastMessage)}</text>` : ''}
      ${somRects}
    </svg>`;
    return Buffer.from(svg, 'utf8').toString('base64');
  }

  private executeMarkAction(
    deviceId: string,
    state: VirtualAndroidState,
    mark: SomMark,
    actor: 'human' | 'ai_agent',
  ): RingBufferFrame {
    const cursor: AgentCursorEvent = {
      id: crypto.randomUUID(),
      x: mark.center.x,
      y: mark.center.y,
      markId: mark.mark_id,
      actor,
      action: 'tap',
      timestampMs: Date.now(),
    };

    const navigate = (next: AndroidScreenId) => {
      if (state.screen !== next) {
        state.history.push(state.screen);
        state.screen = next;
        state.scrollY = 0;
        state.focusedInput = null;
      }
    };

    let diff = 18.4;

    if (mark.resource_id === 'com.android.systemui:id/wake') {
      state.screenAwake = true;
      state.toastMessage = 'Display awakened';
      diff = 92.0;
    } else if (mark.resource_id === 'com.android.systemui:id/home') {
      navigate('home');
      state.toastMessage = null;
      diff = 46.2;
    } else if (mark.resource_id === 'com.android.systemui:id/back') {
      const prev = state.history.pop() ?? 'home';
      state.screen = prev;
      state.focusedInput = null;
      diff = 38.5;
    } else if (mark.resource_id === 'com.android.systemui:id/recent_apps') {
      navigate('recents');
      diff = 41.0;
    } else if (mark.resource_id === 'com.android.chrome' || mark.resource_id === 'recents:id/chrome' || mark.resource_id === 'apk:id/launch_chrome') {
      navigate('chrome');
      state.toastMessage = 'Chrome active';
      diff = 54.0;
    } else if (mark.resource_id === 'com.google.android.apps.maps' || mark.resource_id === 'dev.droidgrid.gps:id/widget' || mark.resource_id === 'recents:id/maps') {
      navigate('maps');
      state.toastMessage = `GPS lock: ${state.mockLat.toFixed(4)}, ${state.mockLng.toFixed(4)}`;
      diff = 58.2;
    } else if (mark.resource_id === 'com.android.settings' || mark.resource_id === 'dev.droidgrid.proxy:id/status_card') {
      navigate('settings');
      diff = 49.0;
    } else if (mark.resource_id === 'dev.droidgrid.apkstore') {
      navigate('apk_store');
      diff = 52.4;
    } else if (mark.resource_id === 'dev.droidgrid.notes') {
      navigate('notes');
      diff = 44.8;
    } else if (mark.editable) {
      state.focusedInput = mark.resource_id;
      state.toastMessage = `Focused: ${mark.label}`;
      diff = 6.4;
    } else if (mark.resource_id === 'com.android.chrome:id/refresh_button') {
      state.toastMessage = `Reloaded ${state.browserUrl}`;
      diff = 14.5;
    } else if (mark.resource_id === 'shop:id/apply_promo_btn') {
      state.toastMessage = state.browserSearchDraft
        ? `Promo "${state.browserSearchDraft}" applied (-15%)`
        : 'Enter a promo code first';
      diff = 11.2;
    } else if (mark.resource_id === 'shop:id/checkout_cta') {
      state.toastMessage = 'Order #DG-88241 confirmed via mobile checkout';
      diff = 34.6;
    } else if (mark.resource_id === 'maps:id/preset_sf') {
      state.mockLat = 37.7749;
      state.mockLng = -122.4194;
      state.toastMessage = 'GPS spoofed to San Francisco, US';
      diff = 28.4;
    } else if (mark.resource_id === 'maps:id/preset_tokyo') {
      state.mockLat = 35.6762;
      state.mockLng = 139.6503;
      state.toastMessage = 'GPS spoofed to Tokyo, JP';
      diff = 31.2;
    } else if (mark.resource_id === 'maps:id/preset_london') {
      state.mockLat = 51.5072;
      state.mockLng = -0.1276;
      state.toastMessage = 'GPS spoofed to London, UK';
      diff = 29.8;
    } else if (mark.resource_id === 'maps:id/preset_nyc') {
      state.mockLat = 40.7128;
      state.mockLng = -74.006;
      state.toastMessage = 'GPS spoofed to New York, US';
      diff = 30.1;
    } else if (mark.resource_id === 'maps:id/recenter_btn') {
      state.toastMessage = `Centered on ${state.mockLat.toFixed(4)}, ${state.mockLng.toFixed(4)}`;
      diff = 9.5;
    } else if (mark.resource_id === 'settings:id/wifi_switch') {
      state.wifiEnabled = !state.wifiEnabled;
      state.toastMessage = `Wi-Fi ${state.wifiEnabled ? 'enabled' : 'disabled'}`;
      diff = 8.8;
    } else if (mark.resource_id === 'settings:id/proxy_switch') {
      state.proxyActive = !state.proxyActive;
      state.toastMessage = `SOCKS5 tunnel ${state.proxyActive ? 'active' : 'bypassed'}`;
      diff = 8.9;
    } else if (mark.resource_id === 'settings:id/gps_switch') {
      state.mockGpsEnabled = !state.mockGpsEnabled;
      state.toastMessage = `Mock GPS ${state.mockGpsEnabled ? 'enabled' : 'disabled'}`;
      diff = 8.4;
    } else if (mark.resource_id === 'settings:id/theme_switch') {
      state.darkMode = !state.darkMode;
      state.toastMessage = `${state.darkMode ? 'Dark' : 'Light'} system theme applied`;
      diff = 84.5;
    } else if (mark.resource_id === 'settings:id/reset_cache') {
      state.toastMessage = 'Cleared 142 MB app cache';
      diff = 12.1;
    } else if (mark.resource_id === 'apk:id/install_fintech') {
      if (!state.installedApps.some((a) => a.packageName === 'com.demo.fintech')) {
        state.installedApps.push({ packageName: 'com.demo.fintech', name: 'FinTech QA', version: '4.2.0', running: false });
      }
      state.toastMessage = 'Installed com.demo.fintech (APK verified)';
      diff = 19.6;
    } else if (mark.resource_id === 'apk:id/install_delivery') {
      if (!state.installedApps.some((a) => a.packageName === 'com.demo.delivery')) {
        state.installedApps.push({ packageName: 'com.demo.delivery', name: 'SwiftCourier', version: '3.9.1', running: false });
      }
      state.toastMessage = 'Installed com.demo.delivery (APK verified)';
      diff = 19.8;
    } else if (mark.resource_id === 'apk:id/force_stop_all' || mark.resource_id === 'recents:id/clear_all') {
      state.installedApps = state.installedApps.map((a) => ({ ...a, running: false }));
      state.screen = 'home';
      state.toastMessage = 'Stopped all background packages';
      diff = 42.0;
    } else if (mark.resource_id === 'notes:id/append_ts') {
      state.notesContent = `${state.notesContent}\n[${new Date().toISOString().slice(11, 19)}] Verified checkpoint.`;
      state.toastMessage = 'Appended timestamp';
      diff = 11.4;
    } else if (mark.resource_id === 'notes:id/clear_note') {
      state.notesContent = '';
      state.toastMessage = 'Note cleared';
      diff = 16.0;
    } else {
      state.toastMessage = `Tapped ${mark.label}`;
      diff = 7.2;
    }

    return this.commitMutation(deviceId, state, cursor, diff);
  }

  tap(deviceId: string, x: number, y: number, actor: 'human' | 'ai_agent' = 'human'): RingBufferFrame {
    const state = this.ensureDevice(deviceId);
    const marks = this.getMarks(deviceId);
    const hit = marks.find((m) => x >= m.bounds[0] && x <= m.bounds[2] && y >= m.bounds[1] && y <= m.bounds[3]);
    if (hit) {
      return this.executeMarkAction(deviceId, state, hit, actor);
    }
    const cursor: AgentCursorEvent = {
      id: crypto.randomUUID(),
      x: Math.round(x),
      y: Math.round(y),
      actor,
      action: 'tap',
      timestampMs: Date.now(),
    };
    state.toastMessage = `Tap (${Math.round(x)}, ${Math.round(y)})`;
    return this.commitMutation(deviceId, state, cursor, 3.2);
  }

  tapMark(deviceId: string, markId: number, actor: 'human' | 'ai_agent' = 'ai_agent'): RingBufferFrame {
    const state = this.ensureDevice(deviceId);
    const marks = this.getMarks(deviceId);
    const hit = marks.find((m) => m.mark_id === markId);
    if (!hit) {
      throw new Error(`Set-of-Mark element #${markId} not found on current screen (${state.screen}).`);
    }
    return this.executeMarkAction(deviceId, state, hit, actor);
  }

  inputText(
    deviceId: string,
    text: string,
    pressEnter = false,
    actor: 'human' | 'ai_agent' = 'ai_agent',
  ): RingBufferFrame {
    const state = this.ensureDevice(deviceId);
    if (state.screen === 'notes') {
      state.notesContent = state.notesContent ? `${state.notesContent}\n${text}` : text;
    } else if (state.screen === 'chrome') {
      if (state.focusedInput === 'com.android.chrome:id/url_bar' || text.startsWith('http')) {
        state.browserUrl = text.startsWith('http') ? text : `https://${text}`;
        state.browserTitle = `Loaded ${state.browserUrl}`;
      } else {
        state.browserSearchDraft = text;
      }
    } else {
      state.browserSearchDraft = text;
      if (pressEnter) {
        state.screen = 'chrome';
        state.browserUrl = `https://search.droidgrid.dev/?q=${encodeURIComponent(text)}`;
        state.browserTitle = `Search: ${text}`;
      }
    }
    state.toastMessage = `Typed "${text.slice(0, 32)}"${pressEnter ? ' + Enter' : ''}`;
    const cursor: AgentCursorEvent = {
      id: crypto.randomUUID(),
      x: 540,
      y: 340,
      actor,
      action: 'input',
      timestampMs: Date.now(),
    };
    return this.commitMutation(deviceId, state, cursor, 12.8);
  }

  keyEvent(
    deviceId: string,
    keycode: string,
    actor: 'human' | 'ai_agent' = 'human',
  ): RingBufferFrame {
    const state = this.ensureDevice(deviceId);
    let diff = 15.0;
    if (keycode === 'HOME') {
      state.history.push(state.screen);
      state.screen = 'home';
      state.screenAwake = true;
      state.toastMessage = 'Key: HOME';
      diff = 44.0;
    } else if (keycode === 'BACK') {
      state.screen = state.history.pop() ?? 'home';
      state.toastMessage = 'Key: BACK';
      diff = 35.0;
    } else if (keycode === 'APP_SWITCH') {
      state.history.push(state.screen);
      state.screen = 'recents';
      state.toastMessage = 'Key: APP_SWITCH';
      diff = 40.0;
    } else if (keycode === 'POWER') {
      state.screenAwake = !state.screenAwake;
      state.toastMessage = state.screenAwake ? 'Display on' : 'Display asleep';
      diff = 94.0;
    } else if (keycode === 'VOLUME_UP') {
      state.volumeLevel = Math.min(100, state.volumeLevel + 15);
      state.toastMessage = `Volume ${state.volumeLevel}%`;
      diff = 5.4;
    } else if (keycode === 'VOLUME_DOWN') {
      state.volumeLevel = Math.max(0, state.volumeLevel - 15);
      state.toastMessage = `Volume ${state.volumeLevel}%`;
      diff = 5.4;
    } else {
      state.toastMessage = `Key: ${keycode}`;
    }

    const cursor: AgentCursorEvent = {
      id: crypto.randomUUID(),
      x: 540,
      y: 2255,
      actor,
      action: 'key',
      timestampMs: Date.now(),
    };
    return this.commitMutation(deviceId, state, cursor, diff);
  }

  swipe(
    deviceId: string,
    startX: number,
    startY: number,
    endX: number,
    endY: number,
    durationMs = 320,
    actor: 'human' | 'ai_agent' = 'ai_agent',
  ): RingBufferFrame {
    const state = this.ensureDevice(deviceId);
    const dy = startY - endY;
    state.scrollY = Math.max(0, Math.min(600, state.scrollY + Math.round(dy * 0.4)));
    state.toastMessage = `Swipe (${Math.round(startX)},${Math.round(startY)}) -> (${Math.round(endX)},${Math.round(endY)}) · ${durationMs}ms`;
    const cursor: AgentCursorEvent = {
      id: crypto.randomUUID(),
      x: Math.round(endX),
      y: Math.round(endY),
      actor,
      action: 'swipe',
      timestampMs: Date.now(),
    };
    return this.commitMutation(deviceId, state, cursor, 26.5);
  }

  manageApp(
    deviceId: string,
    action: 'install' | 'launch' | 'force_stop' | 'clear_data',
    packageOrUrl: string,
    actor: 'human' | 'ai_agent' = 'ai_agent',
  ): RingBufferFrame {
    const state = this.ensureDevice(deviceId);
    if (action === 'install') {
      const pkg = packageOrUrl.startsWith('http')
        ? `com.sideload.${packageOrUrl.split('/').pop()?.replace(/[^a-zA-Z0-9]/g, '').slice(0, 14) || 'app'}`
        : packageOrUrl;
      if (!state.installedApps.some((a) => a.packageName === pkg)) {
        state.installedApps.push({
          packageName: pkg,
          name: pkg.split('.').pop() || pkg,
          version: '1.0.0',
          running: false,
        });
      }
      state.toastMessage = `APK installed: ${pkg}`;
    } else if (action === 'launch') {
      const found = state.installedApps.find(
        (a) => a.packageName === packageOrUrl || a.name.toLowerCase() === packageOrUrl.toLowerCase(),
      );
      if (found) {
        found.running = true;
        if (found.screenId) {
          state.history.push(state.screen);
          state.screen = found.screenId;
        }
        state.toastMessage = `Launched ${found.packageName}`;
      } else {
        state.toastMessage = `Launched ${packageOrUrl}`;
      }
    } else if (action === 'force_stop') {
      state.installedApps = state.installedApps.map((a) =>
        a.packageName === packageOrUrl ? { ...a, running: false } : a,
      );
      state.screen = 'home';
      state.toastMessage = `Force-stopped ${packageOrUrl}`;
    } else if (action === 'clear_data') {
      state.browserSearchDraft = '';
      state.toastMessage = `Cleared app data: ${packageOrUrl}`;
    }
    const cursor: AgentCursorEvent = {
      id: crypto.randomUUID(),
      x: 540,
      y: 1200,
      actor,
      action: 'key',
      timestampMs: Date.now(),
    };
    return this.commitMutation(deviceId, state, cursor, 32.0);
  }

  setMockLocation(
    deviceId: string,
    lat: number,
    lng: number,
    actor: 'human' | 'ai_agent' = 'ai_agent',
  ): RingBufferFrame {
    const state = this.ensureDevice(deviceId);
    state.mockLat = Number(lat.toFixed(6));
    state.mockLng = Number(lng.toFixed(6));
    state.mockGpsEnabled = true;
    state.toastMessage = `GPS updated: ${state.mockLat}, ${state.mockLng}`;
    const cursor: AgentCursorEvent = {
      id: crypto.randomUUID(),
      x: 540,
      y: 860,
      actor,
      action: 'tap',
      timestampMs: Date.now(),
    };
    return this.commitMutation(deviceId, state, cursor, 22.4);
  }

  resetDeviceState(deviceId: string): RingBufferFrame {
    this.states.delete(deviceId);
    this.ringBuffers.delete(deviceId);
    return this.getLatestFrame(deviceId);
  }

  waitForScreenChange(
    deviceId: string,
    timeoutMs = 5000,
    minDiffPct = 2.0,
  ): Promise<{ changed: boolean; waitedMs: number; frame: RingBufferFrame }> {
    const start = Date.now();
    this.ensureDevice(deviceId);

    return new Promise((resolve) => {
      const eventName = `frame:${deviceId}`;
      const onFrame = (frame: RingBufferFrame) => {
        if (frame.diffPct >= minDiffPct) {
          clearTimeout(timer);
          this.off(eventName, onFrame);
          resolve({ changed: true, waitedMs: Date.now() - start, frame });
        }
      };

      const timer = setTimeout(() => {
        this.off(eventName, onFrame);
        resolve({
          changed: false,
          waitedMs: Date.now() - start,
          frame: this.getLatestFrame(deviceId),
        });
      }, Math.min(timeoutMs, 10000));

      this.on(eventName, onFrame);
    });
  }
}

export const androidRuntime = new AndroidRuntimeManager();
