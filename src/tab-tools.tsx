import * as React from "react";
import { duplicateTabs } from "./dashboard.js";
import { downloadFile } from "./utils";
import { SaveLinkModal } from "./SaveLinkPrompt";
import { saveMultipleLinksToStorage, saveQuickLinkToStorage, useQuickLinks } from "./quick-links-storage";
import {
  countCorralDuplicates,
  domainFromUrl,
  exportWranglerData,
  filterAndSortCorral,
  findMatchingWhitelistPattern,
  formatCountdown,
  formatRelativeTime,
  getTabCountdown,
  parseWranglerImport,
  selectTabsToWrangle,
  sortOpenTabs,
  whitelistPatternForUrl,
  type BadgeMode,
  type CorralSort,
  type CorralTab,
  type LockReason,
  type OpenTabsSort,
  type TabCountdown,
  type WranglerSettings,
} from "./tab-wrangler-core.js";
import { useWranglerSnapshot, wranglerSend } from "./tab-wrangler-client";

type SavedTab = { url: string; title: string; pinned: boolean };
type Session = { id: string; title: string; windows: SavedTab[][] };
export type TabsDrawerView = "open" | "corral" | "wrangler";

function webTabs(tabs: chrome.tabs.Tab[]) {
  return tabs.filter((tab): tab is chrome.tabs.Tab & { url: string } =>
    Boolean(tab.url && /^https?:\/\//i.test(tab.url)),
  );
}

type IconName =
  | "lock"
  | "unlock"
  | "pin"
  | "audio"
  | "group"
  | "shield"
  | "close"
  | "pause"
  | "play"
  | "restore"
  | "trash"
  | "broom"
  | "copy"
  | "globe"
  | "plus"
  | "download"
  | "upload"
  | "chevron"
  | "bookmark";

function TabIcon({ name, size = 14 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {name === "lock" && (
        <>
          <rect x="4" y="11" width="16" height="10" rx="2" />
          <path d="M8 11V7a4 4 0 0 1 8 0v4" />
        </>
      )}
      {name === "unlock" && (
        <>
          <rect x="4" y="11" width="16" height="10" rx="2" />
          <path d="M8 11V7a4 4 0 0 1 7.6-1.7" />
        </>
      )}
      {name === "pin" && <path d="M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16h14v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6a1 1 0 0 1 1-1h.5V3h-9v2H8a1 1 0 0 1 1 1z" />}
      {name === "audio" && (
        <>
          <path d="M11 5 6 9H2v6h4l5 4z" />
          <path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a9.5 9.5 0 0 1 0 14" />
        </>
      )}
      {name === "group" && (
        <>
          <rect x="3" y="4" width="8" height="7" rx="1.5" />
          <rect x="13" y="4" width="8" height="7" rx="1.5" />
          <rect x="3" y="13" width="18" height="7" rx="1.5" />
        </>
      )}
      {name === "shield" && <path d="M12 3 4 6v6c0 5 3.4 8.5 8 10 4.6-1.5 8-5 8-10V6z" />}
      {name === "close" && <path d="M18 6 6 18M6 6l12 12" />}
      {name === "pause" && (
        <>
          <rect x="6" y="4" width="4" height="16" rx="1" />
          <rect x="14" y="4" width="4" height="16" rx="1" />
        </>
      )}
      {name === "play" && <polygon points="6 4 20 12 6 20 6 4" fill="currentColor" stroke="none" />}
      {name === "restore" && (
        <>
          <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
          <path d="M3 3v5h5" />
        </>
      )}
      {name === "trash" && (
        <>
          <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" />
        </>
      )}
      {name === "broom" && (
        <>
          <path d="m14 4 6 6-9 9-6-6z" />
          <path d="M4 20h7M15 9l-6 6" />
        </>
      )}
      {name === "copy" && (
        <>
          <rect x="9" y="9" width="12" height="12" rx="2" />
          <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
        </>
      )}
      {name === "globe" && (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
        </>
      )}
      {name === "plus" && <path d="M12 5v14M5 12h14" />}
      {name === "download" && <path d="M12 3v12m0 0-4-4m4 4 4-4M4 19h16" />}
      {name === "upload" && <path d="M12 15V3m0 0-4 4m4-4 4 4M4 19h16" />}
      {name === "chevron" && <path d="m6 9 6 6 6-6" />}
      {name === "bookmark" && <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />}
    </svg>
  );
}

function Favicon({ src }: { src?: string }) {
  const [failed, setFailed] = React.useState(false);
  React.useEffect(() => setFailed(false), [src]);
  if (!src || failed || !/^(https?:|data:image\/)/i.test(src)) {
    return (
      <span className="tab-favicon fallback" aria-hidden="true">
        <TabIcon name="globe" size={13} />
      </span>
    );
  }
  return (
    <img
      className="tab-favicon"
      src={src}
      alt=""
      width={16}
      height={16}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
    />
  );
}

function lockReasonLabel(reason: LockReason | null): { text: string; icon: IconName } {
  switch (reason) {
    case "active":
      return { text: "Active", icon: "play" };
    case "pinned":
      return { text: "Pinned", icon: "pin" };
    case "audible":
      return { text: "Audio", icon: "audio" };
    case "grouped":
      return { text: "Grouped", icon: "group" };
    case "whitelisted":
      return { text: "Whitelisted", icon: "shield" };
    case "manual":
    default:
      return { text: "Locked", icon: "lock" };
  }
}

export function TabsDrawer({
  onClose,
  initialView = "open",
}: {
  onClose: () => void;
  initialView?: TabsDrawerView;
}) {
  const [view, setView] = React.useState<TabsDrawerView>(initialView);
  const [tabs, setTabs] = React.useState<chrome.tabs.Tab[]>([]);
  const [sessions, setSessions] = React.useState<Session[]>([]);
  const [status, setStatus] = React.useState("");
  const [query, setQuery] = React.useState("");
  const [openSort, setOpenSort] = React.useState<OpenTabsSort>("browser");
  const [selected, setSelected] = React.useState<number[]>([]);
  const [name, setName] = React.useState("");
  const [sessionsExpanded, setSessionsExpanded] = React.useState(true);

  const [corralQuery, setCorralQuery] = React.useState("");
  const [corralSort, setCorralSort] = React.useState<CorralSort>("closed-desc");
  const [selectedCorral, setSelectedCorral] = React.useState<string[]>([]);
  const [clearedBackup, setClearedBackup] = React.useState<CorralTab[] | null>(null);

  const [confirmAction, setConfirmAction] = React.useState<
    | null
    | { kind: "close-tabs"; tabs: chrome.tabs.Tab[]; label: string }
    | { kind: "wrangle-unlocked"; count: number }
    | { kind: "clear-corral" }
    | { kind: "reset-wrangler" }
  >(null);

  const [newPattern, setNewPattern] = React.useState("");
  const [pendingImport, setPendingImport] = React.useState<{
    name: string;
    source: string;
    corralCount: number;
    whitelistCount: number;
    raw: unknown;
  } | null>(null);

  const [busy, setBusy] = React.useState(false);
  const [now, setNow] = React.useState(() => Date.now());
  const [wrangler, refreshWrangler] = useWranglerSnapshot();
  const { links: quickLinks, categories: quickLinkCategories } = useQuickLinks();
  const [savingLink, setSavingLink] = React.useState<{ title: string; url: string } | null>(null);

  const searchRef = React.useRef<HTMLInputElement>(null);
  const importRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    setView(initialView);
  }, [initialView]);

  const loadTabs = React.useCallback(() => {
    void chrome.tabs.query({}).then(setTabs);
  }, []);

  React.useEffect(() => {
    loadTabs();
    void chrome.storage.local
      .get("tabSessions")
      .then(({ tabSessions }) => setSessions(Array.isArray(tabSessions) ? tabSessions : []));

    const onStorage: Parameters<typeof chrome.storage.onChanged.addListener>[0] = (changes, area) => {
      if (area === "local" && changes.tabSessions) {
        setSessions(Array.isArray(changes.tabSessions.newValue) ? changes.tabSessions.newValue : []);
      }
    };
    const onTabChanged = () => loadTabs();
    chrome.tabs.onRemoved.addListener(onTabChanged);
    chrome.tabs.onCreated.addListener(onTabChanged);
    chrome.tabs.onUpdated.addListener(onTabChanged);
    chrome.tabs.onActivated.addListener(onTabChanged);
    chrome.tabs.onMoved.addListener(onTabChanged);
    chrome.storage.onChanged.addListener(onStorage);

    return () => {
      chrome.tabs.onRemoved.removeListener(onTabChanged);
      chrome.tabs.onCreated.removeListener(onTabChanged);
      chrome.tabs.onUpdated.removeListener(onTabChanged);
      chrome.tabs.onActivated.removeListener(onTabChanged);
      chrome.tabs.onMoved.removeListener(onTabChanged);
      chrome.storage.onChanged.removeListener(onStorage);
    };
  }, [loadTabs]);

  // Live 1s countdown tick while drawer is open
  React.useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Keyboard ergonomics: Escape closes confirmation or drawer, '/' focuses search
  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (confirmAction) setConfirmAction(null);
        else if (pendingImport) setPendingImport(null);
        else onClose();
        return;
      }
      if (
        event.key === "/" &&
        view !== "wrangler" &&
        !(event.target instanceof HTMLElement && event.target.closest("input, textarea, select, [contenteditable]"))
      ) {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    addEventListener("keydown", onKeyDown);
    return () => removeEventListener("keydown", onKeyDown);
  }, [confirmAction, pendingImport, onClose, view]);

  // Drop stale selected IDs when tabs or corral change
  React.useEffect(() => {
    const openIds = new Set(tabs.map((tab) => tab.id).filter((id): id is number => id !== undefined));
    setSelected((prev) => prev.filter((id) => openIds.has(id)));
  }, [tabs]);

  React.useEffect(() => {
    const corralIds = new Set(wrangler.corral.map((entry) => entry.id));
    setSelectedCorral((prev) => prev.filter((id) => corralIds.has(id)));
  }, [wrangler.corral]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setStatus("");
    try {
      await action();
    } catch (cause) {
      setStatus(cause instanceof Error ? cause.message : "Could not complete this tab action.");
    } finally {
      setBusy(false);
    }
  };

  const saveSessions = async (next: Session[]) => {
    await chrome.storage.local.set({ tabSessions: next });
    setSessions(next);
  };

  const { settings, state, corral } = wrangler;
  const lockedSet = React.useMemo(() => new Set(state.lockedTabIds), [state.lockedTabIds]);

  const countdownById = React.useMemo(() => {
    const map = new Map<number | undefined, TabCountdown>();
    for (const tab of tabs) {
      map.set(tab.id, getTabCountdown(tab, state.lastActive, settings, state.lockedTabIds, now));
    }
    return map;
  }, [tabs, state.lastActive, settings, state.lockedTabIds, now]);

  const filteredOpen = React.useMemo(() => {
    const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const matching = tabs.filter((tab) => {
      if (!tokens.length) return true;
      const hay = `${tab.title || ""} ${tab.url || ""}`.toLowerCase();
      return tokens.every((part) => hay.includes(part));
    });
    return sortOpenTabs(matching, countdownById, openSort);
  }, [tabs, query, countdownById, openSort]);

  const picked = tabs.filter((tab) => tab.id !== undefined && selected.includes(tab.id));
  const captureTabs = webTabs(picked.length ? picked : tabs);
  const duplicates = duplicateTabs(webTabs(tabs));

  const overdueTargets = React.useMemo(
    () =>
      selectTabsToWrangle(tabs, state.lastActive, settings, state.lockedTabIds, now, {
        ignorePaused: true,
        forceIgnoreTimeout: false,
        respectMinTabs: true,
      }),
    [tabs, state.lastActive, settings, state.lockedTabIds, now],
  );

  const unlockedClosableCount = React.useMemo(
    () =>
      selectTabsToWrangle(tabs, state.lastActive, settings, state.lockedTabIds, now, {
        ignorePaused: true,
        forceIgnoreTimeout: true,
        respectMinTabs: true,
      }).length,
    [tabs, state.lastActive, settings, state.lockedTabIds, now],
  );

  const filteredCorral = React.useMemo(
    () => filterAndSortCorral(corral, corralQuery, corralSort),
    [corral, corralQuery, corralSort],
  );
  const corralDuplicateCount = React.useMemo(() => countCorralDuplicates(corral), [corral]);

  const updateSettings = (patch: Partial<WranglerSettings>, successMessage?: string) =>
    void run(async () => {
      await wranglerSend("wrangler.updateSettings", { patch });
      if (successMessage) setStatus(successMessage);
    });

  const executeCloseTabs = (items: chrome.tabs.Tab[], recordInCorral?: boolean) =>
    void run(async () => {
      const ids = items.flatMap((tab) => (tab.id === undefined ? [] : [tab.id]));
      if (!ids.length) return;
      await wranglerSend("wrangler.closeTabs", {
        tabIds: ids,
        ...(typeof recordInCorral === "boolean" ? { recordInCorral } : {}),
      });
      setSelected((prev) => prev.filter((id) => !ids.includes(id)));
      setConfirmAction(null);
      loadTabs();
      setStatus(`Closed ${ids.length} ${ids.length === 1 ? "tab" : "tabs"}.`);
    });

  const toggleTabLock = (tab: chrome.tabs.Tab) => {
    if (tab.id === undefined) return;
    const isLocked = lockedSet.has(tab.id);
    void run(async () => {
      await wranglerSend("wrangler.setTabLock", { tabId: tab.id, locked: !isLocked });
      setStatus(isLocked ? "Tab unlocked." : "Tab locked from auto-closing.");
    });
  };

  const toggleWhitelistForUrl = (url?: string) => {
    if (!url) return;
    const matched = findMatchingWhitelistPattern(url, settings.whitelist);
    if (matched) {
      void run(async () => {
        await wranglerSend("wrangler.whitelistRemove", { pattern: matched });
        setStatus(`Removed "${matched}" from whitelist.`);
      });
      return;
    }
    const pattern = whitelistPatternForUrl(url);
    if (!pattern) return;
    void run(async () => {
      await wranglerSend("wrangler.whitelistAdd", { pattern });
      setStatus(`Whitelisted "${pattern}" — tabs on this site won't auto-close.`);
    });
  };

  const handleWrangleNow = () => {
    if (overdueTargets.length > 0) {
      void run(async () => {
        const res = await wranglerSend<{ closedCount: number }>("wrangler.wrangleNow", {
          includeNotOverdue: false,
        });
        loadTabs();
        setStatus(
          res.closedCount > 0
            ? `Wrangled ${res.closedCount} inactive ${res.closedCount === 1 ? "tab" : "tabs"} to Corral.`
            : "No overdue tabs to wrangle.",
        );
      });
    } else if (unlockedClosableCount > 0) {
      setConfirmAction({ kind: "wrangle-unlocked", count: unlockedClosableCount });
    } else {
      setStatus(
        `No unlocked tabs above your minimum of ${settings.minTabs} open ${settings.minTabs === 1 ? "tab" : "tabs"}.`,
      );
    }
  };

  const saveTabsToQuickLinks = () =>
    void run(async () => {
      const items = captureTabs.map((tab) => ({
        title: tab.title || tab.url,
        url: tab.url,
      }));
      if (!items.length) throw new Error("No web tabs to save.");
      const categoryName = name.trim() || `Saved Tabs ${new Date().toLocaleDateString()}`;
      const res = await saveMultipleLinksToStorage(items, { newCategoryName: categoryName });
      setName("");
      const total = res.added + res.updated;
      setStatus(`Saved ${total} ${total === 1 ? "tab" : "tabs"} to Quick Links (${categoryName}).`);
    });

  const saveSession = () =>
    void run(async () => {
      if (sessions.length >= 20) throw new Error("Delete an old session before saving another.");
      const windows = new Map<number, SavedTab[]>();
      for (const tab of captureTabs.slice(0, 150)) {
        const group = windows.get(tab.windowId) || [];
        group.push({ url: tab.url, title: tab.title || tab.url, pinned: tab.pinned });
        windows.set(tab.windowId, group);
      }
      const session = {
        id: crypto.randomUUID(),
        title: name.trim() || `Session ${new Date().toLocaleString()}`,
        windows: [...windows.values()],
      };
      await saveSessions([session, ...sessions]);
      setName("");
      setStatus(`Saved ${Math.min(captureTabs.length, 150)} tabs in ${windows.size} ${windows.size === 1 ? "window" : "windows"}.`);
    });

  const restoreSession = (session: Session) =>
    void run(async () => {
      let restored = 0;
      for (const group of session.windows) {
        const urls = group.filter((entry) => /^https?:\/\//i.test(entry.url));
        if (!urls.length) continue;
        const result = await chrome.windows.create({ url: urls.map((entry) => entry.url) });
        for (const [index, tab] of (result?.tabs || []).entries()) {
          if (tab.id !== undefined && urls[index]?.pinned) await chrome.tabs.update(tab.id, { pinned: true });
        }
        restored += urls.length;
      }
      setStatus(`Restored ${restored} tabs.`);
      loadTabs();
    });

  const restoreCorralItems = (ids: string[]) =>
    void run(async () => {
      const res = await wranglerSend<{ restoredCount: number }>("wrangler.restoreCorral", { ids });
      setSelectedCorral((prev) => prev.filter((id) => !ids.includes(id)));
      loadTabs();
      setStatus(`Restored ${res.restoredCount} ${res.restoredCount === 1 ? "tab" : "tabs"}.`);
    });

  const deleteCorralItems = (ids: string[]) =>
    void run(async () => {
      await wranglerSend("wrangler.deleteCorral", { ids });
      setSelectedCorral((prev) => prev.filter((id) => !ids.includes(id)));
      setStatus(`Removed ${ids.length} ${ids.length === 1 ? "entry" : "entries"} from Corral.`);
    });

  const clearCorral = () =>
    void run(async () => {
      const res = await wranglerSend<{ previous: CorralTab[] }>("wrangler.clearCorral");
      setClearedBackup(res.previous);
      setSelectedCorral([]);
      setConfirmAction(null);
      setStatus(`Cleared ${res.previous.length} ${res.previous.length === 1 ? "tab" : "tabs"} from Corral.`);
    });

  const undoClearCorral = () =>
    void run(async () => {
      if (!clearedBackup?.length) return;
      await wranglerSend("wrangler.restoreClearedCorral", { entries: clearedBackup });
      const count = clearedBackup.length;
      setClearedBackup(null);
      setStatus(`Restored ${count} ${count === 1 ? "tab" : "tabs"} to Corral.`);
    });

  const timeoutSummary =
    settings.stayOpenMinutes > 0 && settings.stayOpenSeconds > 0
      ? `${settings.stayOpenMinutes}m ${settings.stayOpenSeconds}s`
      : settings.stayOpenMinutes > 0
        ? `${settings.stayOpenMinutes}m`
        : `${settings.stayOpenSeconds}s`;

  const allSelectedLocked = picked.length > 0 && picked.every((tab) => tab.id !== undefined && lockedSet.has(tab.id));

  return (
    <>
      <div className="drawer-backdrop" onClick={onClose} aria-hidden="true" />
      <aside className="drawer tabs-drawer" aria-label="Open tabs">
        <div className="tabs-drawer-header">
          <div className="tabs-header-top">
            <div className="tabs-header-title">
              <strong>{tabs.length} open tabs</strong>
              <span className={`wrangler-pill-status ${settings.paused ? "is-paused" : "is-active"}`}>
                <span className="status-dot" />
                {settings.paused ? "Wrangler paused" : `Auto-close ${timeoutSummary}`}
              </span>
            </div>
            <div className="tabs-header-actions">
              <button
                type="button"
                className={`pill-btn ${settings.paused ? "is-paused" : ""}`}
                aria-pressed={settings.paused}
                title={settings.paused ? "Resume Tab Wrangler" : "Pause Tab Wrangler"}
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    const next = await wranglerSend<{ settings: WranglerSettings }>("wrangler.togglePause");
                    setStatus(next.settings.paused ? "Tab Wrangler paused." : "Tab Wrangler resumed.");
                  })
                }
              >
                <TabIcon name={settings.paused ? "play" : "pause"} size={12} />
                <span>{settings.paused ? "Resume" : "Pause"}</span>
              </button>
              <button type="button" className="ghost-btn" onClick={onClose}>
                Done
              </button>
            </div>
          </div>

          <div className="tabs-segmented" role="tablist" aria-label="Tab manager views">
            <button
              type="button"
              role="tab"
              aria-selected={view === "open"}
              className={view === "open" ? "active" : ""}
              onClick={() => {
                setView("open");
                setConfirmAction(null);
              }}
            >
              <span>Open</span>
              <span className="tab-count">{tabs.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === "corral"}
              className={view === "corral" ? "active" : ""}
              onClick={() => {
                setView("corral");
                setConfirmAction(null);
                refreshWrangler();
              }}
            >
              <span>Corral</span>
              <span className="tab-count">{corral.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === "wrangler"}
              className={view === "wrangler" ? "active" : ""}
              onClick={() => {
                setView("wrangler");
                setConfirmAction(null);
              }}
            >
              <span>Wrangler</span>
              <span className={`nav-dot ${settings.paused ? "paused" : "active"}`} aria-hidden="true" />
            </button>
          </div>
        </div>

        {confirmAction && (
          <div className="inline-confirm" role="alertdialog" aria-label="Confirm action">
            <span className="inline-confirm-text">
              {confirmAction.kind === "close-tabs" && `Close ${confirmAction.label}?`}
              {confirmAction.kind === "wrangle-unlocked" &&
                `No tabs past ${timeoutSummary}. Move ${confirmAction.count} unlocked inactive ${confirmAction.count === 1 ? "tab" : "tabs"} to Corral?`}
              {confirmAction.kind === "clear-corral" && `Clear all ${corral.length} closed tabs from Corral?`}
              {confirmAction.kind === "reset-wrangler" && "Reset all Tab Wrangler rules and whitelist to defaults?"}
            </span>
            <div className="inline-confirm-actions">
              <button
                type="button"
                className="btn-danger"
                disabled={busy}
                onClick={() => {
                  if (confirmAction.kind === "close-tabs") {
                    executeCloseTabs(confirmAction.tabs);
                  } else if (confirmAction.kind === "wrangle-unlocked") {
                    void run(async () => {
                      const res = await wranglerSend<{ closedCount: number }>("wrangler.wrangleNow", {
                        includeNotOverdue: true,
                      });
                      setConfirmAction(null);
                      loadTabs();
                      setStatus(
                        `Moved ${res.closedCount} inactive ${res.closedCount === 1 ? "tab" : "tabs"} to Corral.`,
                      );
                    });
                  } else if (confirmAction.kind === "clear-corral") {
                    clearCorral();
                  } else if (confirmAction.kind === "reset-wrangler") {
                    void run(async () => {
                      await wranglerSend("wrangler.resetSettings");
                      setConfirmAction(null);
                      setStatus("Tab Wrangler settings reset to defaults.");
                    });
                  }
                }}
              >
                Confirm
              </button>
              <button type="button" className="ghost-btn" onClick={() => setConfirmAction(null)}>
                Cancel
              </button>
            </div>
          </div>
        )}

        {status && (
          <div className="tabs-status-bar">
            <p role="status" className="tabs-status-text">
              {status}
            </p>
            {clearedBackup && clearedBackup.length > 0 && (
              <button type="button" className="link-btn" onClick={undoClearCorral}>
                Undo
              </button>
            )}
          </div>
        )}

        <div className="tabs-drawer-body">
          {view === "open" && (
            <>
              <div className="tabs-toolbar">
                <div className="search-field">
                  <input
                    ref={searchRef}
                    type="search"
                    aria-label="Filter open tabs"
                    placeholder="Filter tabs…"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                  />
                </div>
                <select
                  className="compact-select"
                  aria-label="Sort open tabs"
                  value={openSort}
                  onChange={(event) => setOpenSort(event.target.value as OpenTabsSort)}
                >
                  <option value="browser">Browser order</option>
                  <option value="closing-soon">Closing soonest</option>
                  <option value="title-asc">Title A–Z</option>
                  <option value="domain-asc">Domain</option>
                </select>
              </div>

              <div className="tabs-quick-actions">
                <button
                  type="button"
                  className="action-chip"
                  disabled={busy || !duplicates.length}
                  onClick={() =>
                    setConfirmAction({
                      kind: "close-tabs",
                      tabs: duplicates,
                      label: `${duplicates.length} duplicate ${duplicates.length === 1 ? "tab" : "tabs"}`,
                    })
                  }
                >
                  <TabIcon name="copy" size={12} />
                  <span>
                    Close {duplicates.length} {duplicates.length === 1 ? "duplicate" : "duplicates"}
                  </span>
                </button>
                <button
                  type="button"
                  className={`action-chip ${overdueTargets.length > 0 ? "is-accent" : ""}`}
                  disabled={busy || (overdueTargets.length === 0 && unlockedClosableCount === 0)}
                  onClick={handleWrangleNow}
                  title="Close inactive unlocked tabs to the Corral now"
                >
                  <TabIcon name="broom" size={12} />
                  <span>
                    {overdueTargets.length > 0 ? `Wrangle ${overdueTargets.length} overdue` : "Wrangle now"}
                  </span>
                </button>
              </div>

              {picked.length > 0 && (
                <div className="bulk-bar" role="region" aria-label="Selected tab actions">
                  <span className="bulk-count">{picked.length} selected</span>
                  <div className="bulk-actions">
                    <button
                      type="button"
                      className="action-chip"
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          await wranglerSend("wrangler.setTabLock", {
                            tabIds: selected,
                            locked: !allSelectedLocked,
                          });
                          setStatus(
                            allSelectedLocked
                              ? `Unlocked ${selected.length} ${selected.length === 1 ? "tab" : "tabs"}.`
                              : `Locked ${selected.length} ${selected.length === 1 ? "tab" : "tabs"}.`,
                          );
                        })
                      }
                    >
                      <TabIcon name={allSelectedLocked ? "unlock" : "lock"} size={12} />
                      <span>{allSelectedLocked ? "Unlock" : "Lock"}</span>
                    </button>
                    <button
                      type="button"
                      className="action-chip is-danger"
                      disabled={busy}
                      onClick={() =>
                        setConfirmAction({
                          kind: "close-tabs",
                          tabs: picked,
                          label: `${picked.length} selected ${picked.length === 1 ? "tab" : "tabs"}`,
                        })
                      }
                    >
                      <TabIcon name="close" size={12} />
                      <span>Close selected</span>
                    </button>
                    <button type="button" className="ghost-btn tiny" onClick={() => setSelected([])}>
                      Clear
                    </button>
                  </div>
                </div>
              )}

              {filteredOpen.length === 0 ? (
                <div className="empty-state">
                  <p>No open tabs match “{query}”.</p>
                  <button type="button" className="action-chip" onClick={() => setQuery("")}>
                    Clear filter
                  </button>
                </div>
              ) : (
                <ul className="tablist">
                  {filteredOpen.map((tab) => {
                    const countdown = countdownById.get(tab.id);
                    const isManuallyLocked = tab.id !== undefined && lockedSet.has(tab.id);
                    const domain = domainFromUrl(tab.url);
                    const matchedRule = findMatchingWhitelistPattern(tab.url, settings.whitelist);
                    const canWhitelist = Boolean(whitelistPatternForUrl(tab.url));
                    const lockMeta = countdown?.lock.locked ? lockReasonLabel(countdown.lock.reason) : null;

                    return (
                      <li key={tab.id ?? tab.url} className={`tab-item ${tab.active ? "is-current" : ""}`}>
                        {tab.id !== undefined && (
                          <input
                            type="checkbox"
                            className="tab-check"
                            checked={selected.includes(tab.id)}
                            aria-label={`Select ${tab.title || tab.url}`}
                            onChange={(event) => {
                              const id = tab.id!;
                              setSelected((ids) =>
                                event.target.checked ? [...ids, id] : ids.filter((value) => value !== id),
                              );
                            }}
                          />
                        )}
                        <Favicon src={tab.favIconUrl} />
                        <button
                          type="button"
                          className="tabrow"
                          title={`${tab.title || ""}${tab.url ? `\n${tab.url}` : ""}`}
                          onClick={() =>
                            void run(async () => {
                              if (tab.id !== undefined) await chrome.tabs.update(tab.id, { active: true });
                              await chrome.windows.update(tab.windowId, { focused: true });
                            })
                          }
                        >
                          <span className="tab-title">{tab.title || tab.url}</span>
                          <span className="tab-meta">
                            {domain && <span className="tab-domain">{domain}</span>}
                            {lockMeta ? (
                              <span
                                className={`tab-badge is-lock reason-${countdown?.lock.reason}`}
                                title={countdown?.lock.detail}
                              >
                                <TabIcon name={lockMeta.icon} size={10} />
                                <span>{lockMeta.text}</span>
                              </span>
                            ) : countdown ? (
                              <span
                                className={`tab-badge is-timer ${
                                  countdown.status === "overdue"
                                    ? "is-overdue"
                                    : countdown.status === "paused"
                                      ? "is-paused"
                                      : ""
                                }`}
                                title={
                                  countdown.status === "paused"
                                    ? "Wrangler paused"
                                    : countdown.status === "overdue"
                                      ? "Ready to wrangle on next sweep"
                                      : `Auto-closes in ${formatCountdown(countdown.remainingMs)}`
                                }
                              >
                                {countdown.status === "paused"
                                  ? `Paused · ${formatCountdown(countdown.remainingMs)}`
                                  : formatCountdown(countdown.remainingMs)}
                              </span>
                            ) : null}
                          </span>
                        </button>
                        <div className="tab-item-actions">
                          {tab.url && /^https?:\/\//i.test(tab.url) && (
                            <button
                              type="button"
                              className="icon-action"
                              aria-label={`Save ${tab.title || tab.url} to Quick Links`}
                              title="Save to Quick Links"
                              onClick={() => setSavingLink({ title: tab.title || "", url: tab.url! })}
                            >
                              <TabIcon name="bookmark" size={13} />
                            </button>
                          )}
                          {tab.id !== undefined && (
                            <button
                              type="button"
                              className={`icon-action ${isManuallyLocked ? "is-active" : ""}`}
                              aria-label={`${isManuallyLocked ? "Unlock" : "Lock"} ${tab.title || tab.url}`}
                              aria-pressed={isManuallyLocked}
                              title={isManuallyLocked ? "Unlock tab" : "Lock tab so it won't auto-close"}
                              onClick={() => toggleTabLock(tab)}
                            >
                              <TabIcon name={isManuallyLocked ? "lock" : "unlock"} size={13} />
                            </button>
                          )}
                          {canWhitelist && (
                            <button
                              type="button"
                              className={`icon-action ${matchedRule ? "is-active" : ""}`}
                              aria-label={
                                matchedRule
                                  ? `Remove ${matchedRule} from whitelist`
                                  : `Never close ${whitelistPatternForUrl(tab.url)}`
                              }
                              aria-pressed={Boolean(matchedRule)}
                              title={
                                matchedRule
                                  ? `Whitelisted by "${matchedRule}" (click to remove)`
                                  : `Never auto-close ${whitelistPatternForUrl(tab.url)}`
                              }
                              onClick={() => toggleWhitelistForUrl(tab.url)}
                            >
                              <TabIcon name="shield" size={13} />
                            </button>
                          )}
                          <button
                            type="button"
                            className="icon-action is-close"
                            aria-label={`Close ${tab.title || tab.url}`}
                            title="Close tab"
                            onClick={() => executeCloseTabs([tab])}
                          >
                            <TabIcon name="close" size={13} />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          )}

          {view === "corral" && (
            <>
              <div className="tabs-toolbar">
                <div className="search-field">
                  <input
                    ref={searchRef}
                    type="search"
                    aria-label="Search closed tabs"
                    placeholder="Search closed tabs…"
                    value={corralQuery}
                    onChange={(event) => setCorralQuery(event.target.value)}
                  />
                </div>
                <select
                  className="compact-select"
                  aria-label="Sort closed tabs"
                  value={corralSort}
                  onChange={(event) => setCorralSort(event.target.value as CorralSort)}
                >
                  <option value="closed-desc">Recently closed</option>
                  <option value="closed-asc">Oldest closed</option>
                  <option value="title-asc">Title A–Z</option>
                  <option value="title-desc">Title Z–A</option>
                  <option value="domain-asc">Domain A–Z</option>
                  <option value="domain-desc">Domain Z–A</option>
                </select>
              </div>

              <div className="tabs-quick-actions corral-summary">
                <span className="muted">
                  {corral.length} saved · {state.totalWrangled} wrangled total
                </span>
                <div className="row compact">
                  {corralDuplicateCount > 0 && (
                    <button
                      type="button"
                      className="action-chip"
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          const res = await wranglerSend<{ removed: number }>("wrangler.dedupeCorral");
                          setStatus(`Removed ${res.removed} duplicate ${res.removed === 1 ? "entry" : "entries"} from Corral.`);
                        })
                      }
                    >
                      Deduplicate ({corralDuplicateCount})
                    </button>
                  )}
                  <button
                    type="button"
                    className="action-chip is-danger"
                    disabled={busy || corral.length === 0}
                    onClick={() => setConfirmAction({ kind: "clear-corral" })}
                  >
                    Clear Corral
                  </button>
                </div>
              </div>

              {selectedCorral.length > 0 && (
                <div className="bulk-bar" role="region" aria-label="Selected closed tab actions">
                  <span className="bulk-count">{selectedCorral.length} selected</span>
                  <div className="bulk-actions">
                    <button
                      type="button"
                      className="action-chip is-accent"
                      disabled={busy}
                      onClick={() => restoreCorralItems(selectedCorral)}
                    >
                      <TabIcon name="restore" size={12} />
                      <span>Restore selected</span>
                    </button>
                    <button
                      type="button"
                      className="action-chip is-danger"
                      disabled={busy}
                      onClick={() => deleteCorralItems(selectedCorral)}
                    >
                      <TabIcon name="trash" size={12} />
                      <span>Delete</span>
                    </button>
                    <button type="button" className="ghost-btn tiny" onClick={() => setSelectedCorral([])}>
                      Clear
                    </button>
                  </div>
                </div>
              )}

              {corral.length === 0 ? (
                <div className="empty-state">
                  <span className="empty-icon">
                    <TabIcon name="restore" size={20} />
                  </span>
                  <strong>Your Tab Corral is clear</strong>
                  <p>
                    Tabs inactive for {timeoutSummary} (when more than {settings.minTabs} tabs are open) are safely
                    captured here for one-click recovery.
                  </p>
                </div>
              ) : filteredCorral.length === 0 ? (
                <div className="empty-state">
                  <p>No closed tabs match “{corralQuery}”.</p>
                  <button type="button" className="action-chip" onClick={() => setCorralQuery("")}>
                    Clear filter
                  </button>
                </div>
              ) : (
                <ul className="tablist corral-list">
                  {filteredCorral.map((entry) => {
                    const domain = domainFromUrl(entry.url);
                    const matchedRule = findMatchingWhitelistPattern(entry.url, settings.whitelist);
                    return (
                      <li key={entry.id} className="tab-item">
                        <input
                          type="checkbox"
                          className="tab-check"
                          checked={selectedCorral.includes(entry.id)}
                          aria-label={`Select closed tab ${entry.title}`}
                          onChange={(event) => {
                            setSelectedCorral((ids) =>
                              event.target.checked ? [...ids, entry.id] : ids.filter((id) => id !== entry.id),
                            );
                          }}
                        />
                        <Favicon src={entry.favIconUrl} />
                        <button
                          type="button"
                          className="tabrow"
                          title={`Restore ${entry.title}\n${entry.url}`}
                          onClick={() => restoreCorralItems([entry.id])}
                        >
                          <span className="tab-title">{entry.title}</span>
                          <span className="tab-meta">
                            {domain && <span className="tab-domain">{domain}</span>}
                            <span className="tab-badge is-timer">{formatRelativeTime(entry.closedAt, now)}</span>
                            {entry.reason === "manual" && <span className="tab-badge">Manual</span>}
                          </span>
                        </button>
                        <div className="tab-item-actions">
                          {entry.url && /^https?:\/\//i.test(entry.url) && (
                            <button
                              type="button"
                              className="icon-action"
                              aria-label={`Save ${entry.title} to Quick Links`}
                              title="Save to Quick Links"
                              onClick={() => setSavingLink({ title: entry.title || "", url: entry.url })}
                            >
                              <TabIcon name="bookmark" size={13} />
                            </button>
                          )}
                          <button
                            type="button"
                            className="icon-action"
                            aria-label={`Restore ${entry.title}`}
                            title="Restore tab"
                            onClick={() => restoreCorralItems([entry.id])}
                          >
                            <TabIcon name="restore" size={13} />
                          </button>
                          <button
                            type="button"
                            className={`icon-action ${matchedRule ? "is-active" : ""}`}
                            aria-label={
                              matchedRule
                                ? `Remove ${matchedRule} from whitelist`
                                : `Never close ${whitelistPatternForUrl(entry.url)}`
                            }
                            title={
                              matchedRule
                                ? `Whitelisted by "${matchedRule}"`
                                : `Whitelist ${whitelistPatternForUrl(entry.url)}`
                            }
                            onClick={() => toggleWhitelistForUrl(entry.url)}
                          >
                            <TabIcon name="shield" size={13} />
                          </button>
                          <button
                            type="button"
                            className="icon-action is-close"
                            aria-label={`Delete ${entry.title} from Corral`}
                            title="Remove from Corral"
                            onClick={() => deleteCorralItems([entry.id])}
                          >
                            <TabIcon name="trash" size={13} />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          )}

          {view === "wrangler" && (
            <div className="wrangler-settings">
              <section className="wrangler-card" aria-label="Auto-close schedule">
                <div className="wrangler-card-head">
                  <h3>Auto-close schedule</h3>
                  <label className="switch-label">
                    <input
                      type="checkbox"
                      checked={!settings.paused}
                      onChange={(event) => updateSettings({ paused: !event.target.checked })}
                    />
                    <span>{settings.paused ? "Paused" : "Active"}</span>
                  </label>
                </div>

                <div className="field-pair">
                  <label>
                    <span>Minutes inactive</span>
                    <input
                      type="number"
                      min={0}
                      max={10080}
                      value={settings.stayOpenMinutes}
                      onChange={(event) => {
                        const val = Number(event.target.value);
                        if (Number.isFinite(val) && val >= 0) updateSettings({ stayOpenMinutes: val });
                      }}
                    />
                  </label>
                  <label>
                    <span>Seconds</span>
                    <input
                      type="number"
                      min={0}
                      max={59}
                      value={settings.stayOpenSeconds}
                      onChange={(event) => {
                        const val = Number(event.target.value);
                        if (Number.isFinite(val) && val >= 0 && val <= 59) updateSettings({ stayOpenSeconds: val });
                      }}
                    />
                  </label>
                </div>

                <label className="inline-number-field">
                  <span>Only auto-close when more than</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    aria-label="Minimum open tabs"
                    value={settings.minTabs}
                    onChange={(event) => {
                      const val = Number(event.target.value);
                      if (Number.isFinite(val) && val >= 0) updateSettings({ minTabs: val });
                    }}
                  />
                  <span>tabs are open</span>
                </label>

                <label className="check-option">
                  <input
                    type="checkbox"
                    checked={settings.minTabsExcludeLocked}
                    onChange={(event) => updateSettings({ minTabsExcludeLocked: event.target.checked })}
                  />
                  <span>Exclude locked &amp; pinned tabs from minimum count</span>
                </label>
              </section>

              <section className="wrangler-card" aria-label="Auto-lock rules">
                <h3>Auto-lock rules</h3>
                <label className="check-option">
                  <input
                    type="checkbox"
                    checked={settings.lockPinned}
                    onChange={(event) => updateSettings({ lockPinned: event.target.checked })}
                  />
                  <span>Lock pinned tabs</span>
                </label>
                <label className="check-option">
                  <input
                    type="checkbox"
                    checked={settings.lockAudible}
                    onChange={(event) => updateSettings({ lockAudible: event.target.checked })}
                  />
                  <span>Lock tabs playing audio</span>
                </label>
                <label className="check-option">
                  <input
                    type="checkbox"
                    checked={settings.lockGrouped}
                    onChange={(event) => updateSettings({ lockGrouped: event.target.checked })}
                  />
                  <span>Lock tabs in Chrome tab groups</span>
                </label>
              </section>

              <section className="wrangler-card" aria-label="Never-close whitelist">
                <h3>Never-close whitelist</h3>
                <p className="muted">Match domains (github.com), URL paths, or wildcards (*.internal.dev/*).</p>
                <form
                  className="whitelist-form"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const trimmed = newPattern.trim();
                    if (!trimmed) return;
                    void run(async () => {
                      await wranglerSend("wrangler.whitelistAdd", { pattern: trimmed });
                      setNewPattern("");
                      setStatus(`Added "${trimmed}" to whitelist.`);
                    });
                  }}
                >
                  <input
                    type="text"
                    aria-label="Whitelist pattern"
                    placeholder="e.g. mail.google.com or *.asana.com/*"
                    value={newPattern}
                    maxLength={300}
                    onChange={(event) => setNewPattern(event.target.value)}
                  />
                  <button type="submit" className="action-chip is-accent" disabled={busy || !newPattern.trim()}>
                    <TabIcon name="plus" size={12} />
                    <span>Add</span>
                  </button>
                </form>

                {settings.whitelist.length === 0 ? (
                  <p className="muted">No whitelist patterns yet.</p>
                ) : (
                  <ul className="whitelist-list">
                    {settings.whitelist.map((pattern) => (
                      <li key={pattern}>
                        <code>{pattern}</code>
                        <button
                          type="button"
                          className="icon-action is-close"
                          aria-label={`Remove ${pattern} from whitelist`}
                          onClick={() =>
                            void run(async () => {
                              await wranglerSend("wrangler.whitelistRemove", { pattern });
                              setStatus(`Removed "${pattern}" from whitelist.`);
                            })
                          }
                        >
                          <TabIcon name="close" size={12} />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section className="wrangler-card" aria-label="Corral and toolbar badge">
                <h3>Corral &amp; toolbar badge</h3>
                <label className="inline-number-field">
                  <span>Max tabs kept in Corral</span>
                  <input
                    type="number"
                    min={10}
                    max={2000}
                    aria-label="Max Corral tabs"
                    value={settings.maxCorralTabs}
                    onChange={(event) => {
                      const val = Number(event.target.value);
                      if (Number.isFinite(val) && val >= 10) updateSettings({ maxCorralTabs: val });
                    }}
                  />
                </label>
                <label className="check-option">
                  <input
                    type="checkbox"
                    checked={settings.removeFromCorralOnRestore}
                    onChange={(event) => updateSettings({ removeFromCorralOnRestore: event.target.checked })}
                  />
                  <span>Remove tab from Corral when restored</span>
                </label>
                <label className="check-option">
                  <input
                    type="checkbox"
                    checked={settings.dedupeCorral}
                    onChange={(event) => updateSettings({ dedupeCorral: event.target.checked })}
                  />
                  <span>Deduplicate Corral entries by URL (keep newest)</span>
                </label>
                <label className="check-option">
                  <input
                    type="checkbox"
                    checked={settings.captureManualClose}
                    onChange={(event) => updateSettings({ captureManualClose: event.target.checked })}
                  />
                  <span>Also capture manually closed tabs in Corral</span>
                </label>
                <label className="stack-field">
                  <span>Toolbar badge</span>
                  <select
                    aria-label="Toolbar badge"
                    value={settings.badgeMode}
                    onChange={(event) => updateSettings({ badgeMode: event.target.value as BadgeMode })}
                  >
                    <option value="corral">Corral count</option>
                    <option value="open">Open tab count</option>
                    <option value="off">Off</option>
                  </select>
                </label>
              </section>

              <section className="wrangler-card" aria-label="Import, export, and shortcuts">
                <h3>Backup &amp; shortcuts</h3>
                <p className="muted">
                  Export or import TabsPlus and Tab Wrangler JSON backups. Configure global shortcuts at{" "}
                  <code>chrome://extensions/shortcuts</code>.
                </p>
                <div className="row">
                  <button
                    type="button"
                    className="action-chip"
                    onClick={() => {
                      const payload = exportWranglerData(settings, corral, state);
                      const stamp = new Date().toISOString().slice(0, 10);
                      downloadFile(
                        new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }),
                        `tabsplus-tab-wrangler-${stamp}.json`,
                      );
                      setStatus("Exported Tab Wrangler backup.");
                    }}
                  >
                    <TabIcon name="download" size={12} />
                    <span>Export JSON</span>
                  </button>
                  <button type="button" className="action-chip" onClick={() => importRef.current?.click()}>
                    <TabIcon name="upload" size={12} />
                    <span>Import JSON…</span>
                  </button>
                  <button
                    type="button"
                    className="action-chip is-danger"
                    disabled={busy}
                    onClick={() => setConfirmAction({ kind: "reset-wrangler" })}
                  >
                    Reset defaults
                  </button>
                </div>

                <input
                  ref={importRef}
                  type="file"
                  accept="application/json,.json"
                  hidden
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (!file) return;
                    setPendingImport(null);
                    setStatus("");
                    if (file.size > 12 * 1024 * 1024) {
                      setStatus("Choose a Tab Wrangler JSON file under 12 MB.");
                      return;
                    }
                    void file
                      .text()
                      .then((text) => {
                        const raw = JSON.parse(text);
                        const preview = parseWranglerImport(raw, settings);
                        setPendingImport({
                          name: file.name,
                          source: preview.source === "tab-wrangler" ? "Tab Wrangler" : "TabsPlus",
                          corralCount: preview.corral.length,
                          whitelistCount: preview.settings.whitelist.length,
                          raw,
                        });
                      })
                      .catch((cause) =>
                        setStatus(cause instanceof Error ? cause.message : "Could not read that JSON file."),
                      );
                  }}
                />

                {pendingImport && (
                  <div className="import-preview">
                    <p>
                      <strong>{pendingImport.name}</strong> ({pendingImport.source}): {pendingImport.whitelistCount}{" "}
                      whitelist rules, {pendingImport.corralCount} Corral tabs.
                    </p>
                    <div className="row">
                      <button
                        type="button"
                        className="action-chip is-accent"
                        disabled={busy}
                        onClick={() =>
                          void run(async () => {
                            await wranglerSend("wrangler.importData", { data: pendingImport.raw, mode: "merge" });
                            setPendingImport(null);
                            setStatus("Merged imported Tab Wrangler data.");
                          })
                        }
                      >
                        Merge
                      </button>
                      <button
                        type="button"
                        className="action-chip"
                        disabled={busy}
                        onClick={() =>
                          void run(async () => {
                            await wranglerSend("wrangler.importData", { data: pendingImport.raw, mode: "replace" });
                            setPendingImport(null);
                            setStatus("Replaced with imported Tab Wrangler backup.");
                          })
                        }
                      >
                        Replace all
                      </button>
                      <button type="button" className="ghost-btn tiny" onClick={() => setPendingImport(null)}>
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </section>
            </div>
          )}
        </div>

        {view === "open" && (
          <section className="sessions-footer" aria-label="Tab sessions">
            <div className="sessions-footer-head">
              <button
                type="button"
                className="sessions-toggle"
                aria-expanded={sessionsExpanded}
                onClick={() => setSessionsExpanded((open) => !open)}
              >
                <span className="sessions-title">Tab sessions</span>
                {sessions.length > 0 && <span className="tab-count">{sessions.length}</span>}
                <span className={`chevron-wrap ${sessionsExpanded ? "open" : ""}`}>
                  <TabIcon name="chevron" size={13} />
                </span>
              </button>
            </div>

            {sessionsExpanded && (
              <div className="sessions-body">
                <label className="sessions-name-label">
                  <span className="sr-only">Session or category name</span>
                  <input
                    value={name}
                    maxLength={100}
                    placeholder="Session or Quick Links category name (optional)"
                    onChange={(event) => setName(event.target.value)}
                  />
                </label>
                <div className="sessions-actions">
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={busy || !captureTabs.length}
                    onClick={saveSession}
                  >
                    Save session
                  </button>
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={busy || !captureTabs.length}
                    onClick={saveTabsToQuickLinks}
                  >
                    Save {picked.length ? "selected" : "all"} to Quick Links
                  </button>
                </div>

                {sessions.length > 0 && (
                  <div className="sessions-list">
                    {sessions.map((session) => (
                      <div className="session-row" key={session.id}>
                        <div className="session-info">
                          <strong>{session.title}</strong>
                          <span className="muted">
                            {session.windows.reduce((total, group) => total + group.length, 0)} tabs
                          </span>
                        </div>
                        <div className="session-row-actions">
                          <button
                            type="button"
                            className="action-chip"
                            disabled={busy}
                            onClick={() => restoreSession(session)}
                          >
                            Restore session
                          </button>
                          <button
                            type="button"
                            className="action-chip is-danger"
                            disabled={busy}
                            onClick={() =>
                              void run(() => saveSessions(sessions.filter((entry) => entry.id !== session.id)))
                            }
                          >
                            Delete session
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>
        )}
      </aside>
      {savingLink && (
        <SaveLinkModal
          heading="Save to Quick Links"
          initialTitle={savingLink.title}
          initialUrl={savingLink.url}
          categories={quickLinkCategories}
          existingLinks={quickLinks}
          submitLabel="Save link"
          autoFocusField="category"
          onClose={() => setSavingLink(null)}
          onSubmit={async (submission) => {
            const res = await saveQuickLinkToStorage({
              title: submission.title,
              url: submission.url,
              categoryId: submission.categoryId,
              newCategoryName: submission.newCategoryName,
              updateDuplicate: true,
            });
            const catName = res.link.categoryId
              ? res.dashboard.categories.find((c) => c.id === res.link.categoryId)?.name
              : null;
            setStatus(`Saved "${res.link.title}" to ${catName ? `"${catName}"` : "Quick Links"}.`);
            setSavingLink(null);
          }}
        />
      )}
    </>
  );
}
