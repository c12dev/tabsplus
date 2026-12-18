import {
  DEFAULT_WRANGLER_SETTINGS,
  EMPTY_WRANGLER_STATE,
  WRANGLER_ALARM_NAME,
  WRANGLER_CORRAL_KEY,
  WRANGLER_SETTINGS_KEY,
  WRANGLER_STATE_KEY,
  addCorralEntries,
  computeWranglerBadge,
  createCorralEntry,
  dedupeCorralEntries,
  normalizeCorralEntry,
  normalizeWranglerSettings,
  normalizeWranglerState,
  parseWranglerImport,
  reconcileWranglerState,
  removeCorralEntries,
  selectTabsToWrangle,
  whitelistPatternForUrl,
  isSafeRestorableUrl,
  type CorralTab,
  type WranglerSettings,
  type WranglerSnapshot,
  type WranglerState,
} from "./tab-wrangler-core.js";

export { WRANGLER_SETTINGS_KEY, WRANGLER_CORRAL_KEY, WRANGLER_STATE_KEY };

type CachedTab = {
  id: number;
  url?: string;
  title?: string;
  favIconUrl?: string;
  windowId?: number;
  pinned?: boolean;
};

let chain: Promise<unknown> = Promise.resolve();
const serial = <T>(fn: () => Promise<T>): Promise<T> => {
  const next = chain.then(fn);
  chain = next.then(
    () => {},
    () => {},
  );
  return next;
};

const tabMetaCache = new Map<number, CachedTab>();
const wranglingTabIds = new Set<number>();
let badgeCallback: (() => void | Promise<void>) | null = null;
let initialized = false;

function cacheTab(tab?: chrome.tabs.Tab) {
  if (tab?.id === undefined) return;
  tabMetaCache.set(tab.id, {
    id: tab.id,
    url: tab.url,
    title: tab.title,
    favIconUrl: tab.favIconUrl,
    windowId: tab.windowId,
    pinned: tab.pinned,
  });
}

async function readAll(): Promise<{
  settings: WranglerSettings;
  corral: CorralTab[];
  state: WranglerState;
}> {
  const stored = await chrome.storage.local.get([
    WRANGLER_SETTINGS_KEY,
    WRANGLER_CORRAL_KEY,
    WRANGLER_STATE_KEY,
  ]);
  const settings = normalizeWranglerSettings(stored[WRANGLER_SETTINGS_KEY]);
  const corral = Array.isArray(stored[WRANGLER_CORRAL_KEY])
    ? (stored[WRANGLER_CORRAL_KEY] as unknown[])
        .map((entry) => normalizeCorralEntry(entry))
        .filter((entry): entry is CorralTab => entry !== null)
    : [];
  const state = normalizeWranglerState(stored[WRANGLER_STATE_KEY]);
  return { settings, corral, state };
}

async function writeStorage(patch: Partial<{
  settings: WranglerSettings;
  corral: CorralTab[];
  state: WranglerState;
}>) {
  const payload: Record<string, unknown> = {};
  if (patch.settings) payload[WRANGLER_SETTINGS_KEY] = patch.settings;
  if (patch.corral) payload[WRANGLER_CORRAL_KEY] = patch.corral;
  if (patch.state) payload[WRANGLER_STATE_KEY] = patch.state;
  if (Object.keys(payload).length > 0) {
    await chrome.storage.local.set(payload);
  }
}

function notifyBadge() {
  if (badgeCallback) void badgeCallback();
}

export async function getWranglerBadgeInfo(): Promise<{
  text: string;
  color: string;
  title: string;
  settings: WranglerSettings;
}> {
  const [{ settings, corral }, tabs] = await Promise.all([
    readAll(),
    chrome.tabs.query({}).catch(() => [] as chrome.tabs.Tab[]),
  ]);
  const badge = computeWranglerBadge(settings, corral.length, tabs.length);
  const statusLabel = settings.paused ? "Tab Wrangler paused" : "Tab Wrangler active";
  const countLabel = `${corral.length} in Corral · ${tabs.length} open`;
  return {
    ...badge,
    title: `TabsPlus · ${statusLabel} (${countLabel})`,
    settings,
  };
}

export async function ensureWranglerAlarm() {
  try {
    const existing = await chrome.alarms.get(WRANGLER_ALARM_NAME);
    if (!existing) {
      await chrome.alarms.create(WRANGLER_ALARM_NAME, { periodInMinutes: 0.5 });
    }
  } catch {
    try {
      await chrome.alarms.create(WRANGLER_ALARM_NAME, { periodInMinutes: 1 });
    } catch {
      // Alarms unavailable in a mocked environment.
    }
  }
}

async function reconcileUnlocked(): Promise<WranglerSnapshot> {
  const [{ settings, corral, state }, openTabs] = await Promise.all([
    readAll(),
    chrome.tabs.query({}).catch(() => [] as chrome.tabs.Tab[]),
  ]);
  for (const tab of openTabs) cacheTab(tab);
  const now = Date.now();
  const nextState = reconcileWranglerState(state, openTabs, now);
  if (JSON.stringify(nextState) !== JSON.stringify(state)) {
    await writeStorage({ state: nextState });
  }
  return { settings, corral, state: nextState, now };
}

export function getWranglerSnapshot(): Promise<WranglerSnapshot> {
  return serial(() => reconcileUnlocked());
}

async function closeTabsAndRecord(
  tabsToClose: chrome.tabs.Tab[],
  reason: "wrangled" | "manual",
  recordInCorral: boolean,
): Promise<{ closedCount: number; snapshot: WranglerSnapshot }> {
  const { settings, corral, state } = await readAll();
  const now = Date.now();
  const validTabs = tabsToClose.filter((tab): tab is chrome.tabs.Tab & { id: number } => typeof tab.id === "number");
  if (validTabs.length === 0) {
    return { closedCount: 0, snapshot: { settings, corral, state, now } };
  }

  const ids = validTabs.map((tab) => tab.id);
  for (const id of ids) wranglingTabIds.add(id);

  const closedTabs: chrome.tabs.Tab[] = [];
  try {
    // Remove individually only if bulk remove fails (e.g. a tab already closed concurrently).
    try {
      await chrome.tabs.remove(ids);
      closedTabs.push(...validTabs);
    } catch {
      for (const tab of validTabs) {
        try {
          await chrome.tabs.remove(tab.id);
          closedTabs.push(tab);
        } catch {
          // Tab already gone.
        }
      }
    }
  } finally {
    setTimeout(() => {
      for (const id of ids) wranglingTabIds.delete(id);
    }, 1500);
  }

  const entries = recordInCorral
    ? closedTabs
        .map((tab) => createCorralEntry(tab, now, reason, crypto.randomUUID()))
        .filter((entry): entry is CorralTab => entry !== null)
    : [];

  const nextCorral = entries.length > 0 ? addCorralEntries(corral, entries, settings) : corral;
  const closedIdSet = new Set(closedTabs.map((tab) => tab.id!));
  const nextLastActive = { ...state.lastActive };
  for (const id of closedIdSet) delete nextLastActive[String(id)];
  const nextLocked = state.lockedTabIds.filter((id) => !closedIdSet.has(id));
  const nextState: WranglerState = {
    ...state,
    lastActive: nextLastActive,
    lockedTabIds: nextLocked,
    totalWrangled: state.totalWrangled + (reason === "wrangled" ? closedTabs.length : 0),
  };

  await writeStorage({ corral: nextCorral, state: nextState });
  notifyBadge();
  return {
    closedCount: closedTabs.length,
    snapshot: { settings, corral: nextCorral, state: nextState, now },
  };
}

export function runWrangleSweep(options: {
  ignorePaused?: boolean;
  forceIgnoreTimeout?: boolean;
  respectMinTabs?: boolean;
} = {}): Promise<{ closedCount: number; snapshot: WranglerSnapshot }> {
  return serial(async () => {
    const snap = await reconcileUnlocked();
    if (snap.settings.paused && !options.ignorePaused) {
      return { closedCount: 0, snapshot: snap };
    }
    const openTabs = await chrome.tabs.query({}).catch(() => [] as chrome.tabs.Tab[]);
    const targets = selectTabsToWrangle(
      openTabs,
      snap.state.lastActive,
      snap.settings,
      snap.state.lockedTabIds,
      snap.now,
      {
        ignorePaused: options.ignorePaused === true,
        forceIgnoreTimeout: options.forceIgnoreTimeout === true,
        respectMinTabs: options.respectMinTabs !== false,
      },
    );
    if (targets.length === 0) {
      return { closedCount: 0, snapshot: snap };
    }
    return closeTabsAndRecord(targets, "wrangled", true);
  });
}

export async function handleWranglerMessage(message: any): Promise<{ handled: true; result: unknown } | { handled: false }> {
  if (typeof message?.type !== "string" || !message.type.startsWith("wrangler.")) {
    return { handled: false };
  }

  switch (message.type) {
    case "wrangler.getState":
      return { handled: true, result: await getWranglerSnapshot() };

    case "wrangler.updateSettings": {
      const result = await serial(async () => {
        const { settings, corral, state } = await readAll();
        const patch = message.patch && typeof message.patch === "object" ? message.patch : {};
        const nextSettings = normalizeWranglerSettings({ ...settings, ...patch });
        let nextCorral = corral;
        if (nextSettings.dedupeCorral && !settings.dedupeCorral) {
          nextCorral = dedupeCorralEntries(nextCorral);
        }
        if (nextCorral.length > nextSettings.maxCorralTabs) {
          nextCorral = nextCorral.slice(0, nextSettings.maxCorralTabs);
        }
        await writeStorage({ settings: nextSettings, corral: nextCorral });
        notifyBadge();
        return { settings: nextSettings, corral: nextCorral, state, now: Date.now() };
      });
      return { handled: true, result };
    }

    case "wrangler.togglePause": {
      const result = await serial(async () => {
        const { settings, corral, state } = await readAll();
        const nextPaused = typeof message.paused === "boolean" ? message.paused : !settings.paused;
        const nextSettings = normalizeWranglerSettings({ ...settings, paused: nextPaused });
        await writeStorage({ settings: nextSettings });
        notifyBadge();
        return { settings: nextSettings, corral, state, now: Date.now() };
      });
      return { handled: true, result };
    }

    case "wrangler.setTabLock": {
      const result = await serial(async () => {
        const { settings, corral, state } = await readAll();
        const rawIds: number[] = Array.isArray(message.tabIds)
          ? message.tabIds
          : typeof message.tabId === "number"
            ? [message.tabId]
            : [];
        const validIds = rawIds.filter((id) => typeof id === "number" && Number.isInteger(id) && id >= 0);
        const locked = new Set(state.lockedTabIds);
        for (const id of validIds) {
          if (message.locked === true) locked.add(id);
          else if (message.locked === false) locked.delete(id);
          else if (locked.has(id)) locked.delete(id);
          else locked.add(id);
        }
        const nextState: WranglerState = { ...state, lockedTabIds: [...locked] };
        await writeStorage({ state: nextState });
        return { settings, corral, state: nextState, now: Date.now() };
      });
      return { handled: true, result };
    }

    case "wrangler.whitelistAdd": {
      const result = await serial(async () => {
        const { settings, corral, state } = await readAll();
        const rawPattern =
          typeof message.pattern === "string" && message.pattern.trim()
            ? message.pattern.trim()
            : typeof message.url === "string"
              ? whitelistPatternForUrl(message.url)
              : "";
        if (!rawPattern) throw new Error("Enter a domain or URL pattern to whitelist.");
        const nextSettings = normalizeWranglerSettings({
          ...settings,
          whitelist: [...settings.whitelist, rawPattern],
        });
        await writeStorage({ settings: nextSettings });
        return { pattern: rawPattern, snapshot: { settings: nextSettings, corral, state, now: Date.now() } };
      });
      return { handled: true, result };
    }

    case "wrangler.whitelistRemove": {
      const result = await serial(async () => {
        const { settings, corral, state } = await readAll();
        const target = typeof message.pattern === "string" ? message.pattern.trim().toLowerCase() : "";
        const nextSettings = normalizeWranglerSettings({
          ...settings,
          whitelist: settings.whitelist.filter((entry) => entry.toLowerCase() !== target),
        });
        await writeStorage({ settings: nextSettings });
        return { settings: nextSettings, corral, state, now: Date.now() };
      });
      return { handled: true, result };
    }

    case "wrangler.wrangleNow": {
      const result = await runWrangleSweep({
        ignorePaused: true,
        forceIgnoreTimeout: message.includeNotOverdue === true,
        respectMinTabs: message.respectMinTabs !== false,
      });
      return { handled: true, result };
    }

    case "wrangler.closeTabs": {
      const result = await serial(async () => {
        const ids = Array.isArray(message.tabIds)
          ? message.tabIds.filter((id: unknown): id is number => typeof id === "number" && Number.isInteger(id))
          : [];
        const openTabs = await chrome.tabs.query({});
        const idSet = new Set(ids);
        const targets = openTabs.filter((tab) => tab.id !== undefined && idSet.has(tab.id));
        const reason = message.reason === "wrangled" ? "wrangled" : "manual";
        const { settings } = await readAll();
        const record = typeof message.recordInCorral === "boolean" ? message.recordInCorral : settings.captureManualClose;
        return closeTabsAndRecord(targets, reason, record);
      });
      return { handled: true, result };
    }

    case "wrangler.restoreCorral": {
      const result = await serial(async () => {
        const { settings, corral, state } = await readAll();
        const ids = Array.isArray(message.ids)
          ? message.ids.filter((id: unknown): id is string => typeof id === "string")
          : typeof message.id === "string"
            ? [message.id]
            : [];
        const idSet = new Set(ids);
        const targets = corral.filter((entry) => idSet.has(entry.id) && isSafeRestorableUrl(entry.url));
        const restoredIds: string[] = [];
        for (let i = 0; i < targets.length; i += 1) {
          const entry = targets[i];
          try {
            await chrome.tabs.create({
              url: entry.url,
              active: targets.length === 1 && message.background !== true,
              pinned: entry.pinned === true,
            });
            restoredIds.push(entry.id);
          } catch {
            // Skip tabs Chrome refused to open.
          }
        }
        const nextCorral =
          settings.removeFromCorralOnRestore && restoredIds.length > 0
            ? removeCorralEntries(corral, restoredIds)
            : corral;
        if (nextCorral !== corral) {
          await writeStorage({ corral: nextCorral });
        }
        notifyBadge();
        return {
          restoredCount: restoredIds.length,
          snapshot: { settings, corral: nextCorral, state, now: Date.now() },
        };
      });
      return { handled: true, result };
    }

    case "wrangler.deleteCorral": {
      const result = await serial(async () => {
        const { settings, corral, state } = await readAll();
        const ids = Array.isArray(message.ids)
          ? message.ids.filter((id: unknown): id is string => typeof id === "string")
          : typeof message.id === "string"
            ? [message.id]
            : [];
        const nextCorral = removeCorralEntries(corral, ids);
        await writeStorage({ corral: nextCorral });
        notifyBadge();
        return { settings, corral: nextCorral, state, now: Date.now() };
      });
      return { handled: true, result };
    }

    case "wrangler.clearCorral": {
      const result = await serial(async () => {
        const { settings, corral, state } = await readAll();
        await writeStorage({ corral: [] });
        notifyBadge();
        return {
          previous: corral,
          snapshot: { settings, corral: [], state, now: Date.now() },
        };
      });
      return { handled: true, result };
    }

    case "wrangler.restoreClearedCorral": {
      const result = await serial(async () => {
        const { settings, corral, state } = await readAll();
        const entries = Array.isArray(message.entries) ? message.entries : [];
        const nextCorral = addCorralEntries(corral, entries, settings);
        await writeStorage({ corral: nextCorral });
        notifyBadge();
        return { settings, corral: nextCorral, state, now: Date.now() };
      });
      return { handled: true, result };
    }

    case "wrangler.dedupeCorral": {
      const result = await serial(async () => {
        const { settings, corral, state } = await readAll();
        const nextCorral = dedupeCorralEntries(corral);
        const removed = corral.length - nextCorral.length;
        await writeStorage({ corral: nextCorral });
        notifyBadge();
        return {
          removed,
          snapshot: { settings, corral: nextCorral, state, now: Date.now() },
        };
      });
      return { handled: true, result };
    }

    case "wrangler.importData": {
      const result = await serial(async () => {
        const { settings, corral, state } = await readAll();
        const parsed = parseWranglerImport(message.data, settings);
        const mode = message.mode === "merge" ? "merge" : "replace";
        const nextSettings =
          mode === "merge"
            ? normalizeWranglerSettings({
                ...parsed.settings,
                whitelist: [...settings.whitelist, ...parsed.settings.whitelist],
              })
            : parsed.settings;
        const nextCorral =
          mode === "merge"
            ? addCorralEntries(corral, parsed.corral, nextSettings)
            : addCorralEntries([], parsed.corral, nextSettings);
        const nextState: WranglerState = {
          ...state,
          totalWrangled: Math.max(state.totalWrangled, parsed.totalWrangled),
        };
        await writeStorage({ settings: nextSettings, corral: nextCorral, state: nextState });
        notifyBadge();
        return {
          source: parsed.source,
          importedCorralCount: parsed.corral.length,
          snapshot: { settings: nextSettings, corral: nextCorral, state: nextState, now: Date.now() },
        };
      });
      return { handled: true, result };
    }

    case "wrangler.resetSettings": {
      const result = await serial(async () => {
        const { corral, state } = await readAll();
        const nextSettings = normalizeWranglerSettings(DEFAULT_WRANGLER_SETTINGS);
        const nextCorral = message.clearCorral === true ? [] : corral.slice(0, nextSettings.maxCorralTabs);
        const nextState = message.clearCorral === true ? { ...EMPTY_WRANGLER_STATE, lastActive: state.lastActive, activeByWindow: state.activeByWindow } : state;
        await writeStorage({ settings: nextSettings, corral: nextCorral, state: nextState });
        notifyBadge();
        return { settings: nextSettings, corral: nextCorral, state: nextState, now: Date.now() };
      });
      return { handled: true, result };
    }

    case "wrangler.tick": {
      const result = await runWrangleSweep();
      return { handled: true, result };
    }

    default:
      return { handled: false };
  }
}

export async function handleWranglerCommand(command: string, tab?: chrome.tabs.Tab): Promise<boolean> {
  if (command === "wrangler-toggle-pause") {
    await handleWranglerMessage({ type: "wrangler.togglePause" });
    return true;
  }
  if (command === "wrangler-toggle-lock") {
    const target = tab?.id !== undefined
      ? tab
      : (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0];
    if (target?.id !== undefined) {
      await handleWranglerMessage({ type: "wrangler.setTabLock", tabId: target.id });
    }
    return true;
  }
  if (command === "wrangler-wrangle-now") {
    await runWrangleSweep({ ignorePaused: true });
    return true;
  }
  return false;
}

export function initTabWrangler(onBadgeSync: () => void | Promise<void>) {
  badgeCallback = onBadgeSync;
  if (initialized) return;
  initialized = true;

  // MV3: register all event listeners synchronously at top level.
  chrome.alarms?.onAlarm.addListener((alarm) => {
    if (alarm.name === WRANGLER_ALARM_NAME) {
      void runWrangleSweep();
    }
  });

  chrome.tabs.onCreated.addListener((tab) => {
    cacheTab(tab);
    if (tab.id === undefined) return;
    const idStr = String(tab.id);
    const now = Date.now();
    void serial(async () => {
      const { state } = await readAll();
      const nextState: WranglerState = {
        ...state,
        lastActive: { ...state.lastActive, [idStr]: now },
        ...(tab.active && typeof tab.windowId === "number"
          ? { activeByWindow: { ...state.activeByWindow, [String(tab.windowId)]: tab.id! } }
          : {}),
      };
      await writeStorage({ state: nextState });
      notifyBadge();
    });
  });

  chrome.tabs.onActivated.addListener((activeInfo) => {
    const now = Date.now();
    void serial(async () => {
      const { state } = await readAll();
      const winKey = String(activeInfo.windowId);
      const previousTabId = state.activeByWindow[winKey];
      const nextLastActive = {
        ...state.lastActive,
        [String(activeInfo.tabId)]: now,
      };
      // Stamp the tab the user just left so its inactivity countdown begins now.
      if (typeof previousTabId === "number" && previousTabId !== activeInfo.tabId) {
        nextLastActive[String(previousTabId)] = now;
      }
      const nextState: WranglerState = {
        ...state,
        lastActive: nextLastActive,
        activeByWindow: { ...state.activeByWindow, [winKey]: activeInfo.tabId },
      };
      await writeStorage({ state: nextState });
    });
  });

  chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    cacheTab(tab);
    // Refresh timestamp when active tab navigates or when a tab stops playing audio.
    if (tab.active || changeInfo.audible === false || changeInfo.audible === true) {
      const now = Date.now();
      void serial(async () => {
        const { state } = await readAll();
        const nextState: WranglerState = {
          ...state,
          lastActive: { ...state.lastActive, [String(tabId)]: now },
        };
        await writeStorage({ state: nextState });
      });
    }
  });

  chrome.tabs.onRemoved.addListener((tabId) => {
    const cached = tabMetaCache.get(tabId);
    tabMetaCache.delete(tabId);
    const wasWrangled = wranglingTabIds.has(tabId);
    const now = Date.now();

    void serial(async () => {
      const { settings, corral, state } = await readAll();
      const nextLastActive = { ...state.lastActive };
      delete nextLastActive[String(tabId)];
      const nextLocked = state.lockedTabIds.filter((id) => id !== tabId);
      const nextActiveByWindow = { ...state.activeByWindow };
      for (const [winId, activeTabId] of Object.entries(nextActiveByWindow)) {
        if (activeTabId === tabId) delete nextActiveByWindow[winId];
      }
      const nextState: WranglerState = {
        ...state,
        lastActive: nextLastActive,
        lockedTabIds: nextLocked,
        activeByWindow: nextActiveByWindow,
      };

      let nextCorral = corral;
      if (!wasWrangled && settings.captureManualClose && cached) {
        const entry = createCorralEntry(cached, now, "manual", crypto.randomUUID());
        if (entry) {
          nextCorral = addCorralEntries(corral, [entry], settings);
        }
      }

      await writeStorage({
        state: nextState,
        ...(nextCorral !== corral ? { corral: nextCorral } : {}),
      });
      notifyBadge();
    });
  });

  chrome.windows?.onFocusChanged.addListener((windowId) => {
    if (windowId === chrome.windows.WINDOW_ID_NONE) return;
    const now = Date.now();
    void serial(async () => {
      const [activeTab] = await chrome.tabs.query({ active: true, windowId }).catch(() => [] as chrome.tabs.Tab[]);
      if (activeTab?.id === undefined) return;
      cacheTab(activeTab);
      const { state } = await readAll();
      const nextState: WranglerState = {
        ...state,
        lastActive: { ...state.lastActive, [String(activeTab.id)]: now },
        activeByWindow: { ...state.activeByWindow, [String(windowId)]: activeTab.id },
      };
      await writeStorage({ state: nextState });
    });
  });

  void ensureWranglerAlarm();
  void serial(() => reconcileUnlocked()).then(() => notifyBadge());
}
