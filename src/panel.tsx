import * as React from "react";
import { createRoot } from "react-dom/client";
import { BrandMark } from "./BrandMark";
import { SettingsIcon } from "./SettingsIcon";
import { SaveLinkForm, type SaveLinkSubmission } from "./SaveLinkPrompt";
import { saveQuickLinkToStorage, useQuickLinks } from "./quick-links-storage";
import { followTheme } from "./theme";
import {
  CAPTURE_DEFAULTS,
  getCaptureSettings,
  saveCaptureSettings,
  SCREENSHOT_ACTIONS,
  type ScreenshotAction,
} from "./capture-settings";
import { downloadFile, ensureOriginsPermission } from "./utils";
import { WranglerPanelCard } from "./wrangler-panel-card";
import { getStickyDisplayTitle, getStickyTheme } from "./stickies/stickies-model";
import {
  createNewSticky,
  openStickyPopout,
  useStickiesStore,
} from "./stickies/stickies-store";
import "./stickies/stickies.css";
import "./style.css";

async function send(type: string, extra = {}): Promise<any> {
  const response = await chrome.runtime.sendMessage({ type, ...extra });
  if (!response?.ok) {
    throw new Error(response?.error || "TabsPlus could not complete this action.");
  }
  return response.result;
}

function Panel() {
  const popup = document.body.classList.contains("action-popup");
  const [windowId, setWindowId] = React.useState<number>();
  const [tab, setTab] = React.useState<{ title: string; url: string } | null>(null);
  const [saveMode, setSaveMode] = React.useState<"page" | "custom">("page");
  const { links, categories } = useQuickLinks();
  const { notes: stickyNotes } = useStickiesStore();
  const recentStickies = React.useMemo(
    () => stickyNotes.filter((n) => n.trashedAt === null).slice(0, 4),
    [stickyNotes],
  );

  // Screenshot options
  const [screenshotAction, setScreenshotAction] = React.useState<ScreenshotAction>(
    CAPTURE_DEFAULTS.screenshotAction,
  );

  const [busy, setBusy] = React.useState<string | null>(null);
  const [receipt, setReceipt] = React.useState<{ ok: boolean; text: string } | null>(null);

  const refreshActiveTab = React.useCallback(() => {
    void chrome.tabs
      .query({ active: true, lastFocusedWindow: true })
      .then(([active]) => {
        if (active?.url && /^https?:\/\//i.test(active.url)) {
          setTab({ title: active.title || active.url, url: active.url });
        } else {
          setTab(null);
        }
      })
      .catch(() => {});
  }, []);

  React.useEffect(() => {
    void getCaptureSettings().then((s) => setScreenshotAction(s.screenshotAction));
    refreshActiveTab();
    if (popup) {
      void chrome.windows.getCurrent().then((w) => setWindowId(w.id)).catch(() => {});
    }

    const onStorage: Parameters<typeof chrome.storage.onChanged.addListener>[0] = (changes, area) => {
      if (area !== "local") return;
      if ("tabsplus.capture.screenshotAction" in changes) {
        void getCaptureSettings().then((s) => setScreenshotAction(s.screenshotAction));
      }
    };
    const onTabActivated = () => refreshActiveTab();
    const onTabUpdated: Parameters<typeof chrome.tabs.onUpdated.addListener>[0] = (_id, info, updated) => {
      if (updated.active && (info.url || info.title || info.status === "complete")) refreshActiveTab();
    };
    chrome.storage.onChanged.addListener(onStorage);
    chrome.tabs.onActivated.addListener(onTabActivated);
    chrome.tabs.onUpdated.addListener(onTabUpdated);
    return () => {
      chrome.storage.onChanged.removeListener(onStorage);
      chrome.tabs.onActivated.removeListener(onTabActivated);
      chrome.tabs.onUpdated.removeListener(onTabUpdated);
    };
  }, [popup, refreshActiveTab]);

  const run = async (key: string, fn: () => Promise<string | null>) => {
    setBusy(key);
    setReceipt(null);
    try {
      const msg = await fn();
      if (msg) setReceipt({ ok: true, text: msg });
    } catch (cause) {
      setReceipt({
        ok: false,
        text: cause instanceof Error ? cause.message : "Could not complete this action.",
      });
    } finally {
      setBusy(null);
    }
  };

  const handleSaveLink = async (submission: SaveLinkSubmission) => {
    await run("save", async () => {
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
      const dest = catName ? `"${catName}"` : "Quick Links";
      return res.status === "updated-duplicate"
        ? `Updated link in ${dest}.`
        : `Saved "${res.link.title}" to ${dest}.`;
    });
  };

  const ensureCapturePermission = async () => {
    if (popup) return; // Toolbar popup click automatically grants activeTab.
    if (!tab?.url) {
      throw new Error("Open a regular web page first.");
    }
    const granted = await ensureOriginsPermission([tab.url]);
    if (!granted) {
      throw new Error(
        "Allow access to this site to capture from the Side Panel, or use the toolbar popup.",
      );
    }
  };

  const takeShot = (mode: "visible" | "area" | "full") => {
    void run(mode, async () => {
      await ensureCapturePermission();
      const closesForSelection = popup && mode === "area";
      const capture = send("capture.screenshot", {
        mode,
        action: screenshotAction,
        preview: mode === "area",
      });
      if (closesForSelection) {
        void capture.catch(() => {});
        window.close();
        return null;
      }
      const r = await capture;
      if (r?.cancelled) return "Screenshot cancelled.";
      if (r?.preview) return "Screenshot ready.";
      if (r?.openedInCanvas) {
        if (popup) window.close();
        return "Opened screenshot in TabsPlus Canvas.";
      }
      if (r.action === "clipboard" || r.action === "folder") {
        const blob = await (await fetch(r.dataUrl)).blob();
        if (r.action === "clipboard") {
          await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
          return "Screenshot copied to clipboard.";
        }
        downloadFile(blob, r.name);
        return "Screenshot saved to folder.";
      }
      return "Screenshot captured.";
    });
  };

  const hostLabel = (() => {
    if (!tab) return "";
    try {
      return new URL(tab.url).hostname.replace(/^www\./, "");
    } catch {
      return tab.url;
    }
  })();

  return (
    <main className="panel-root">
      <header className="panel-header">
        <span className="panel-brand">
          <BrandMark size={22} />
          <span>TabsPlus</span>
        </span>
        <div className="panel-header-actions">
          {popup && windowId !== undefined && (
            <button
              type="button"
              className="p-btn ghost"
              title="Open in side panel"
              onClick={() => {
                void chrome.sidePanel.open({ windowId }).then(() => window.close());
              }}
            >
              Sidebar
            </button>
          )}
          <a
            className="p-btn ghost settings-icon"
            href="newtab.html#settings"
            target="_blank"
            rel="noreferrer"
            aria-label="Extension settings"
            title="Extension settings"
          >
            <SettingsIcon />
          </a>
        </div>
      </header>

      {/* Save Link to Quick Links */}
      <section className="card" aria-label="Save to Quick Links">
        <div className="card-title-row">
          <h2 className="card-title">Save to Quick Links</h2>
          <div className="mac-segmented" role="group" aria-label="Link source">
            {([
              ["page", "This tab"],
              ["custom", "Custom URL"],
            ] as const).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={saveMode === id}
                onClick={() => setSaveMode(id)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {saveMode === "page" && !tab ? (
          <p style={{ margin: 0, fontSize: 12, color: "var(--fg-muted)" }}>
            Open a web page to save it, or switch to Custom URL above.
          </p>
        ) : (
          <>
            {saveMode === "page" && tab && (
              <div className="current-page">
                <strong>{tab.title}</strong>
                <small>{hostLabel}</small>
              </div>
            )}
            <SaveLinkForm
              key={saveMode === "page" ? tab?.url || "page" : "custom"}
              initialTitle={saveMode === "page" ? tab?.title || "" : ""}
              initialUrl={saveMode === "page" ? tab?.url || "" : ""}
              categories={categories}
              existingLinks={links}
              submitLabel={saveMode === "page" ? "Save page to Quick Links" : "Save link to Quick Links"}
              autoFocusField={saveMode === "custom" ? "url" : "none"}
              busy={busy === "save"}
              onSubmit={handleSaveLink}
            />
          </>
        )}
      </section>

      {/* Screenshots & Canvas */}
      <section className="card" aria-label="Screenshots and Canvas">
        <div className="card-title-row">
          <h2 className="card-title">Screenshots &amp; Canvas</h2>
        </div>

        <div className="shot-grid" role="group" aria-label="Screenshot modes">
          <button
            type="button"
            className="p-btn shot-btn"
            disabled={!!busy}
            onClick={() => takeShot("visible")}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
              <rect x="3" y="4" width="18" height="16" rx="2" />
            </svg>
            Visible area
          </button>
          <button
            type="button"
            className="p-btn shot-btn"
            disabled={!!busy}
            onClick={() => takeShot("area")}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeDasharray="3 2">
              <rect x="4" y="5" width="16" height="14" rx="2" />
            </svg>
            Choose area
          </button>
          <button
            type="button"
            className="p-btn shot-btn"
            disabled={!!busy}
            onClick={() =>
              void run("container", async () => {
                await ensureCapturePermission();
                await send("capture.pickContainer");
                if (popup) window.close();
                return "Click a page element, then select Capture container.";
              })
            }
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
              <rect x="3" y="4" width="18" height="16" rx="2" />
              <rect x="7" y="8" width="10" height="8" rx="1" />
            </svg>
            Container
          </button>
          <button
            type="button"
            className="p-btn shot-btn"
            disabled={!!busy}
            onClick={() => takeShot("full")}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
              <rect x="5" y="2" width="14" height="20" rx="2" />
              <path d="M9 7h6M9 12h6M9 17h4" />
            </svg>
            Full page
          </button>
        </div>

        <label className="inline-row">
          <span>After screenshot</span>
          <select
            className="p-select"
            value={screenshotAction}
            onChange={(e) => {
              const next = e.target.value as ScreenshotAction;
              setScreenshotAction(next);
              void saveCaptureSettings({ screenshotAction: next });
            }}
          >
            {Object.entries(SCREENSHOT_ACTIONS).map(([action, label]) => (
              <option key={action} value={action}>
                {label}
              </option>
            ))}
          </select>
        </label>

        <a className="p-btn primary full-btn" href="canvas.html" target="_blank" rel="noreferrer">
          Open Canvas Editor
        </a>
        <button
          type="button"
          className="p-btn ghost full-btn"
          disabled={!!busy}
          onClick={() =>
            void run("images", async () => {
              await ensureCapturePermission();
              const res = await send("capture.pageImages");
              if (popup) window.close();
              return `Found ${res.count} image${res.count === 1 ? "" : "s"} on this page.`;
            })
          }
        >
          Find images on this page
        </button>
        <a className="p-btn ghost full-btn" href="display.html" target="_blank" rel="noreferrer">
          Screen &amp; tab capture
        </a>
      </section>

      {/* Stickies Quick Access */}
      <section className="card" aria-label="Stickies">
        <div className="card-title-row">
          <h2 className="card-title">Stickies</h2>
          <button
            type="button"
            className="p-btn primary"
            disabled={!!busy}
            onClick={() =>
              void run("new-sticky", async () => {
                const created = await createNewSticky();
                await openStickyPopout(created.id);
                if (popup) window.close();
                return "Opened floating Sticky.";
              })
            }
          >
            + New Sticky
          </button>
        </div>

        {recentStickies.length > 0 ? (
          <div className="st-panel-list">
            {recentStickies.map((note) => {
              const theme = getStickyTheme(note.theme);
              return (
                <div className="st-panel-item" key={note.id}>
                  <span className="st-panel-dot" style={{ background: theme.swatch }} aria-hidden="true" />
                  <div className="st-panel-meta">
                    <strong>{getStickyDisplayTitle(note)}</strong>
                    {note.plainText && <small>{note.plainText.split("\n")[0]}</small>}
                  </div>
                  <button
                    type="button"
                    className="p-btn ghost"
                    title="Pop out floating sticky"
                    onClick={() => {
                      void openStickyPopout(note.id).then(() => {
                        if (popup) window.close();
                      });
                    }}
                  >
                    Pop out
                  </button>
                </div>
              );
            })}
          </div>
        ) : (
          <p style={{ margin: 0, fontSize: 12, color: "var(--fg-muted)" }}>
            Create rich floating Sticky notes that stay synced across TabsPlus.
          </p>
        )}

        <a className="p-btn ghost full-btn" href="newtab.html#stickies" target="_blank" rel="noreferrer">
          Open all Stickies
        </a>
      </section>

      <WranglerPanelCard />

      {receipt && (
        <p role={receipt.ok ? "status" : "alert"} className={`receipt ${receipt.ok ? "ok" : "error"}`}>
          {receipt.text}
        </p>
      )}

      <footer className="panel-footer">
        <a href="newtab.html" target="_blank" rel="noreferrer">New Tab</a>
        <a href="newtab.html#stickies" target="_blank" rel="noreferrer">Stickies</a>
        <a href="canvas.html" target="_blank" rel="noreferrer">Canvas</a>
        <a href="privacy.html" target="_blank" rel="noreferrer">Privacy</a>
      </footer>
    </main>
  );
}

followTheme();
createRoot(document.getElementById("root")!).render(<Panel />);
