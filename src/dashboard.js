import { normalizeUrlWallpapers } from "./wallpaper-url.js";
import { DEFAULT_QUICK_LINKS, normalizeQuickLinksState } from "./quick-links.js";

// Pure helpers for the New Tab dashboard, kept in plain JS for direct node:test unit tests.

export const WALLPAPERS = ["adaptive", "dusk", "dawn", "ink", "aurora", "sierra", "solid", "custom", "url"];
export const SEARCH_TARGETS = ["web", "google", "google-ai"];
export const THEME_MODES = ["system", "light", "dark"];
export const PALETTE_IDS = ["tabsplus", "slate", "indigo", "paper", "forest"];

export const DEFAULT_DASHBOARD = {
  version: 3,
  appearance: {
    mode: "system",
    palette: "tabsplus",
  },
  wallpaper: "adaptive",
  urlWallpapers: [],
  activeUrlWallpaperId: null,
  showWeather: false,
  zipCode: "",
  temperature: "f",
  clockFormat: "12h",
  modules: {
    clock: true,
    links: true,
    stickies: true,
    tabs: true,
  },
  links: DEFAULT_QUICK_LINKS,
  categories: [],
  searchTarget: "web",
};

function normalizeAppearanceRaw(raw) {
  const obj = raw && typeof raw === "object" ? raw : {};
  let mode = "system";
  if (THEME_MODES.includes(obj.mode)) mode = obj.mode;
  else if (THEME_MODES.includes(obj.settingsTheme)) mode = obj.settingsTheme;

  let palette = "tabsplus";
  if (PALETTE_IDS.includes(obj.palette)) {
    palette = obj.palette;
  } else if (typeof obj.lightColorScheme === "string" || typeof obj.darkColorScheme === "string") {
    const legacy = String(mode === "dark" ? obj.darkColorScheme : obj.lightColorScheme || "");
    if (legacy === "paper" || legacy === "sand" || legacy === "espresso") palette = "paper";
    else if (legacy === "forest" || legacy === "sage") palette = "forest";
    else if (legacy === "slate") palette = "slate";
    else if (legacy === "midnight" || legacy === "plum" || legacy === "rose") palette = "indigo";
  }
  return { mode, palette };
}

/** Merge a stored or imported dashboard with defaults, migrating legacy links cleanly. */
export function normalizeDashboard(raw) {
  const d = raw && typeof raw === "object" ? raw : {};
  const { links, categories } = normalizeQuickLinksState(
    d.links,
    d.categories,
    !Array.isArray(d.links),
  );

  const urlWallpapers = normalizeUrlWallpapers(d.urlWallpapers);
  const activeUrlWallpaperId =
    typeof d.activeUrlWallpaperId === "string" && urlWallpapers.some((item) => item.id === d.activeUrlWallpaperId)
      ? d.activeUrlWallpaperId
      : urlWallpapers[0]?.id || null;

  let wallpaper = DEFAULT_DASHBOARD.wallpaper;
  if (WALLPAPERS.includes(d.wallpaper)) wallpaper = d.wallpaper;
  else if (d.wallpaper === "none") wallpaper = "solid";
  if (wallpaper === "url" && !activeUrlWallpaperId) wallpaper = DEFAULT_DASHBOARD.wallpaper;

  const zipSource = typeof d.zipCode === "string" ? d.zipCode : typeof d.city === "string" ? d.city : "";

  return {
    version: 3,
    appearance: normalizeAppearanceRaw(d.appearance),
    wallpaper,
    urlWallpapers,
    activeUrlWallpaperId,
    showWeather: d.showWeather === true,
    zipCode: zipSource.trim().slice(0, 80),
    temperature: d.temperature === "c" ? "c" : "f",
    clockFormat: d.clockFormat === "24h" ? "24h" : "12h",
    modules: {
      clock: typeof d.modules?.clock === "boolean" ? d.modules.clock : DEFAULT_DASHBOARD.modules.clock,
      links: typeof d.modules?.links === "boolean" ? d.modules.links : DEFAULT_DASHBOARD.modules.links,
      stickies: typeof d.modules?.stickies === "boolean" ? d.modules.stickies : DEFAULT_DASHBOARD.modules.stickies,
      tabs: typeof d.modules?.tabs === "boolean" ? d.modules.tabs : DEFAULT_DASHBOARD.modules.tabs,
    },
    links,
    categories,
    searchTarget: SEARCH_TARGETS.includes(d.searchTarget) ? d.searchTarget : "web",
  };
}

export function greeting(hour) {
  if (hour < 5) return "Good night";
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

/** Tabs that repeat an earlier tab's URL (ignoring the fragment). */
export function duplicateTabs(tabs) {
  const seen = new Set();
  const dupes = [];
  for (const t of tabs) {
    if (!t.url) continue;
    const key = t.url.replace(/#.*$/, "");
    if (seen.has(key)) dupes.push(t);
    else seen.add(key);
  }
  return dupes;
}

const WMO = {
  0: "Clear",
  1: "Mostly clear",
  2: "Partly cloudy",
  3: "Cloudy",
  45: "Fog",
  48: "Fog",
  51: "Drizzle",
  53: "Drizzle",
  55: "Drizzle",
  61: "Rain",
  63: "Rain",
  65: "Heavy rain",
  71: "Snow",
  73: "Snow",
  75: "Heavy snow",
  80: "Showers",
  81: "Showers",
  82: "Heavy showers",
  95: "Thunderstorm",
};
export const weatherLabel = (code) => WMO[code] ?? "Weather";
