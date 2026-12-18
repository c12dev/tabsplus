// Pure Tab Wrangler domain logic: settings, whitelist pattern matching, lock
// rules, inactivity countdowns, Corral storage operations, and JSON import/export.
// Kept free of chrome.* and DOM APIs so unit tests run directly under node --test.

export const WRANGLER_VERSION = 1;
export const WRANGLER_ALARM_NAME = "tabsplus-wrangler-tick";
export const WRANGLER_EXPORT_FORMAT = "tabsplus-tab-wrangler";
export const WRANGLER_SETTINGS_KEY = "wranglerSettings";
export const WRANGLER_CORRAL_KEY = "wranglerCorral";
export const WRANGLER_STATE_KEY = "wranglerState";

export const DEFAULT_WRANGLER_SETTINGS = {
  version: WRANGLER_VERSION,
  paused: false,
  stayOpenMinutes: 20,
  stayOpenSeconds: 0,
  minTabs: 5,
  minTabsExcludeLocked: false,
  lockPinned: true,
  lockAudible: true,
  lockGrouped: false,
  whitelist: ["about:", "chrome://"],
  maxCorralTabs: 200,
  dedupeCorral: true,
  removeFromCorralOnRestore: true,
  captureManualClose: false,
  badgeMode: "corral",
};

export const EMPTY_WRANGLER_STATE = {
  lastActive: {},
  lockedTabIds: [],
  activeByWindow: {},
  totalWrangled: 0,
};

const VALID_BADGE_MODES = new Set(["corral", "open", "off"]);

function clampInt(value, min, max, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.round(Math.min(max, Math.max(min, num)));
}

export function normalizeWhitelist(list, fallback = DEFAULT_WRANGLER_SETTINGS.whitelist) {
  if (!Array.isArray(list)) return [...fallback];
  const seen = new Set();
  const out = [];
  for (const raw of list) {
    if (typeof raw !== "string") continue;
    const trimmed = raw.trim().slice(0, 300);
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
    if (out.length >= 500) break;
  }
  return out;
}

export function normalizeWranglerSettings(raw) {
  const s = raw && typeof raw === "object" ? raw : {};
  let stayOpenMinutes = clampInt(s.stayOpenMinutes, 0, 10080, DEFAULT_WRANGLER_SETTINGS.stayOpenMinutes);
  let stayOpenSeconds = clampInt(s.stayOpenSeconds, 0, 59, DEFAULT_WRANGLER_SETTINGS.stayOpenSeconds);
  if (stayOpenMinutes === 0 && stayOpenSeconds < 5) {
    stayOpenSeconds = 5;
  }
  return {
    version: WRANGLER_VERSION,
    paused: s.paused === true,
    stayOpenMinutes,
    stayOpenSeconds,
    minTabs: clampInt(s.minTabs, 0, 100, DEFAULT_WRANGLER_SETTINGS.minTabs),
    minTabsExcludeLocked: s.minTabsExcludeLocked === true,
    lockPinned: typeof s.lockPinned === "boolean" ? s.lockPinned : DEFAULT_WRANGLER_SETTINGS.lockPinned,
    lockAudible: typeof s.lockAudible === "boolean" ? s.lockAudible : DEFAULT_WRANGLER_SETTINGS.lockAudible,
    lockGrouped: typeof s.lockGrouped === "boolean" ? s.lockGrouped : DEFAULT_WRANGLER_SETTINGS.lockGrouped,
    whitelist: normalizeWhitelist(s.whitelist),
    maxCorralTabs: clampInt(s.maxCorralTabs, 10, 2000, DEFAULT_WRANGLER_SETTINGS.maxCorralTabs),
    dedupeCorral: typeof s.dedupeCorral === "boolean" ? s.dedupeCorral : DEFAULT_WRANGLER_SETTINGS.dedupeCorral,
    removeFromCorralOnRestore:
      typeof s.removeFromCorralOnRestore === "boolean"
        ? s.removeFromCorralOnRestore
        : DEFAULT_WRANGLER_SETTINGS.removeFromCorralOnRestore,
    captureManualClose: s.captureManualClose === true,
    badgeMode: VALID_BADGE_MODES.has(s.badgeMode) ? s.badgeMode : DEFAULT_WRANGLER_SETTINGS.badgeMode,
  };
}

export function normalizeWranglerState(raw) {
  const s = raw && typeof raw === "object" ? raw : {};
  const lastActive = {};
  if (s.lastActive && typeof s.lastActive === "object") {
    for (const [k, v] of Object.entries(s.lastActive)) {
      if (/^\d+$/.test(k) && typeof v === "number" && Number.isFinite(v) && v > 0) {
        lastActive[k] = v;
      }
    }
  }
  const lockedTabIds = Array.isArray(s.lockedTabIds)
    ? [...new Set(s.lockedTabIds.filter((id) => typeof id === "number" && Number.isInteger(id) && id >= 0))]
    : [];
  const activeByWindow = {};
  if (s.activeByWindow && typeof s.activeByWindow === "object") {
    for (const [k, v] of Object.entries(s.activeByWindow)) {
      if (/^-?\d+$/.test(k) && typeof v === "number" && Number.isInteger(v) && v >= 0) {
        activeByWindow[k] = v;
      }
    }
  }
  const totalWrangled = clampInt(s.totalWrangled, 0, 1_000_000_000, 0);
  return { lastActive, lockedTabIds, activeByWindow, totalWrangled };
}

export function getTimeoutMs(settings) {
  const mins = Number(settings?.stayOpenMinutes) || 0;
  const secs = Number(settings?.stayOpenSeconds) || 0;
  return Math.max(5_000, Math.round((mins * 60 + secs) * 1000));
}

export function isSafeRestorableUrl(url) {
  if (typeof url !== "string") return false;
  const trimmed = url.trim();
  if (!trimmed || trimmed.length > 8192) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function shouldCaptureInCorral(url) {
  if (!isSafeRestorableUrl(url)) return false;
  return true;
}

export function domainFromUrl(url) {
  if (typeof url !== "string" || !url) return "";
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.hostname.replace(/^www\./i, "").toLowerCase();
    }
    return parsed.protocol.replace(/:$/, "").toLowerCase();
  } catch {
    return "";
  }
}

export function whitelistPatternForUrl(url) {
  if (typeof url !== "string" || !url) return "";
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      const host = parsed.hostname.replace(/^www\./i, "").toLowerCase();
      return parsed.port ? `${host}:${parsed.port}` : host;
    }
    return "";
  } catch {
    return "";
  }
}

function escapeRegExp(value) {
  return value.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
}

const BARE_DOMAIN_RE = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+(?::\d+)?$/i;

/**
 * Matches a URL against a Tab Wrangler whitelist pattern.
 * Supports:
 *  - Scheme prefixes: "chrome://", "about:"
 *  - Wildcard globs: "*.github.com/*", "https://docs.google.com/*"
 *  - Bare domains (with subdomain support): "github.com", "mail.google.com", "localhost:3000"
 *  - Substring URL patterns (classic Tab Wrangler behavior): "docs.google.com/spreadsheets"
 */
export function matchesWhitelistPattern(url, pattern) {
  if (typeof url !== "string" || typeof pattern !== "string") return false;
  const trimmedUrl = url.trim();
  const trimmedPattern = pattern.trim();
  if (!trimmedUrl || !trimmedPattern) return false;

  const urlLower = trimmedUrl.toLowerCase();
  const patLower = trimmedPattern.toLowerCase();

  // Scheme prefix like "about:" or "chrome://"
  if (/^[a-z][a-z0-9+.-]*:(\/\/)?$/.test(patLower)) {
    return urlLower.startsWith(patLower);
  }

  // Wildcard / glob pattern containing "*"
  if (patLower.includes("*")) {
    const regexSource = patLower
      .split("*")
      .map(escapeRegExp)
      .join(".*");
    const anchored = /^[a-z][a-z0-9+.-]*:\/\//.test(patLower);
    const re = new RegExp(anchored ? `^${regexSource}$` : regexSource, "i");
    return re.test(trimmedUrl);
  }

  // Bare domain (e.g. "github.com" or "mail.google.com:8443") -> exact host or subdomain
  if (BARE_DOMAIN_RE.test(patLower)) {
    try {
      const parsed = new URL(trimmedUrl);
      const host = parsed.hostname.toLowerCase();
      const hostWithPort = parsed.port ? `${host}:${parsed.port}` : host;
      if (patLower.includes(":")) {
        return hostWithPort === patLower || hostWithPort.endsWith(`.${patLower}`);
      }
      return host === patLower || host.endsWith(`.${patLower}`);
    } catch {
      return urlLower.includes(patLower);
    }
  }

  // General substring match (Tab Wrangler classic behavior)
  return urlLower.includes(patLower);
}

export function findMatchingWhitelistPattern(url, whitelist) {
  if (!Array.isArray(whitelist) || !url) return null;
  for (const pattern of whitelist) {
    if (matchesWhitelistPattern(url, pattern)) return pattern;
  }
  return null;
}

export function getTabLockInfo(tab, settings, lockedTabIds = []) {
  if (!tab) return { locked: false, reason: null, detail: "" };
  const s = settings || DEFAULT_WRANGLER_SETTINGS;

  if (tab.active) {
    return { locked: true, reason: "active", detail: "Active tab" };
  }
  if (tab.id !== undefined && Array.isArray(lockedTabIds) && lockedTabIds.includes(tab.id)) {
    return { locked: true, reason: "manual", detail: "Manually locked" };
  }
  if (s.lockPinned && tab.pinned) {
    return { locked: true, reason: "pinned", detail: "Pinned tab" };
  }
  if (s.lockAudible && tab.audible) {
    return { locked: true, reason: "audible", detail: "Playing audio" };
  }
  if (s.lockGrouped && typeof tab.groupId === "number" && tab.groupId >= 0) {
    return { locked: true, reason: "grouped", detail: "In a tab group" };
  }
  const matched = findMatchingWhitelistPattern(tab.url, s.whitelist);
  if (matched) {
    return { locked: true, reason: "whitelisted", detail: `Whitelisted (${matched})`, pattern: matched };
  }
  return { locked: false, reason: null, detail: "" };
}

export function getTabCountdown(tab, lastActiveMap, settings, lockedTabIds = [], now = Date.now()) {
  const lock = getTabLockInfo(tab, settings, lockedTabIds);
  const key = tab?.id !== undefined ? String(tab.id) : "";
  const lastActiveAt = key && typeof lastActiveMap?.[key] === "number" ? lastActiveMap[key] : now;
  const timeoutMs = getTimeoutMs(settings);
  const elapsedMs = Math.max(0, now - lastActiveAt);
  const remainingMs = Math.max(0, timeoutMs - elapsedMs);

  if (lock.locked) {
    return { status: "locked", lock, remainingMs: null, lastActiveAt, elapsedMs };
  }
  if (settings?.paused) {
    return { status: "paused", lock, remainingMs, lastActiveAt, elapsedMs };
  }
  return {
    status: remainingMs === 0 ? "overdue" : "counting",
    lock,
    remainingMs,
    lastActiveAt,
    elapsedMs,
  };
}

/**
 * Selects tabs eligible to be auto-closed right now, ordered oldest-inactive first,
 * respecting lock rules and the minimum open tabs threshold.
 */
export function selectTabsToWrangle(
  tabs,
  lastActiveMap,
  settings,
  lockedTabIds = [],
  now = Date.now(),
  options = {},
) {
  const { forceIgnoreTimeout = false, respectMinTabs = true, ignorePaused = false } = options;
  if (!Array.isArray(tabs) || tabs.length === 0) return [];
  if (settings?.paused && !ignorePaused) return [];

  const timeoutMs = getTimeoutMs(settings);
  let unlockedCount = 0;
  const eligible = [];

  for (const tab of tabs) {
    if (tab?.id === undefined) continue;
    const lock = getTabLockInfo(tab, settings, lockedTabIds);
    if (lock.locked) continue;
    unlockedCount += 1;

    const lastActiveAt =
      typeof lastActiveMap?.[String(tab.id)] === "number" ? lastActiveMap[String(tab.id)] : now;
    const elapsedMs = Math.max(0, now - lastActiveAt);
    if (forceIgnoreTimeout || elapsedMs >= timeoutMs) {
      eligible.push({ tab, lastActiveAt });
    }
  }

  eligible.sort((a, b) => a.lastActiveAt - b.lastActiveAt);

  if (!respectMinTabs) {
    return eligible.map((item) => item.tab);
  }

  const minTabs = clampInt(settings?.minTabs, 0, 100, DEFAULT_WRANGLER_SETTINGS.minTabs);
  const poolSize = settings?.minTabsExcludeLocked ? unlockedCount : tabs.length;
  const maxClosable = Math.max(0, poolSize - minTabs);
  return eligible.slice(0, maxClosable).map((item) => item.tab);
}

/**
 * Reconciles persisted tab activity timestamps & locks against the currently open tabs.
 * Seeds unknown tabs with `now`, updates active tabs, and drops IDs for closed tabs.
 */
export function reconcileWranglerState(state, openTabs, now = Date.now()) {
  const clean = normalizeWranglerState(state);
  const openIds = new Set();
  const nextLastActive = {};
  const nextActiveByWindow = {};

  for (const tab of openTabs) {
    if (tab?.id === undefined) continue;
    const idStr = String(tab.id);
    openIds.add(tab.id);
    if (tab.active) {
      nextLastActive[idStr] = now;
      if (typeof tab.windowId === "number") {
        nextActiveByWindow[String(tab.windowId)] = tab.id;
      }
    } else {
      nextLastActive[idStr] = typeof clean.lastActive[idStr] === "number" ? clean.lastActive[idStr] : now;
    }
  }

  const nextLocked = clean.lockedTabIds.filter((id) => openIds.has(id));
  return {
    lastActive: nextLastActive,
    lockedTabIds: nextLocked,
    activeByWindow: nextActiveByWindow,
    totalWrangled: clean.totalWrangled,
  };
}

export function normalizeUrlForCorralDedupe(url) {
  if (typeof url !== "string") return "";
  try {
    const parsed = new URL(url.trim());
    // Keep non-empty fragments (e.g. SPA routes), drop trailing bare '#'
    const hash = parsed.hash === "#" ? "" : parsed.hash;
    return `${parsed.protocol.toLowerCase()}//${parsed.host.toLowerCase()}${parsed.pathname}${parsed.search}${hash}`;
  } catch {
    return url.trim();
  }
}

export function normalizeCorralEntry(raw, fallbackId = "") {
  if (!raw || typeof raw !== "object") return null;
  const url = typeof raw.url === "string" ? raw.url.trim() : "";
  if (!isSafeRestorableUrl(url)) return null;
  const closedAt =
    typeof raw.closedAt === "number" && Number.isFinite(raw.closedAt) && raw.closedAt > 0
      ? raw.closedAt
      : Date.now();
  const favIconUrl =
    typeof raw.favIconUrl === "string" &&
    /^(https?:|data:image\/)/i.test(raw.favIconUrl) &&
    raw.favIconUrl.length <= 16_384
      ? raw.favIconUrl
      : undefined;
  return {
    id: typeof raw.id === "string" && raw.id.trim() ? raw.id.trim().slice(0, 80) : fallbackId || `${closedAt}-${Math.random().toString(36).slice(2, 10)}`,
    url: url.slice(0, 8192),
    title: String(raw.title || domainFromUrl(url) || url).trim().slice(0, 300),
    ...(favIconUrl ? { favIconUrl } : {}),
    closedAt,
    ...(typeof raw.windowId === "number" ? { windowId: raw.windowId } : {}),
    ...(raw.pinned === true ? { pinned: true } : {}),
    reason: raw.reason === "manual" ? "manual" : "wrangled",
  };
}

export function createCorralEntry(tab, now = Date.now(), reason = "wrangled", id = "") {
  if (!tab || !shouldCaptureInCorral(tab.url)) return null;
  return normalizeCorralEntry(
    {
      id: id || `${now}-${tab.id ?? Math.random().toString(36).slice(2, 8)}`,
      url: tab.url,
      title: tab.title || domainFromUrl(tab.url) || tab.url,
      favIconUrl: tab.favIconUrl,
      closedAt: now,
      windowId: tab.windowId,
      pinned: tab.pinned === true,
      reason,
    },
    id,
  );
}

export function dedupeCorralEntries(entries) {
  if (!Array.isArray(entries)) return [];
  const sorted = [...entries].sort((a, b) => (b.closedAt || 0) - (a.closedAt || 0));
  const seen = new Set();
  const out = [];
  for (const entry of sorted) {
    const key = normalizeUrlForCorralDedupe(entry.url);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(entry);
  }
  return out;
}

export function countCorralDuplicates(entries) {
  if (!Array.isArray(entries)) return 0;
  return entries.length - dedupeCorralEntries(entries).length;
}

export function addCorralEntries(existing, incoming, settings = DEFAULT_WRANGLER_SETTINGS) {
  const validExisting = Array.isArray(existing) ? existing : [];
  const validIncoming = (Array.isArray(incoming) ? incoming : [])
    .map((entry) => normalizeCorralEntry(entry))
    .filter(Boolean);
  let combined = [...validIncoming, ...validExisting];
  combined.sort((a, b) => b.closedAt - a.closedAt);
  if (settings?.dedupeCorral) {
    combined = dedupeCorralEntries(combined);
  }
  const maxTabs = clampInt(settings?.maxCorralTabs, 10, 2000, DEFAULT_WRANGLER_SETTINGS.maxCorralTabs);
  return combined.slice(0, maxTabs);
}

export function removeCorralEntries(existing, ids) {
  const drop = new Set(Array.isArray(ids) ? ids : [ids]);
  return (Array.isArray(existing) ? existing : []).filter((entry) => !drop.has(entry.id));
}

export function filterAndSortCorral(entries, query = "", sort = "closed-desc") {
  const tokens = String(query || "")
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  const filtered = (Array.isArray(entries) ? entries : []).filter((entry) => {
    if (!tokens.length) return true;
    const haystack = `${entry.title || ""} ${entry.url || ""}`.toLowerCase();
    return tokens.every((token) => haystack.includes(token));
  });

  const sorted = [...filtered];
  sorted.sort((a, b) => {
    switch (sort) {
      case "closed-asc":
        return a.closedAt - b.closedAt;
      case "title-asc":
        return (a.title || "").localeCompare(b.title || "", undefined, { sensitivity: "base" });
      case "title-desc":
        return (b.title || "").localeCompare(a.title || "", undefined, { sensitivity: "base" });
      case "domain-asc": {
        const cmp = domainFromUrl(a.url).localeCompare(domainFromUrl(b.url));
        return cmp !== 0 ? cmp : b.closedAt - a.closedAt;
      }
      case "domain-desc": {
        const cmp = domainFromUrl(b.url).localeCompare(domainFromUrl(a.url));
        return cmp !== 0 ? cmp : b.closedAt - a.closedAt;
      }
      case "closed-desc":
      default:
        return b.closedAt - a.closedAt;
    }
  });
  return sorted;
}

export function sortOpenTabs(tabs, countdownById, sort = "browser") {
  const list = [...(Array.isArray(tabs) ? tabs : [])];
  if (sort === "browser") return list;
  list.sort((a, b) => {
    if (sort === "closing-soon") {
      const ca = countdownById.get(a.id);
      const cb = countdownById.get(b.id);
      const rank = (c) => (!c || c.status === "locked" ? 2 : c.status === "overdue" ? 0 : 1);
      const ra = rank(ca);
      const rb = rank(cb);
      if (ra !== rb) return ra - rb;
      if (ra === 1) return (ca.remainingMs ?? Infinity) - (cb.remainingMs ?? Infinity);
      return (a.index ?? 0) - (b.index ?? 0);
    }
    if (sort === "title-asc") {
      return (a.title || a.url || "").localeCompare(b.title || b.url || "", undefined, { sensitivity: "base" });
    }
    if (sort === "domain-asc") {
      const cmp = domainFromUrl(a.url).localeCompare(domainFromUrl(b.url));
      return cmp !== 0 ? cmp : (a.title || "").localeCompare(b.title || "");
    }
    return 0;
  });
  return list;
}

export function computeWranglerBadge(settings, corralCount, openCount) {
  const mode = settings?.badgeMode || DEFAULT_WRANGLER_SETTINGS.badgeMode;
  if (mode === "off") {
    return { text: "", color: "#315DA8" };
  }
  const count = mode === "open" ? Math.max(0, openCount) : Math.max(0, corralCount);
  const formatted = count > 999 ? "999+" : count > 0 ? String(count) : "";
  if (settings?.paused) {
    return {
      text: formatted || "||",
      color: "#64748B",
    };
  }
  return {
    text: formatted,
    color: "#315DA8",
  };
}

export function exportWranglerData(settings, corral, state = EMPTY_WRANGLER_STATE, now = new Date()) {
  return {
    format: WRANGLER_EXPORT_FORMAT,
    version: WRANGLER_VERSION,
    exportedAt: now instanceof Date ? now.toISOString() : new Date(now).toISOString(),
    settings: normalizeWranglerSettings(settings),
    corral: (Array.isArray(corral) ? corral : []).map((entry) => normalizeCorralEntry(entry)).filter(Boolean),
    stats: {
      totalWrangled: clampInt(state?.totalWrangled, 0, 1_000_000_000, 0),
    },
  };
}

/**
 * Parses and validates either a TabsPlus Tab Wrangler export OR a classic Tab Wrangler JSON export.
 */
export function parseWranglerImport(raw, baseSettings = DEFAULT_WRANGLER_SETTINGS) {
  if (raw === null || raw === undefined || typeof raw !== "object") {
    throw new Error("Choose a valid Tab Wrangler JSON file.");
  }

  // Case 1: Native TabsPlus Tab Wrangler export
  if (raw.format === WRANGLER_EXPORT_FORMAT || (raw.settings && ("stayOpenMinutes" in raw.settings || "maxCorralTabs" in raw.settings || "lockPinned" in raw.settings))) {
    const settings = normalizeWranglerSettings({ ...baseSettings, ...(raw.settings || {}) });
    const rawCorral = Array.isArray(raw.corral) ? raw.corral : [];
    const corral = addCorralEntries([], rawCorral, settings);
    return {
      source: "tabsplus",
      settings,
      corral,
      totalWrangled: clampInt(raw.stats?.totalWrangled, 0, 1_000_000_000, 0),
    };
  }

  // Case 2: Classic Tab Wrangler JSON export
  // Tab Wrangler exports { savedTabs: [...], totalTabsWrangled?: number } or settings keys like
  // { minutesInactive, secondsInactive, minTabs, whitelist, maxTabs, filterAudio, filterGroupedTabs, purgeClosedTabs, stayOpen }
  const twSettingsObj = raw.settings && typeof raw.settings === "object" ? raw.settings : raw;
  const hasTwKeys =
    Array.isArray(raw.savedTabs) ||
    Array.isArray(raw) ||
    "minutesInactive" in twSettingsObj ||
    "stayOpen" in twSettingsObj ||
    "whitelist" in twSettingsObj ||
    "filterAudio" in twSettingsObj ||
    "maxTabs" in twSettingsObj;

  if (!hasTwKeys) {
    throw new Error("That file is not a TabsPlus or Tab Wrangler backup.");
  }

  const mappedSettings = { ...baseSettings };
  if (typeof twSettingsObj.minutesInactive === "number") mappedSettings.stayOpenMinutes = twSettingsObj.minutesInactive;
  else if (typeof twSettingsObj.stayOpen === "number") mappedSettings.stayOpenMinutes = twSettingsObj.stayOpen;
  if (typeof twSettingsObj.secondsInactive === "number") mappedSettings.stayOpenSeconds = twSettingsObj.secondsInactive;
  if (typeof twSettingsObj.minTabs === "number") mappedSettings.minTabs = twSettingsObj.minTabs;
  if (typeof twSettingsObj.minTabsStrategy === "string") {
    mappedSettings.minTabsExcludeLocked = twSettingsObj.minTabsStrategy === "givenTabs";
  }
  if (typeof twSettingsObj.filterAudio === "boolean") mappedSettings.lockAudible = twSettingsObj.filterAudio;
  if (typeof twSettingsObj.filterGroupedTabs === "boolean") mappedSettings.lockGrouped = twSettingsObj.filterGroupedTabs;
  if (typeof twSettingsObj.maxTabs === "number") mappedSettings.maxCorralTabs = twSettingsObj.maxTabs;
  if (typeof twSettingsObj.purgeClosedTabs === "boolean") mappedSettings.dedupeCorral = twSettingsObj.purgeClosedTabs;
  if (typeof twSettingsObj.paused === "boolean") mappedSettings.paused = twSettingsObj.paused;
  if (Array.isArray(twSettingsObj.whitelist)) mappedSettings.whitelist = twSettingsObj.whitelist;

  const settings = normalizeWranglerSettings(mappedSettings);
  const rawSaved = Array.isArray(raw) ? raw : Array.isArray(raw.savedTabs) ? raw.savedTabs : [];
  const corral = addCorralEntries([], rawSaved, settings);
  return {
    source: "tab-wrangler",
    settings,
    corral,
    totalWrangled: clampInt(raw.totalTabsWrangled, 0, 1_000_000_000, 0),
  };
}

export function formatCountdown(remainingMs) {
  if (remainingMs === null || remainingMs === undefined) return "";
  if (remainingMs <= 0) return "Due";
  const totalSeconds = Math.ceil(remainingMs / 1000);
  if (totalSeconds < 60) return `${totalSeconds}s`;
  const totalMinutes = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  if (totalMinutes < 60) {
    return totalMinutes < 5 && secs > 0 ? `${totalMinutes}m ${secs}s` : `${totalMinutes}m`;
  }
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
}

export function formatRelativeTime(timestamp, now = Date.now()) {
  const diffSec = Math.max(0, Math.floor((now - timestamp) / 1000));
  if (diffSec < 45) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return "Yesterday";
  if (diffDays < 7) return `${diffDays}d ago`;
  return new Date(timestamp).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}
