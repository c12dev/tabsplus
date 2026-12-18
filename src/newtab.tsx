import * as React from "react";
import { createRoot } from "react-dom/client";
import { SettingsIcon } from "./SettingsIcon";
import { DEFAULT_DASHBOARD, greeting, normalizeDashboard } from "./dashboard.js";
import { downloadFile } from "./utils";
import { TabsDrawer, type TabsDrawerView } from "./tab-tools";
import {
  getCaptureSettings,
  saveCaptureSettings,
  SCREENSHOT_ACTIONS,
  type CaptureSettings,
  type ScreenshotAction,
} from "./capture-settings";
import {
  applyTheme,
  followTheme,
  PALETTES,
  type AppearancePrefs,
  type PaletteId,
  type ThemeMode,
} from "./theme";
import { BrandWordmark } from "./BrandMark";
import { clearCustomWallpaper, loadCustomWallpaper, saveCustomWallpaper } from "./wallpaper-store";
import { WallpaperUrlPicker } from "./wallpaper-url-picker";
import type { UrlWallpaper } from "./wallpaper-url.js";
import { useWranglerSnapshot } from "./tab-wrangler-client";
import { fetchWeather, getCachedWeather, type WeatherReading } from "./weather";
import { QuickLinksSection } from "./QuickLinksSection";
import type { QuickLink, QuickLinkCategory } from "./quick-links.js";
import { StickiesSection } from "./stickies/StickiesSection";
import { useStickiesStore } from "./stickies/stickies-store";
import "./rich-text/fonts.css";
import "./rich-text/rich-text.css";
import "./stickies/stickies.css";
import "./newtab.css";

type WallpaperId = "adaptive" | "dusk" | "dawn" | "ink" | "aurora" | "sierra" | "solid" | "custom" | "url";
type SearchTarget = "web" | "google" | "google-ai";

type Dashboard = {
  version: 3;
  appearance: AppearancePrefs;
  wallpaper: WallpaperId;
  urlWallpapers: UrlWallpaper[];
  activeUrlWallpaperId: string | null;
  showWeather: boolean;
  zipCode: string;
  temperature: "f" | "c";
  clockFormat: "12h" | "24h";
  modules: { clock: boolean; links: boolean; stickies: boolean; tabs: boolean };
  links: QuickLink[];
  categories: QuickLinkCategory[];
  searchTarget: SearchTarget;
};

const WALLPAPER_META: { id: WallpaperId; label: string; preview: string; polarity: "theme" | "dark" | "light" }[] = [
  { id: "adaptive", label: "Adaptive", preview: "linear-gradient(155deg, var(--page) 35%, var(--accent-soft) 72%, var(--surface-sunken) 100%)", polarity: "theme" },
  { id: "dusk", label: "Dusk", preview: "linear-gradient(180deg, #0a2540 0%, #315da8 58%, #7567d8 100%)", polarity: "dark" },
  { id: "dawn", label: "Dawn", preview: "linear-gradient(180deg, #dfe8f6 0%, #a9bfe6 60%, #b8b0f0 100%)", polarity: "light" },
  { id: "ink", label: "Ink", preview: "linear-gradient(180deg, #0b111a 0%, #18253a 60%, #2b3c5e 100%)", polarity: "dark" },
  { id: "aurora", label: "Aurora", preview: "linear-gradient(160deg, #081826 0%, #134e5e 52%, #52489c 100%)", polarity: "dark" },
  { id: "sierra", label: "Sierra", preview: "linear-gradient(170deg, #1b2838 0%, #3d5a80 48%, #c97b63 100%)", polarity: "dark" },
  { id: "solid", label: "Solid", preview: "var(--page)", polarity: "theme" },
  { id: "custom", label: "Custom", preview: "linear-gradient(135deg, var(--surface-sunken), var(--surface-active))", polarity: "dark" },
];

function useDashboard(): [Dashboard, (next: Dashboard) => void] {
  const [d, setD] = React.useState<Dashboard>(() => normalizeDashboard(DEFAULT_DASHBOARD) as Dashboard);

  React.useEffect(() => {
    const apply = (raw: unknown) => {
      const loaded = normalizeDashboard(raw) as Dashboard;
      setD(loaded);
      applyTheme(loaded.appearance);
    };
    if (globalThis.chrome?.storage?.local) {
      void chrome.storage.local.get("dashboard").then((value) => apply(value.dashboard));
      const listener: Parameters<typeof chrome.storage.onChanged.addListener>[0] = (changes, area) => {
        if (area === "local" && changes.dashboard) apply(changes.dashboard.newValue);
      };
      chrome.storage.onChanged.addListener(listener);
      return () => chrome.storage.onChanged.removeListener(listener);
    }
  }, []);

  const save = React.useCallback((next: Dashboard) => {
    setD(next);
    applyTheme(next.appearance);
    if (globalThis.chrome?.storage?.local) {
      void chrome.storage.local.set({ dashboard: next });
    }
  }, []);

  return [d, save];
}

function Wallpaper({
  wallpaper,
  customUrl,
  urlWallpaper,
}: {
  wallpaper: WallpaperId;
  customUrl: string | null;
  urlWallpaper: UrlWallpaper | null;
}) {
  if (wallpaper === "solid") return null;
  if (wallpaper === "url" && urlWallpaper) {
    return (
      <>
        <img className="wall" src={urlWallpaper.imageUrl} alt="" referrerPolicy="no-referrer" />
        <div className="wall-scrim" aria-hidden />
        {(urlWallpaper.author || urlWallpaper.site) && (
          <span className="photo-credit">
            {urlWallpaper.sourceUrl ? (
              <a href={urlWallpaper.sourceUrl} target="_blank" rel="noreferrer">
                {urlWallpaper.author || urlWallpaper.title || urlWallpaper.site}
              </a>
            ) : (
              urlWallpaper.author || urlWallpaper.title || urlWallpaper.site
            )}
            {urlWallpaper.site && urlWallpaper.author ? ` · ${urlWallpaper.site}` : ""}
          </span>
        )}
      </>
    );
  }
  if (wallpaper === "custom" && customUrl) {
    return (
      <>
        <div className="wall" style={{ backgroundImage: `url(${customUrl})` }} aria-hidden />
        <div className="wall-scrim" aria-hidden />
      </>
    );
  }
  if (wallpaper === "adaptive") {
    return (
      <svg className="wall" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" aria-hidden>
        <rect width="1440" height="900" fill="var(--page)" />
        <circle cx="1140" cy="180" r="240" fill="var(--primary)" opacity="0.07" />
        <circle cx="280" cy="760" r="300" fill="var(--accent-purple)" opacity="0.08" />
        <path d="M0 620 C 280 560, 520 680, 840 610 S 1220 530, 1440 590 L1440 900 L0 900Z" fill="var(--primary)" opacity="0.08" />
        <path d="M0 720 C 320 670, 580 770, 900 715 S 1260 660, 1440 710 L1440 900 L0 900Z" fill="var(--accent-purple)" opacity="0.11" />
        <path d="M0 810 C 360 775, 640 850, 960 805 S 1300 780, 1440 810 L1440 900 L0 900Z" fill="var(--primary)" opacity="0.12" />
      </svg>
    );
  }
  const palettes: Record<string, string[]> = {
    dusk: ["#0a2540", "#1e3f73", "#315da8", "#7567d8", "#5a4dbf"],
    dawn: ["#dfe8f6", "#c9d7ee", "#a9bfe6", "#b8b0f0", "#9c92ea"],
    ink: ["#0b111a", "#121c2a", "#18253a", "#22314d", "#2b3c5e"],
    aurora: ["#071622", "#0f3443", "#1b5e6b", "#3a508f", "#52489c"],
    sierra: ["#162230", "#273f5b", "#3d5a80", "#8e5d6b", "#b8705e"],
  };
  const p = palettes[wallpaper] ?? palettes.dusk;
  return (
    <svg className="wall" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" aria-hidden>
      <rect width="1440" height="900" fill={p[0]} />
      <circle cx="1120" cy="210" r="120" fill="#cfd9f8" opacity=".08" />
      <circle cx="1120" cy="210" r="64" fill="#cfd9f8" opacity=".14" />
      <path d="M0 560 C 220 500, 380 610, 620 560 S 1040 470, 1440 540 L1440 900 L0 900Z" fill={p[1]} />
      <path d="M0 640 C 260 590, 460 700, 760 640 S 1180 580, 1440 630 L1440 900 L0 900Z" fill={p[2]} opacity=".85" />
      <path d="M0 720 C 300 680, 520 780, 820 730 S 1240 680, 1440 720 L1440 900 L0 900Z" fill={p[3]} opacity=".9" />
      <path d="M0 800 C 320 770, 600 850, 900 810 S 1300 780, 1440 800 L1440 900 L0 900Z" fill={p[4]} />
      <path d="M80 742 C 340 700, 560 790, 860 745 S 1260 700, 1400 726" fill="none" stroke="#cfd9f8" strokeWidth="1.5" opacity=".4" />
    </svg>
  );
}

function Clock({ format }: { format: "12h" | "24h" }) {
  const [now, setNow] = React.useState(new Date());
  React.useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 10_000);
    return () => clearInterval(t);
  }, []);
  return (
    <>
      <div className="clock">
        {now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", hour12: format === "12h" })}
      </div>
      <div className="hello">
        {greeting(now.getHours())} · {now.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" })}
      </div>
    </>
  );
}

function WeatherChip({
  zipCode,
  temperature,
  onOpenSettings,
}: {
  zipCode: string;
  temperature: "f" | "c";
  onOpenSettings: () => void;
}) {
  const [reading, setReading] = React.useState<WeatherReading | null>(null);

  React.useEffect(() => {
    if (!zipCode.trim()) {
      setReading(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      const cached = await getCachedWeather(zipCode, temperature);
      if (cached && !cancelled) {
        setReading(cached);
        return;
      }
      try {
        const fresh = await fetchWeather(zipCode, temperature);
        if (!cancelled) setReading(fresh);
      } catch {
        // Keep last good reading or stay subtle when offline
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [zipCode, temperature]);

  if (!zipCode.trim()) {
    return (
      <button className="chip" onClick={onOpenSettings} title="Set your ZIP code for weather">
        Set ZIP for weather
      </button>
    );
  }
  if (!reading) return null;
  const cityShort = reading.place.split(",")[0];
  return (
    <button
      className="chip"
      onClick={onOpenSettings}
      title={`${reading.place} — ${reading.condition}${reading.high !== undefined ? ` (H: ${reading.high}° L: ${reading.low}°)` : ""}`}
    >
      <span>
        {reading.temp}°{reading.unit.toUpperCase()} · {reading.condition}
      </span>
      <span className="chip-muted">{cityShort}</span>
    </button>
  );
}

function Search({ d, save }: { d: Dashboard; save: (n: Dashboard) => void }) {
  const [q, setQ] = React.useState("");
  const input = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    const focusSearch = (event: KeyboardEvent) => {
      if (
        event.key === "/" &&
        !(event.target instanceof HTMLElement && event.target.closest("input, textarea, select, [contenteditable]"))
      ) {
        event.preventDefault();
        input.current?.focus();
      }
    };
    addEventListener("keydown", focusSearch);
    return () => removeEventListener("keydown", focusSearch);
  }, []);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const query = q.trim();
    if (!query) return;
    if (d.searchTarget === "web" && typeof globalThis.chrome?.search?.query === "function") {
      void chrome.search.query({ text: query, disposition: "CURRENT_TAB" });
    } else {
      const params = new URLSearchParams({ q: query });
      if (d.searchTarget === "google-ai") params.set("udm", "50");
      location.href = `https://www.google.com/search?${params}`;
    }
  };

  const placeholder =
    d.searchTarget === "google-ai"
      ? "Ask Google AI…"
      : d.searchTarget === "google"
        ? "Search Google…"
        : "Search the web…";

  return (
    <form className="search" role="search" onSubmit={submit}>
      <span className="search-icon" aria-hidden="true">
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
      </span>
      <input
        ref={input}
        autoFocus
        value={q}
        onChange={(e) => setQ(e.target.value)}
        aria-label="Search"
        placeholder={placeholder}
      />
      <div className="search-engines" role="group" aria-label="Search engine">
        {([
          ["web", "Web"],
          ["google", "Google"],
          ["google-ai", "AI"],
        ] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={d.searchTarget === id}
            onClick={() => save({ ...d, searchTarget: id })}
          >
            {label}
          </button>
        ))}
      </div>
    </form>
  );
}

function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <label className="mac-switch">
      <input
        type="checkbox"
        aria-label={label}
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="mac-switch-track" aria-hidden="true" />
    </label>
  );
}

function Settings({
  d,
  save,
  hasCustomWallpaper,
  onUploadWallpaper,
  onClearWallpaper,
  onClose,
}: {
  d: Dashboard;
  save: (n: Dashboard) => void;
  hasCustomWallpaper: boolean;
  onUploadWallpaper: (file: File) => Promise<void>;
  onClearWallpaper: () => Promise<void>;
  onClose: () => void;
}) {
  const fileRef = React.useRef<HTMLInputElement>(null);
  const importRef = React.useRef<HTMLInputElement>(null);
  const [capture, setCapture] = React.useState<CaptureSettings | null>(null);
  const [zipDraft, setZipDraft] = React.useState(d.zipCode);
  const [wxStatus, setWxStatus] = React.useState<{ ok: boolean; text: string } | null>(null);
  const [wxBusy, setWxBusy] = React.useState(false);
  const [message, setMessage] = React.useState<{ ok: boolean; text: string } | null>(null);

  React.useEffect(() => {
    void getCaptureSettings().then(setCapture);
  }, []);

  React.useEffect(() => {
    setZipDraft(d.zipCode);
  }, [d.zipCode]);

  const updateCapture = (patch: Partial<CaptureSettings>) => {
    setCapture((prev) => (prev ? { ...prev, ...patch } : prev));
    void saveCaptureSettings(patch);
  };

  const applyWeatherZip = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const cleaned = zipDraft.trim();
    if (!cleaned) {
      save({ ...d, zipCode: "" });
      setWxStatus({ ok: true, text: "Location cleared." });
      return;
    }
    setWxBusy(true);
    setWxStatus(null);
    try {
      const reading = await fetchWeather(cleaned, d.temperature, true);
      save({ ...d, zipCode: cleaned });
      setWxStatus({
        ok: true,
        text: `${reading.place} · ${reading.temp}°${reading.unit.toUpperCase()} (${reading.condition})`,
      });
    } catch (cause) {
      setWxStatus({ ok: false, text: cause instanceof Error ? cause.message : "Could not look up that ZIP code." });
    } finally {
      setWxBusy(false);
    }
  };

  const setAppearance = (patch: Partial<AppearancePrefs>) => {
    save({ ...d, appearance: { ...d.appearance, ...patch } });
  };

  return (
    <>
      <div className="drawer-backdrop" onClick={onClose} />
      <aside className="drawer" aria-label="New tab settings">
        <div className="drawer-header">
          <strong>Settings</strong>
          <button className="p-btn primary" onClick={onClose}>
            Done
          </button>
        </div>

        <div className="drawer-body">
          {/* Appearance */}
          <div className="mac-group-heading">Appearance</div>
          <div className="mac-group">
            <div className="mac-row">
              <div className="mac-row-label">
                <strong>Mode</strong>
              </div>
              <div className="mac-segmented" role="group" aria-label="Appearance mode">
                {([
                  ["system", "System"],
                  ["light", "Light"],
                  ["dark", "Dark"],
                ] as [ThemeMode, string][]).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={d.appearance.mode === id}
                    onClick={() => setAppearance({ mode: id })}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="mac-row mac-row-stack">
              <div className="mac-row-label">
                <strong>Theme</strong>
              </div>
              <div className="swatch-grid" role="group" aria-label="Color theme">
                {PALETTES.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className="swatch-btn"
                    aria-pressed={d.appearance.palette === p.id}
                    onClick={() => setAppearance({ palette: p.id as PaletteId })}
                  >
                    <span className="swatch-circle">
                      <span className="swatch-half" style={{ background: p.lightSwatch }} />
                      <span className="swatch-half" style={{ background: p.darkSwatch }} />
                      <span className="swatch-dot" style={{ background: p.accent }} />
                    </span>
                    <span>{p.name.split(" ")[0]}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Wallpaper */}
          <div className="mac-group-heading">Wallpaper</div>
          <div className="mac-group">
            <div className="mac-row mac-row-stack">
              <div className="wall-grid" role="group" aria-label="Wallpaper style">
                {WALLPAPER_META.map((w) => {
                  const disabled = w.id === "custom" && !hasCustomWallpaper;
                  return (
                    <button
                      key={w.id}
                      type="button"
                      className="wall-option"
                      disabled={disabled}
                      aria-pressed={d.wallpaper === w.id}
                      onClick={() => save({ ...d, wallpaper: w.id })}
                    >
                      <span className="wall-thumb" style={{ background: w.preview }} />
                      <span>{w.label}</span>
                    </button>
                  );
                })}
              </div>
              <div className="row" style={{ marginTop: 2 }}>
                <button type="button" className="p-btn" onClick={() => fileRef.current?.click()}>
                  Upload image…
                </button>
                {hasCustomWallpaper && (
                  <button
                    type="button"
                    className="p-btn ghost danger"
                    onClick={() => void onClearWallpaper()}
                  >
                    Remove custom
                  </button>
                )}
              </div>
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                hidden
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  void onUploadWallpaper(file).catch((cause) =>
                    setMessage({ ok: false, text: cause instanceof Error ? cause.message : "Could not save wallpaper." }),
                  );
                }}
              />
            </div>
            <div className="mac-row mac-row-stack">
              <WallpaperUrlPicker
                wallpapers={d.urlWallpapers}
                activeId={d.activeUrlWallpaperId}
                isUrlMode={d.wallpaper === "url"}
                onSelect={(id) => save({ ...d, activeUrlWallpaperId: id, wallpaper: "url" })}
                onAdd={(entry) => {
                  const nextList = [entry, ...d.urlWallpapers.filter((item) => item.imageUrl !== entry.imageUrl)].slice(0, 24);
                  save({
                    ...d,
                    urlWallpapers: nextList,
                    activeUrlWallpaperId: entry.id,
                    wallpaper: "url",
                  });
                }}
                onRemove={(id) => {
                  const nextList = d.urlWallpapers.filter((item) => item.id !== id);
                  const nextActive = d.activeUrlWallpaperId === id ? nextList[0]?.id || null : d.activeUrlWallpaperId;
                  save({
                    ...d,
                    urlWallpapers: nextList,
                    activeUrlWallpaperId: nextActive,
                    wallpaper: d.wallpaper === "url" && !nextActive ? "adaptive" : d.wallpaper,
                  });
                }}
              />
            </div>
          </div>

          {/* New Tab modules */}
          <div className="mac-group-heading">New Tab</div>
          <div className="mac-group">
            <div className="mac-row">
              <div className="mac-row-label">
                <strong>Clock &amp; greeting</strong>
              </div>
              <Toggle
                label="Clock and greeting"
                checked={d.modules.clock}
                onChange={(checked) => save({ ...d, modules: { ...d.modules, clock: checked } })}
              />
            </div>
            {d.modules.clock && (
              <div className="mac-row">
                <div className="mac-row-label">
                  <strong>Time format</strong>
                </div>
                <div className="mac-segmented" role="group" aria-label="Time format">
                  {([
                    ["12h", "12-hour"],
                    ["24h", "24-hour"],
                  ] as const).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={d.clockFormat === id}
                      onClick={() => save({ ...d, clockFormat: id })}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="mac-row">
              <div className="mac-row-label">
                <strong>Quick links</strong>
              </div>
              <Toggle
                label="Quick links"
                checked={d.modules.links}
                onChange={(checked) => save({ ...d, modules: { ...d.modules, links: checked } })}
              />
            </div>
            <div className="mac-row">
              <div className="mac-row-label">
                <strong>Stickies</strong>
              </div>
              <Toggle
                label="Stickies"
                checked={d.modules.stickies}
                onChange={(checked) => save({ ...d, modules: { ...d.modules, stickies: checked } })}
              />
            </div>
            <div className="mac-row">
              <div className="mac-row-label">
                <strong>Open tabs button</strong>
              </div>
              <Toggle
                label="Open tabs"
                checked={d.modules.tabs}
                onChange={(checked) => save({ ...d, modules: { ...d.modules, tabs: checked } })}
              />
            </div>
          </div>

          {/* Weather */}
          <div className="mac-group-heading">Weather</div>
          <div className="mac-group">
            <div className="mac-row">
              <div className="mac-row-label">
                <strong>Show weather</strong>
              </div>
              <Toggle
                label="Show weather"
                checked={d.showWeather}
                onChange={(checked) => save({ ...d, showWeather: checked })}
              />
            </div>
            {d.showWeather && (
              <>
                <form className="mac-row mac-row-stack" onSubmit={(e) => void applyWeatherZip(e)}>
                  <div className="mac-row-label">
                    <strong>ZIP code</strong>
                    <small>Sent to Open-Meteo to fetch local weather.</small>
                  </div>
                  <div className="row-nowrap">
                    <input
                      className="p-input"
                      aria-label="ZIP code"
                      placeholder="e.g. 80453"
                      value={zipDraft}
                      maxLength={40}
                      onChange={(e) => setZipDraft(e.target.value)}
                    />
                    <button type="submit" className="p-btn primary" disabled={wxBusy}>
                      {wxBusy ? "Checking…" : "Update"}
                    </button>
                  </div>
                  {wxStatus && (
                    <span className={`drawer-status ${wxStatus.ok ? "ok" : "error"}`} style={{ margin: 0 }}>
                      {wxStatus.text}
                    </span>
                  )}
                </form>
                <div className="mac-row">
                  <div className="mac-row-label">
                    <strong>Temperature</strong>
                  </div>
                  <div className="mac-segmented" role="group" aria-label="Temperature unit">
                    {([
                      ["f", "°F"],
                      ["c", "°C"],
                    ] as const).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        aria-pressed={d.temperature === id}
                        onClick={() => save({ ...d, temperature: id })}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Screenshots & Capture */}
          {capture && (
            <>
              <div className="mac-group-heading">Screenshots &amp; Capture</div>
              <div className="mac-group">
                <div className="mac-row">
                  <div className="mac-row-label">
                    <strong>After screenshot</strong>
                  </div>
                  <select
                    className="p-select"
                    aria-label="After screenshot"
                    value={capture.screenshotAction}
                    onChange={(e) => updateCapture({ screenshotAction: e.target.value as ScreenshotAction })}
                  >
                    {Object.entries(SCREENSHOT_ACTIONS).map(([action, label]) => (
                      <option key={action} value={action}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="mac-row">
                  <div className="mac-row-label">
                    <strong>Hide scrollbars in full page</strong>
                  </div>
                  <Toggle
                    label="Hide scrollbars"
                    checked={capture.hideScrollbars}
                    onChange={(checked) => updateCapture({ hideScrollbars: checked })}
                  />
                </div>
                <div className="mac-row">
                  <div className="mac-row-label">
                    <strong>Hide sticky headers after first slice</strong>
                  </div>
                  <Toggle
                    label="Hide sticky headers"
                    checked={capture.hideFixedAfterFirst}
                    onChange={(checked) => updateCapture({ hideFixedAfterFirst: checked })}
                  />
                </div>
                <div className="mac-row">
                  <div className="mac-row-label">
                    <strong>Capture delay</strong>
                  </div>
                  <div className="mac-segmented" role="group" aria-label="Capture delay">
                    {[
                      [0, "None"],
                      [1000, "1s"],
                      [3000, "3s"],
                    ].map(([ms, label]) => (
                      <button
                        key={ms}
                        type="button"
                        aria-pressed={capture.captureDelayMs === ms}
                        onClick={() => updateCapture({ captureDelayMs: ms as number })}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="mac-row">
                  <div className="mac-row-label">
                    <strong>Include shared audio</strong>
                  </div>
                  <Toggle
                    label="Include shared audio"
                    checked={capture.recordAudio}
                    onChange={(checked) => updateCapture({ recordAudio: checked })}
                  />
                </div>
                <div className="mac-row">
                  <div className="mac-row-label">
                    <strong>Screen recording limit</strong>
                  </div>
                  <select
                    className="p-select"
                    aria-label="Screen recording limit"
                    value={capture.recordMaxMinutes}
                    onChange={(e) => updateCapture({ recordMaxMinutes: Number(e.target.value) })}
                  >
                    {Array.from({ length: 30 }, (_, index) => index + 1).map((minutes) => (
                      <option key={minutes} value={minutes}>
                        {minutes} min
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </>
          )}

          {/* Backup */}
          <div className="mac-group-heading">Backup</div>
          <div className="mac-group">
            <div className="mac-row">
              <div className="mac-row-label">
                <strong>New tab settings &amp; Quick Links</strong>
              </div>
              <div className="row">
                <button
                  type="button"
                  className="p-btn"
                  onClick={() =>
                    downloadFile(
                      new Blob([JSON.stringify(d, null, 2)], { type: "application/json" }),
                      "tabsplus-new-tab.json",
                    )
                  }
                >
                  Export
                </button>
                <button type="button" className="p-btn" onClick={() => importRef.current?.click()}>
                  Import…
                </button>
              </div>
              <input
                ref={importRef}
                type="file"
                accept="application/json"
                hidden
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  if (file.size > 4 * 1024 * 1024) {
                    setMessage({ ok: false, text: "Choose a settings file under 4 MB." });
                    return;
                  }
                  void file
                    .text()
                    .then((text) => {
                      const parsed = JSON.parse(text);
                      if (!parsed || typeof parsed !== "object" || ![1, 2, 3].includes(parsed.version)) {
                        throw new Error("Invalid backup");
                      }
                      save(normalizeDashboard(parsed) as Dashboard);
                      setMessage({ ok: true, text: "Settings imported." });
                    })
                    .catch(() => setMessage({ ok: false, text: "That file is not a TabsPlus settings backup." }));
                }}
              />
            </div>
          </div>

          {message && (
            <p role="status" className={`drawer-status ${message.ok ? "ok" : "error"}`}>
              {message.text}
            </p>
          )}
        </div>
      </aside>
    </>
  );
}

function initialDrawerFromHash(hash: string): { drawer: "tabs" | "settings" | null; tabView: TabsDrawerView } {
  if (hash === "#settings") return { drawer: "settings", tabView: "open" };
  if (hash === "#corral") return { drawer: "tabs", tabView: "corral" };
  if (hash === "#wrangler") return { drawer: "tabs", tabView: "wrangler" };
  if (hash === "#tabs") return { drawer: "tabs", tabView: "open" };
  return { drawer: null, tabView: "open" };
}

function NewTab() {
  const [d, save] = useDashboard();
  const initial = React.useMemo(() => initialDrawerFromHash(location.hash), []);
  const [drawer, setDrawer] = React.useState<"tabs" | "settings" | null>(initial.drawer);
  const [tabView, setTabView] = React.useState<TabsDrawerView>(initial.tabView);
  const [tabCount, setTabCount] = React.useState(0);
  const [customUrl, setCustomUrl] = React.useState<string | null>(null);
  const [wrangler] = useWranglerSnapshot();
  const { notes: stickyNotes } = useStickiesStore();
  const activeStickyCount = React.useMemo(
    () => stickyNotes.filter((n) => n.trashedAt === null).length,
    [stickyNotes],
  );

  React.useEffect(() => {
    const onHash = () => {
      const next = initialDrawerFromHash(location.hash);
      if (next.drawer) {
        setDrawer(next.drawer);
        setTabView(next.tabView);
      }
    };
    addEventListener("hashchange", onHash);
    return () => removeEventListener("hashchange", onHash);
  }, []);

  React.useEffect(() => {
    if (!d.modules.tabs || typeof globalThis.chrome?.tabs?.query !== "function") return;
    const load = () => void chrome.tabs.query({}).then((t) => setTabCount(t.length));
    load();
    chrome.tabs.onCreated.addListener(load);
    chrome.tabs.onRemoved.addListener(load);
    return () => {
      chrome.tabs.onCreated.removeListener(load);
      chrome.tabs.onRemoved.removeListener(load);
    };
  }, [drawer, d.modules.tabs]);

  React.useEffect(() => {
    let activeUrl = "";
    let cancelled = false;
    void loadCustomWallpaper()
      .then((blob) => {
        if (cancelled || !blob) return;
        activeUrl = URL.createObjectURL(blob);
        setCustomUrl(activeUrl);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      if (activeUrl) URL.revokeObjectURL(activeUrl);
    };
  }, []);

  const uploadWallpaper = async (file: File) => {
    await saveCustomWallpaper(file);
    const nextUrl = URL.createObjectURL(file);
    setCustomUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return nextUrl;
    });
    save({ ...d, wallpaper: "custom" });
  };

  const removeWallpaper = async () => {
    await clearCustomWallpaper();
    setCustomUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    if (d.wallpaper === "custom") save({ ...d, wallpaper: "adaptive" });
  };

  const activeUrlWallpaper =
    d.urlWallpapers.find((w) => w.id === d.activeUrlWallpaperId) ?? d.urlWallpapers[0] ?? null;

  let activeWall: WallpaperId = d.wallpaper;
  if (activeWall === "custom" && !customUrl) activeWall = "adaptive";
  if (activeWall === "url" && !activeUrlWallpaper) activeWall = "adaptive";

  const polarity =
    activeWall === "url"
      ? "dark"
      : (WALLPAPER_META.find((w) => w.id === activeWall) ?? WALLPAPER_META[0]).polarity;
  const surfaceClass =
    polarity === "dark" ? "surface-dark" : polarity === "light" ? "surface-light" : "";

  return (
    <div className={`nt wall-${activeWall} ${surfaceClass}`}>
      <Wallpaper wallpaper={activeWall} customUrl={customUrl} urlWallpaper={activeUrlWallpaper} />
      <div className="frame">
        <header className="top">
          <span className="brand-link">
            <BrandWordmark size={24} />
          </span>
          <span className="spacer" />
          {d.showWeather && (
            <WeatherChip
              zipCode={d.zipCode}
              temperature={d.temperature}
              onOpenSettings={() => setDrawer("settings")}
            />
          )}
          <a
            className="chip chip-stickies"
            href="#stickies"
            title="Jump to Stickies"
            onClick={(event) => {
              event.preventDefault();
              if (!d.modules.stickies) {
                save({ ...d, modules: { ...d.modules, stickies: true } });
              }
              requestAnimationFrame(() => {
                document.getElementById("stickies")?.scrollIntoView({ behavior: "smooth", block: "start" });
              });
            }}
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M16 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8Z" />
              <path d="M15 3v4a2 2 0 0 0 2 2h4" />
            </svg>
            <span>Stickies</span>
            {activeStickyCount > 0 && <span className="chip-muted">{activeStickyCount}</span>}
          </a>
          <a className="chip chip-canvas" href="canvas.html" title="Open TabsPlus Canvas editor">
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="3" y="3" width="18" height="18" rx="2" />
              <circle cx="9" cy="9" r="2" />
              <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />
            </svg>
            <span>Canvas</span>
          </a>
          {d.modules.tabs && (
            <button
              type="button"
              className="chip chip-tabs"
              onClick={() => {
                setTabView("open");
                setDrawer("tabs");
              }}
            >
              <span className={`chip-dot ${wrangler.settings.paused ? "paused" : "active"}`} aria-hidden="true" />
              <span>{tabCount} open tabs</span>
              {wrangler.corral.length > 0 && (
                <span className="chip-corral" title={`${wrangler.corral.length} tabs in Corral`}>
                  · {wrangler.corral.length}
                </span>
              )}
            </button>
          )}
          <button
            type="button"
            className="chip"
            onClick={() => setDrawer("settings")}
            aria-label="New tab settings"
          >
            <SettingsIcon />
            Settings
          </button>
        </header>

        <main className="hero">
          {d.modules.clock && <Clock format={d.clockFormat} />}
          <Search d={d} save={save} />
          {d.modules.links && (
            <QuickLinksSection
              links={d.links}
              categories={d.categories}
              onChange={(next) => save({ ...d, links: next.links, categories: next.categories })}
            />
          )}
          {d.modules.stickies && <StickiesSection />}
        </main>
      </div>

      {drawer === "tabs" && <TabsDrawer initialView={tabView} onClose={() => setDrawer(null)} />}
      {drawer === "settings" && (
        <Settings
          d={d}
          save={save}
          hasCustomWallpaper={Boolean(customUrl)}
          onUploadWallpaper={uploadWallpaper}
          onClearWallpaper={removeWallpaper}
          onClose={() => setDrawer(null)}
        />
      )}
    </div>
  );
}

followTheme();
createRoot(document.getElementById("root")!).render(<NewTab />);
