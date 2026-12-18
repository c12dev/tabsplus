// Screenshot, screen recording, and page-image capture defaults.

export const SCREENSHOT_ACTIONS = {
  canvas: "Open in TabsPlus Canvas",
  clipboard: "Copy to clipboard",
  folder: "Save to folder",
};
export type ScreenshotAction = keyof typeof SCREENSHOT_ACTIONS;

export const CAPTURE_DEFAULTS = {
  hideScrollbars: true,
  hideFixedAfterFirst: true,
  captureDelayMs: 0,
  stitchWaitMs: 200,
  imageMinWidth: 64,
  imageMinHeight: 64,
  imageIncludeBackground: true,
  imageZip: true,
  screenshotAction: "canvas" as ScreenshotAction,
  recordAudio: false,
  recordMaxMinutes: 5,
};
export type CaptureSettings = typeof CAPTURE_DEFAULTS;
type Key = keyof CaptureSettings;

const PREFIX = "tabsplus.capture.";
const keys = Object.keys(CAPTURE_DEFAULTS) as Key[];
const limits: Partial<Record<Key, [number, number]>> = {
  captureDelayMs: [0, 3000],
  stitchWaitMs: [100, 800],
  imageMinWidth: [0, 800],
  imageMinHeight: [0, 800],
  recordMaxMinutes: [1, 30],
};

function clean<K extends Key>(key: K, value: unknown): CaptureSettings[K] | undefined {
  const fallback = CAPTURE_DEFAULTS[key];
  if (typeof fallback === "boolean") return typeof value === "boolean" ? (value as CaptureSettings[K]) : undefined;
  if (key === "screenshotAction") {
    return typeof value === "string" && Object.hasOwn(SCREENSHOT_ACTIONS, value)
      ? (value as CaptureSettings[K])
      : undefined;
  }
  const number = Number(value);
  if (!Number.isFinite(number)) return undefined;
  const [min, max] = limits[key]!;
  return Math.round(Math.min(max, Math.max(min, number))) as CaptureSettings[K];
}

export async function getCaptureSettings(): Promise<CaptureSettings> {
  const next = { ...CAPTURE_DEFAULTS };
  if (!globalThis.chrome?.storage?.local) return next;
  const stored = await chrome.storage.local.get([
    ...keys.map((key) => PREFIX + key),
    "screenshotAction",
  ]);
  for (const key of keys) {
    const raw = Object.hasOwn(stored, PREFIX + key) ? stored[PREFIX + key] : stored[key];
    const value = clean(key, raw);
    if (value !== undefined) (next as Record<Key, unknown>)[key] = value;
  }
  return next;
}

export async function saveCaptureSettings(patch: Partial<CaptureSettings>): Promise<CaptureSettings> {
  const entries = Object.entries(patch).flatMap(([key, value]) => {
    const valid = keys.includes(key as Key) ? clean(key as Key, value) : undefined;
    return valid === undefined ? [] : [[PREFIX + key, valid] as const];
  });
  if (entries.length) {
    await chrome.storage.local.set(Object.fromEntries(entries));
  }
  return getCaptureSettings();
}
