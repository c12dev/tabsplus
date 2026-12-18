import * as React from "react";
import {
  DEFAULT_WRANGLER_SETTINGS,
  EMPTY_WRANGLER_STATE,
  WRANGLER_CORRAL_KEY,
  WRANGLER_SETTINGS_KEY,
  WRANGLER_STATE_KEY,
  normalizeCorralEntry,
  normalizeWranglerSettings,
  normalizeWranglerState,
  type CorralTab,
  type WranglerSettings,
  type WranglerSnapshot,
  type WranglerState,
} from "./tab-wrangler-core.js";

export async function wranglerSend<T = any>(type: string, extra: Record<string, unknown> = {}): Promise<T> {
  const response = await chrome.runtime.sendMessage({ type, ...extra });
  if (!response?.ok) {
    throw new Error(response?.error || "Could not complete that Tab Wrangler action.");
  }
  return response.result as T;
}

const INITIAL_SNAPSHOT: WranglerSnapshot = {
  settings: DEFAULT_WRANGLER_SETTINGS,
  state: EMPTY_WRANGLER_STATE,
  corral: [],
  now: Date.now(),
};

/**
 * Reactive hook keeping Wrangler settings, runtime tab locks/activity, and Corral
 * synchronized with chrome.storage.local across all extension surfaces.
 */
export function useWranglerSnapshot(): [WranglerSnapshot, () => void] {
  const [snap, setSnap] = React.useState<WranglerSnapshot>(INITIAL_SNAPSHOT);

  const refresh = React.useCallback(() => {
    void wranglerSend<WranglerSnapshot>("wrangler.getState")
      .then((next) => setSnap(next))
      .catch(() => {
        void chrome.storage.local
          .get([WRANGLER_SETTINGS_KEY, WRANGLER_CORRAL_KEY, WRANGLER_STATE_KEY])
          .then((stored) => {
            setSnap({
              settings: normalizeWranglerSettings(stored[WRANGLER_SETTINGS_KEY]),
              state: normalizeWranglerState(stored[WRANGLER_STATE_KEY]),
              corral: Array.isArray(stored[WRANGLER_CORRAL_KEY])
                ? (stored[WRANGLER_CORRAL_KEY] as unknown[])
                    .map((entry) => normalizeCorralEntry(entry))
                    .filter((entry): entry is CorralTab => entry !== null)
                : [],
              now: Date.now(),
            });
          });
      });
  }, []);

  React.useEffect(() => {
    refresh();
    const listener: Parameters<typeof chrome.storage.onChanged.addListener>[0] = (changes, area) => {
      if (area !== "local") return;
      if (
        !(WRANGLER_SETTINGS_KEY in changes) &&
        !(WRANGLER_CORRAL_KEY in changes) &&
        !(WRANGLER_STATE_KEY in changes)
      ) {
        return;
      }
      setSnap((prev) => ({
        settings:
          WRANGLER_SETTINGS_KEY in changes
            ? normalizeWranglerSettings(changes[WRANGLER_SETTINGS_KEY].newValue)
            : prev.settings,
        state:
          WRANGLER_STATE_KEY in changes
            ? normalizeWranglerState(changes[WRANGLER_STATE_KEY].newValue)
            : prev.state,
        corral:
          WRANGLER_CORRAL_KEY in changes
            ? Array.isArray(changes[WRANGLER_CORRAL_KEY].newValue)
              ? (changes[WRANGLER_CORRAL_KEY].newValue as unknown[])
                  .map((entry) => normalizeCorralEntry(entry))
                  .filter((entry): entry is CorralTab => entry !== null)
              : []
            : prev.corral,
        now: Date.now(),
      }));
    };
    chrome.storage.onChanged.addListener(listener);
    return () => chrome.storage.onChanged.removeListener(listener);
  }, [refresh]);

  return [snap, refresh];
}

export type { WranglerSettings, WranglerSnapshot, WranglerState, CorralTab };
