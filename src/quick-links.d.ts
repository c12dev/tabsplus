export type QuickLinkCategory = {
  id: string;
  name: string;
  collapsed: boolean;
};

export type QuickLink = {
  id: string;
  title: string;
  url: string;
  categoryId: string | null;
  createdAt?: number;
};

export type QuickLinksState = {
  links: QuickLink[];
  categories: QuickLinkCategory[];
};

export const MAX_QUICK_LINKS: number;
export const MAX_CATEGORIES: number;
export const MAX_LINK_TITLE: number;
export const MAX_CATEGORY_NAME: number;
export const DEFAULT_QUICK_LINKS: QuickLink[];

export function normalizeLinkUrl(raw: string): string;
export function canonicalLinkKey(url: string): string;
export function cleanCategoryName(raw: string): string;
export function cleanLinkTitle(raw: string, fallbackUrl: string): string;
export function normalizeQuickLinksState(
  rawLinks: unknown,
  rawCategories: unknown,
  useDefaultLinks?: boolean,
): QuickLinksState;
export function findDuplicateLink(links: QuickLink[], url: string, excludeId?: string | null): QuickLink | null;
export function createCategory(
  state: QuickLinksState,
  rawName: string,
): { state: QuickLinksState; category: QuickLinkCategory; created: boolean };
export function renameCategory(state: QuickLinksState, categoryId: string, rawName: string): QuickLinksState;
export function deleteCategory(
  state: QuickLinksState,
  categoryId: string,
  mode?: "uncategorize" | "delete-links",
): QuickLinksState;
export function toggleCategoryCollapsed(
  state: QuickLinksState,
  categoryId: string,
  collapsed?: boolean,
): QuickLinksState;
export function upsertQuickLink(
  state: QuickLinksState,
  input: {
    id?: string | null;
    title: string;
    url: string;
    categoryId?: string | null;
    newCategoryName?: string;
    updateDuplicate?: boolean;
  },
): {
  state: QuickLinksState;
  link: QuickLink;
  status: "created" | "updated" | "updated-duplicate";
  createdCategory: QuickLinkCategory | null;
};
export function removeQuickLink(state: QuickLinksState, linkId: string): QuickLinksState;
export function moveQuickLink(
  state: QuickLinksState,
  linkId: string,
  targetCategoryId: string | null,
): QuickLinksState;
export function reorderQuickLink(state: QuickLinksState, linkId: string, direction: -1 | 1): QuickLinksState;
export function getUncategorizedLinks(links: QuickLink[]): QuickLink[];
export function getLinksForCategory(links: QuickLink[], categoryId: string): QuickLink[];
