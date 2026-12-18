import * as React from "react";
import { DEFAULT_DASHBOARD, normalizeDashboard } from "./dashboard.js";
import {
  upsertQuickLink,
  type QuickLink,
  type QuickLinkCategory,
  type QuickLinksState,
} from "./quick-links.js";

export type DashboardData = ReturnType<typeof normalizeDashboard>;

export async function readDashboard(): Promise<DashboardData> {
  if (!globalThis.chrome?.storage?.local) {
    return normalizeDashboard(DEFAULT_DASHBOARD);
  }
  const { dashboard } = await chrome.storage.local.get("dashboard");
  return normalizeDashboard(dashboard);
}

export async function writeDashboard(next: DashboardData): Promise<void> {
  if (!globalThis.chrome?.storage?.local) return;
  await chrome.storage.local.set({ dashboard: next });
}

export async function saveQuickLinkToStorage(input: {
  id?: string | null;
  title: string;
  url: string;
  categoryId?: string | null;
  newCategoryName?: string;
  updateDuplicate?: boolean;
}) {
  const current = await readDashboard();
  const result = upsertQuickLink(
    { links: current.links, categories: current.categories },
    input,
  );
  const next: DashboardData = {
    ...current,
    links: result.state.links,
    categories: result.state.categories,
  };
  await writeDashboard(next);
  return { ...result, dashboard: next };
}

export async function saveMultipleLinksToStorage(
  items: { title: string; url: string }[],
  categoryOption: { categoryId?: string | null; newCategoryName?: string },
) {
  const current = await readDashboard();
  let state: QuickLinksState = { links: current.links, categories: current.categories };
  let targetCategoryId = categoryOption.categoryId ?? null;
  let createdCategory: QuickLinkCategory | null = null;
  let added = 0;
  let updated = 0;

  for (const item of items) {
    try {
      const res = upsertQuickLink(state, {
        title: item.title,
        url: item.url,
        categoryId: targetCategoryId,
        newCategoryName: createdCategory ? undefined : categoryOption.newCategoryName,
        updateDuplicate: true,
      });
      state = res.state;
      if (res.createdCategory) {
        createdCategory = res.createdCategory;
        targetCategoryId = res.createdCategory.id;
      } else if (categoryOption.newCategoryName && !targetCategoryId) {
        targetCategoryId = res.link.categoryId;
      }
      if (res.status === "created") added += 1;
      else updated += 1;
    } catch {
      // Skip non-http or invalid tabs cleanly
    }
  }

  const next: DashboardData = {
    ...current,
    links: state.links,
    categories: state.categories,
  };
  await writeDashboard(next);
  return { added, updated, createdCategory, state };
}

export function useQuickLinks(): {
  links: QuickLink[];
  categories: QuickLinkCategory[];
  dashboard: DashboardData;
  saveDashboard: (next: DashboardData) => void;
} {
  const [dashboard, setDashboard] = React.useState<DashboardData>(() =>
    normalizeDashboard(DEFAULT_DASHBOARD),
  );

  React.useEffect(() => {
    let active = true;
    void readDashboard().then((loaded) => {
      if (active) setDashboard(loaded);
    });
    if (!globalThis.chrome?.storage?.onChanged) return () => { active = false; };
    const listener: Parameters<typeof chrome.storage.onChanged.addListener>[0] = (changes, area) => {
      if (area === "local" && changes.dashboard) {
        setDashboard(normalizeDashboard(changes.dashboard.newValue));
      }
    };
    chrome.storage.onChanged.addListener(listener);
    return () => {
      active = false;
      chrome.storage.onChanged.removeListener(listener);
    };
  }, []);

  const saveDashboard = React.useCallback((next: DashboardData) => {
    setDashboard(next);
    void writeDashboard(next);
  }, []);

  return {
    links: dashboard.links,
    categories: dashboard.categories,
    dashboard,
    saveDashboard,
  };
}
