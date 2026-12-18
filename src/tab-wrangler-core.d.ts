export const WRANGLER_VERSION: number;
export const WRANGLER_ALARM_NAME: string;
export const WRANGLER_EXPORT_FORMAT: string;
export const WRANGLER_SETTINGS_KEY: string;
export const WRANGLER_CORRAL_KEY: string;
export const WRANGLER_STATE_KEY: string;

export type BadgeMode = "corral" | "open" | "off";
export type LockReason = "active" | "manual" | "pinned" | "audible" | "grouped" | "whitelisted";
export type CorralSort = "closed-desc" | "closed-asc" | "title-asc" | "title-desc" | "domain-asc" | "domain-desc";
export type OpenTabsSort = "browser" | "closing-soon" | "title-asc" | "domain-asc";

export type WranglerSettings = {
  version: number;
  paused: boolean;
  stayOpenMinutes: number;
  stayOpenSeconds: number;
  minTabs: number;
  minTabsExcludeLocked: boolean;
  lockPinned: boolean;
  lockAudible: boolean;
  lockGrouped: boolean;
  whitelist: string[];
  maxCorralTabs: number;
  dedupeCorral: boolean;
  removeFromCorralOnRestore: boolean;
  captureManualClose: boolean;
  badgeMode: BadgeMode;
};

export type WranglerState = {
  lastActive: Record<string, number>;
  lockedTabIds: number[];
  activeByWindow: Record<string, number>;
  totalWrangled: number;
};

export type CorralTab = {
  id: string;
  url: string;
  title: string;
  favIconUrl?: string;
  closedAt: number;
  windowId?: number;
  pinned?: boolean;
  reason: "wrangled" | "manual";
};

export type TabLockInfo = {
  locked: boolean;
  reason: LockReason | null;
  detail: string;
  pattern?: string;
};

export type TabCountdown = {
  status: "locked" | "paused" | "overdue" | "counting";
  lock: TabLockInfo;
  remainingMs: number | null;
  lastActiveAt: number;
  elapsedMs: number;
};

export type WranglerSnapshot = {
  settings: WranglerSettings;
  state: WranglerState;
  corral: CorralTab[];
  now: number;
};

export const DEFAULT_WRANGLER_SETTINGS: WranglerSettings;
export const EMPTY_WRANGLER_STATE: WranglerState;

export function normalizeWhitelist(list: unknown, fallback?: string[]): string[];
export function normalizeWranglerSettings(raw: unknown): WranglerSettings;
export function normalizeWranglerState(raw: unknown): WranglerState;
export function getTimeoutMs(settings: WranglerSettings): number;
export function isSafeRestorableUrl(url: unknown): boolean;
export function shouldCaptureInCorral(url: unknown): boolean;
export function domainFromUrl(url?: string): string;
export function whitelistPatternForUrl(url?: string): string;
export function matchesWhitelistPattern(url: string | undefined, pattern: string): boolean;
export function findMatchingWhitelistPattern(url: string | undefined, whitelist: string[]): string | null;
export function getTabLockInfo(tab: Partial<chrome.tabs.Tab> | null | undefined, settings: WranglerSettings, lockedTabIds?: number[]): TabLockInfo;
export function getTabCountdown(tab: Partial<chrome.tabs.Tab>, lastActiveMap: Record<string, number>, settings: WranglerSettings, lockedTabIds?: number[], now?: number): TabCountdown;
export function selectTabsToWrangle(
  tabs: chrome.tabs.Tab[],
  lastActiveMap: Record<string, number>,
  settings: WranglerSettings,
  lockedTabIds?: number[],
  now?: number,
  options?: { forceIgnoreTimeout?: boolean; respectMinTabs?: boolean; ignorePaused?: boolean },
): chrome.tabs.Tab[];
export function reconcileWranglerState(state: WranglerState, openTabs: chrome.tabs.Tab[], now?: number): WranglerState;
export function normalizeUrlForCorralDedupe(url: string): string;
export function normalizeCorralEntry(raw: unknown, fallbackId?: string): CorralTab | null;
export function createCorralEntry(tab: Partial<chrome.tabs.Tab>, now?: number, reason?: "wrangled" | "manual", id?: string): CorralTab | null;
export function dedupeCorralEntries(entries: CorralTab[]): CorralTab[];
export function countCorralDuplicates(entries: CorralTab[]): number;
export function addCorralEntries(existing: CorralTab[], incoming: unknown[], settings?: WranglerSettings): CorralTab[];
export function removeCorralEntries(existing: CorralTab[], ids: string | string[]): CorralTab[];
export function filterAndSortCorral(entries: CorralTab[], query?: string, sort?: CorralSort): CorralTab[];
export function sortOpenTabs(tabs: chrome.tabs.Tab[], countdownById: Map<number | undefined, TabCountdown>, sort?: OpenTabsSort): chrome.tabs.Tab[];
export function computeWranglerBadge(settings: WranglerSettings, corralCount: number, openCount: number): { text: string; color: string };
export function exportWranglerData(settings: WranglerSettings, corral: CorralTab[], state?: WranglerState, now?: Date | number): {
  format: string;
  version: number;
  exportedAt: string;
  settings: WranglerSettings;
  corral: CorralTab[];
  stats: { totalWrangled: number };
};
export function parseWranglerImport(raw: unknown, baseSettings?: WranglerSettings): {
  source: "tabsplus" | "tab-wrangler";
  settings: WranglerSettings;
  corral: CorralTab[];
  totalWrangled: number;
};
export function formatCountdown(remainingMs: number | null | undefined): string;
export function formatRelativeTime(timestamp: number, now?: number): string;
