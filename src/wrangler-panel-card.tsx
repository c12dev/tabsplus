import * as React from "react";
import {
  domainFromUrl,
  findMatchingWhitelistPattern,
  formatRelativeTime,
  whitelistPatternForUrl,
} from "./tab-wrangler-core.js";
import { useWranglerSnapshot, wranglerSend } from "./tab-wrangler-client";

export function WranglerPanelCard() {
  const [wrangler] = useWranglerSnapshot();
  const [activeTab, setActiveTab] = React.useState<chrome.tabs.Tab | null>(null);
  const [openCount, setOpenCount] = React.useState(0);
  const [busy, setBusy] = React.useState(false);
  const [notice, setNotice] = React.useState("");

  React.useEffect(() => {
    const refreshTabs = () => {
      void chrome.tabs.query({}).then((all) => setOpenCount(all.length)).catch(() => {});
      void chrome.tabs
        .query({ active: true, lastFocusedWindow: true })
        .then(([tab]) => setActiveTab(tab || null))
        .catch(() => {});
    };
    refreshTabs();
    chrome.tabs.onActivated.addListener(refreshTabs);
    chrome.tabs.onCreated.addListener(refreshTabs);
    chrome.tabs.onRemoved.addListener(refreshTabs);
    chrome.tabs.onUpdated.addListener(refreshTabs);
    return () => {
      chrome.tabs.onActivated.removeListener(refreshTabs);
      chrome.tabs.onCreated.removeListener(refreshTabs);
      chrome.tabs.onRemoved.removeListener(refreshTabs);
      chrome.tabs.onUpdated.removeListener(refreshTabs);
    };
  }, []);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setNotice("");
    try {
      await fn();
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : "Could not complete this Tab Wrangler action.");
    } finally {
      setBusy(false);
    }
  };

  const { settings, state, corral } = wrangler;
  const activeId = activeTab?.id;
  const isLocked = activeId !== undefined && state.lockedTabIds.includes(activeId);
  const activePattern = activeTab?.url ? whitelistPatternForUrl(activeTab.url) : "";
  const matchedWhitelist = activeTab?.url ? findMatchingWhitelistPattern(activeTab.url, settings.whitelist) : null;
  const recentCorral = corral.slice(0, 3);

  return (
    <section id="tabs" tabIndex={-1} className="wrangler-panel-card" aria-label="Tab Wrangler">
      <div className="section-heading">
        <div className="wrangler-panel-title">
          <h2>Tab Wrangler</h2>
          <span className={`wrangler-state-pill ${settings.paused ? "is-paused" : "is-active"}`}>
            {settings.paused ? "Paused" : "Active"}
          </span>
        </div>
        <span className="wrangler-panel-counts">
          {openCount} open · {corral.length} corral
        </span>
      </div>

      <div className="wrangler-panel-actions">
        <button
          type="button"
          disabled={busy}
          aria-pressed={settings.paused}
          onClick={() =>
            void run(async () => {
              const res = await wranglerSend<{ settings: { paused: boolean } }>("wrangler.togglePause");
              setNotice(res.settings.paused ? "Tab Wrangler paused." : "Tab Wrangler resumed.");
            })
          }
        >
          {settings.paused ? "Resume wrangling" : "Pause wrangling"}
        </button>

        {activeId !== undefined && (
          <button
            type="button"
            disabled={busy}
            aria-pressed={isLocked}
            onClick={() =>
              void run(async () => {
                await wranglerSend("wrangler.setTabLock", { tabId: activeId, locked: !isLocked });
                setNotice(isLocked ? "Unlocked current tab." : "Locked current tab.");
              })
            }
          >
            {isLocked ? "Unlock this tab" : "Lock this tab"}
          </button>
        )}

        {activePattern && (
          <button
            type="button"
            disabled={busy}
            aria-pressed={Boolean(matchedWhitelist)}
            onClick={() =>
              void run(async () => {
                if (matchedWhitelist) {
                  await wranglerSend("wrangler.whitelistRemove", { pattern: matchedWhitelist });
                  setNotice(`Removed ${matchedWhitelist} from whitelist.`);
                } else {
                  await wranglerSend("wrangler.whitelistAdd", { pattern: activePattern });
                  setNotice(`Whitelisted ${activePattern}.`);
                }
              })
            }
          >
            {matchedWhitelist ? `Unwhitelist ${matchedWhitelist}` : `Never close ${activePattern}`}
          </button>
        )}

        <button
          type="button"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              const res = await wranglerSend<{ closedCount: number }>("wrangler.wrangleNow", {
                includeNotOverdue: false,
              });
              setNotice(
                res.closedCount > 0
                  ? `Wrangled ${res.closedCount} inactive ${res.closedCount === 1 ? "tab" : "tabs"}.`
                  : "No overdue tabs right now.",
              );
            })
          }
        >
          Wrangle now
        </button>
      </div>

      {recentCorral.length > 0 && (
        <div className="wrangler-panel-corral">
          <div className="wrangler-subhead">
            <span>Recently wrangled</span>
            <a href="newtab.html#corral" target="_blank" rel="noreferrer">
              View all ({corral.length})
            </a>
          </div>
          <ul>
            {recentCorral.map((entry) => (
              <li key={entry.id}>
                <button
                  type="button"
                  className="wrangler-restore-row"
                  title={`Restore ${entry.title}\n${entry.url}`}
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await wranglerSend("wrangler.restoreCorral", { ids: [entry.id] });
                      setNotice(`Restored ${entry.title}.`);
                    })
                  }
                >
                  <strong>{entry.title}</strong>
                  <small>
                    {domainFromUrl(entry.url)} · {formatRelativeTime(entry.closedAt)}
                  </small>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="wrangler-panel-links">
        <a href="newtab.html#tabs" target="_blank" rel="noreferrer">
          Open tabs ↗
        </a>
        <a href="newtab.html#corral" target="_blank" rel="noreferrer">
          Corral ↗
        </a>
        <a href="newtab.html#wrangler" target="_blank" rel="noreferrer">
          Rules ↗
        </a>
      </div>

      {notice && (
        <p role="status" className="wrangler-panel-notice">
          {notice}
        </p>
      )}
    </section>
  );
}
