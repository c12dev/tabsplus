export type ThemeMode = "system" | "light" | "dark";
export type PaletteId = "tabsplus" | "slate" | "indigo" | "paper" | "forest";

export type AppearancePrefs = {
  mode: ThemeMode;
  palette: PaletteId;
};

export type PaletteSpec = {
  id: PaletteId;
  name: string;
  lightSwatch: string;
  darkSwatch: string;
  accent: string;
};

export const PALETTES: PaletteSpec[] = [
  { id: "tabsplus", name: "TabsPlus", lightSwatch: "#f5f8fc", darkSwatch: "#08111f", accent: "#155fd5" },
  { id: "slate", name: "Slate", lightSwatch: "#f3f5f8", darkSwatch: "#11171f", accent: "#335c81" },
  { id: "indigo", name: "Indigo", lightSwatch: "#f5f4fc", darkSwatch: "#0f0e1f", accent: "#5b4fd6" },
  { id: "paper", name: "Warm Paper", lightSwatch: "#f7f4ee", darkSwatch: "#181512", accent: "#9c4a2e" },
  { id: "forest", name: "Forest", lightSwatch: "#f2f6f3", darkSwatch: "#0c1712", accent: "#276e4e" },
];

export const DEFAULT_APPEARANCE: AppearancePrefs = {
  mode: "system",
  palette: "tabsplus",
};

const VALID_MODES = new Set<ThemeMode>(["system", "light", "dark"]);
const VALID_PALETTES = new Set<PaletteId>(PALETTES.map((p) => p.id));

/** Normalize both current and legacy appearance preferences cleanly. */
export function normalizeAppearance(raw: unknown): AppearancePrefs {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  let mode: ThemeMode = "system";
  if (typeof obj.mode === "string" && VALID_MODES.has(obj.mode as ThemeMode)) {
    mode = obj.mode as ThemeMode;
  } else if (typeof obj.settingsTheme === "string" && VALID_MODES.has(obj.settingsTheme as ThemeMode)) {
    mode = obj.settingsTheme as ThemeMode;
  }

  let palette: PaletteId = "tabsplus";
  if (typeof obj.palette === "string" && VALID_PALETTES.has(obj.palette as PaletteId)) {
    palette = obj.palette as PaletteId;
  } else if (typeof obj.lightColorScheme === "string" || typeof obj.darkColorScheme === "string") {
    const legacy = String(mode === "dark" ? obj.darkColorScheme : obj.lightColorScheme || "");
    if (legacy === "paper" || legacy === "sand" || legacy === "espresso") palette = "paper";
    else if (legacy === "forest" || legacy === "sage") palette = "forest";
    else if (legacy === "slate") palette = "slate";
    else if (legacy === "midnight" || legacy === "plum" || legacy === "rose") palette = "indigo";
  }

  return { mode, palette };
}

export function resolveMode(mode: ThemeMode, systemDark: boolean): "light" | "dark" {
  if (mode === "light" || mode === "dark") return mode;
  return systemDark ? "dark" : "light";
}

export function applyTheme(prefs: AppearancePrefs, root: HTMLElement = document.documentElement) {
  const systemDark = typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches;
  const resolved = resolveMode(prefs.mode, systemDark);
  root.dataset.themeMode = resolved;
  root.dataset.palette = prefs.palette;
  root.style.colorScheme = resolved;
}

/** Keeps any extension page synchronized with the saved theme & OS appearance. */
export function followTheme() {
  const media = typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: dark)") : null;
  let current: AppearancePrefs = DEFAULT_APPEARANCE;

  const paint = () => applyTheme(current);
  paint();

  if (globalThis.chrome?.storage?.local) {
    let seenUpdate = false;
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && changes.dashboard) {
        seenUpdate = true;
        current = normalizeAppearance((changes.dashboard.newValue as { appearance?: unknown })?.appearance);
        paint();
      }
    });
    void chrome.storage.local.get("dashboard").then((res) => {
      if (!seenUpdate) {
        current = normalizeAppearance((res.dashboard as { appearance?: unknown })?.appearance);
        paint();
      }
    });
  }

  media?.addEventListener("change", paint);
  return () => media?.removeEventListener("change", paint);
}
