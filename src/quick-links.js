// Pure Quick Links & Categories domain model for TabsPlus.
// Zero DOM or chrome.* dependencies so unit tests run directly under node:test & vitest.

export const MAX_QUICK_LINKS = 200;
export const MAX_CATEGORIES = 40;
export const MAX_LINK_TITLE = 80;
export const MAX_CATEGORY_NAME = 48;

export const DEFAULT_QUICK_LINKS = [
  { id: "default-calendar", title: "Calendar", url: "https://calendar.google.com/", categoryId: null },
  { id: "default-mail", title: "Mail", url: "https://mail.google.com/", categoryId: null },
];

function makeId(prefix = "id") {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return `${prefix}-${globalThis.crypto.randomUUID().slice(0, 12)}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Normalize and validate an http(s) URL, auto-prefixing https:// when omitted. */
export function normalizeLinkUrl(raw) {
  if (typeof raw !== "string") throw new Error("Enter a valid web address.");
  const trimmed = raw.trim();
  if (!trimmed) throw new Error("Enter a web address.");
  if (trimmed.length > 4096) throw new Error("That link address is too long.");

  const schemeMatch = trimmed.match(/^([a-z][a-z0-9+.-]*):/i);
  const candidate = schemeMatch ? trimmed : `https://${trimmed}`;
  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error("Enter a valid web address.");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Only http:// and https:// links can be saved.");
  }
  if (parsed.username || parsed.password) {
    throw new Error("Remove credentials from the link.");
  }
  if (!parsed.hostname) {
    throw new Error("Enter a valid web address.");
  }
  return parsed.href;
}

/** Canonical comparison key for duplicate detection (ignores trailing slash on bare origins). */
export function canonicalLinkKey(url) {
  try {
    const parsed = new URL(url);
    parsed.hostname = parsed.hostname.toLowerCase();
    return parsed.href;
  } catch {
    return String(url || "").trim();
  }
}

export function cleanCategoryName(raw) {
  if (typeof raw !== "string") return "";
  return raw.replace(/\s+/g, " ").trim().slice(0, MAX_CATEGORY_NAME);
}

export function cleanLinkTitle(raw, fallbackUrl) {
  const cleaned = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim() : "";
  if (cleaned) return cleaned.slice(0, MAX_LINK_TITLE);
  try {
    return new URL(fallbackUrl).hostname.replace(/^www\./i, "").slice(0, MAX_LINK_TITLE);
  } catch {
    return "Quick Link";
  }
}

/**
 * Normalize raw stored links and categories (including migrating legacy `{ title, url }` links).
 */
export function normalizeQuickLinksState(rawLinks, rawCategories, useDefaultLinks = true) {
  const categories = [];
  const catIds = new Set();
  const catNamesLower = new Set();

  if (Array.isArray(rawCategories)) {
    for (const item of rawCategories) {
      if (!item || typeof item !== "object") continue;
      const name = cleanCategoryName(item.name);
      if (!name) continue;
      const lower = name.toLowerCase();
      if (catNamesLower.has(lower)) continue;
      const rawId = typeof item.id === "string" && item.id.trim() ? item.id.trim().slice(0, 64) : makeId("cat");
      const id = catIds.has(rawId) ? makeId("cat") : rawId;
      catIds.add(id);
      catNamesLower.add(lower);
      categories.push({
        id,
        name,
        collapsed: item.collapsed === true,
      });
      if (categories.length >= MAX_CATEGORIES) break;
    }
  }

  const sourceLinks = Array.isArray(rawLinks)
    ? rawLinks
    : useDefaultLinks
      ? DEFAULT_QUICK_LINKS
      : [];

  const links = [];
  const seenIds = new Set();
  const seenUrls = new Set();

  for (const item of sourceLinks) {
    if (!item || typeof item !== "object" || typeof item.url !== "string") continue;
    let href;
    try {
      href = normalizeLinkUrl(item.url);
    } catch {
      continue;
    }
    const urlKey = canonicalLinkKey(href);
    if (seenUrls.has(urlKey)) continue;
    seenUrls.add(urlKey);

    const rawId = typeof item.id === "string" && item.id.trim() ? item.id.trim().slice(0, 64) : null;
    const id = rawId && !seenIds.has(rawId) ? rawId : `ql-${urlKey.slice(0, 24)}-${links.length}`;
    seenIds.add(id);

    const categoryId =
      typeof item.categoryId === "string" && catIds.has(item.categoryId)
        ? item.categoryId
        : null;

    links.push({
      id,
      title: cleanLinkTitle(item.title, href),
      url: href,
      categoryId,
      ...(typeof item.createdAt === "number" && Number.isFinite(item.createdAt)
        ? { createdAt: item.createdAt }
        : {}),
    });
    if (links.length >= MAX_QUICK_LINKS) break;
  }

  return { links, categories };
}

export function findDuplicateLink(links, url, excludeId = null) {
  let normalized;
  try {
    normalized = normalizeLinkUrl(url);
  } catch {
    return null;
  }
  const key = canonicalLinkKey(normalized);
  return links.find((link) => link.id !== excludeId && canonicalLinkKey(link.url) === key) || null;
}

export function createCategory(state, rawName) {
  const name = cleanCategoryName(rawName);
  if (!name) throw new Error("Enter a category name.");
  const existing = state.categories.find((c) => c.name.toLowerCase() === name.toLowerCase());
  if (existing) {
    return { state, category: existing, created: false };
  }
  if (state.categories.length >= MAX_CATEGORIES) {
    throw new Error(`You can create up to ${MAX_CATEGORIES} categories.`);
  }
  const category = { id: makeId("cat"), name, collapsed: false };
  return {
    state: {
      ...state,
      categories: [...state.categories, category],
    },
    category,
    created: true,
  };
}

export function renameCategory(state, categoryId, rawName) {
  const name = cleanCategoryName(rawName);
  if (!name) throw new Error("Enter a category name.");
  const target = state.categories.find((c) => c.id === categoryId);
  if (!target) throw new Error("Category not found.");
  const collision = state.categories.find(
    (c) => c.id !== categoryId && c.name.toLowerCase() === name.toLowerCase(),
  );
  if (collision) throw new Error(`A category named "${collision.name}" already exists.`);
  return {
    ...state,
    categories: state.categories.map((c) => (c.id === categoryId ? { ...c, name } : c)),
  };
}

export function deleteCategory(state, categoryId, mode = "uncategorize") {
  const exists = state.categories.some((c) => c.id === categoryId);
  if (!exists) return state;
  const nextCategories = state.categories.filter((c) => c.id !== categoryId);
  const nextLinks =
    mode === "delete-links"
      ? state.links.filter((l) => l.categoryId !== categoryId)
      : state.links.map((l) => (l.categoryId === categoryId ? { ...l, categoryId: null } : l));
  return {
    ...state,
    categories: nextCategories,
    links: nextLinks,
  };
}

export function toggleCategoryCollapsed(state, categoryId, collapsed) {
  return {
    ...state,
    categories: state.categories.map((c) =>
      c.id === categoryId
        ? { ...c, collapsed: typeof collapsed === "boolean" ? collapsed : !c.collapsed }
        : c,
    ),
  };
}

/**
 * Add or update a Quick Link, optionally creating a new category inline.
 * When `updateDuplicate` is true (default for Save Link), saving a URL that already
 * exists updates its title and category instead of creating a duplicate entry.
 */
export function upsertQuickLink(state, input) {
  const href = normalizeLinkUrl(input.url);
  const title = cleanLinkTitle(input.title, href);
  let working = state;
  let targetCategoryId = null;

  const newCatName = cleanCategoryName(input.newCategoryName || "");
  let createdCategory = null;
  if (newCatName) {
    const res = createCategory(working, newCatName);
    working = res.state;
    targetCategoryId = res.category.id;
    if (res.created) createdCategory = res.category;
  } else if (typeof input.categoryId === "string" && working.categories.some((c) => c.id === input.categoryId)) {
    targetCategoryId = input.categoryId;
  }

  // Editing an existing link by ID
  if (input.id) {
    const duplicate = findDuplicateLink(working.links, href, input.id);
    if (duplicate) {
      throw new Error("That link is already saved in Quick Links.");
    }
    const existing = working.links.find((l) => l.id === input.id);
    if (!existing) throw new Error("Quick link not found.");
    const updated = { ...existing, title, url: href, categoryId: targetCategoryId };
    return {
      state: {
        ...working,
        links: working.links.map((l) => (l.id === input.id ? updated : l)),
      },
      link: updated,
      status: "updated",
      createdCategory,
    };
  }

  // Adding a new link (with duplicate handling)
  const duplicate = findDuplicateLink(working.links, href);
  if (duplicate) {
    if (input.updateDuplicate === false) {
      throw new Error("That link is already saved in Quick Links.");
    }
    const updated = { ...duplicate, title, url: href, categoryId: targetCategoryId };
    return {
      state: {
        ...working,
        links: working.links.map((l) => (l.id === duplicate.id ? updated : l)),
      },
      link: updated,
      status: "updated-duplicate",
      createdCategory,
    };
  }

  if (working.links.length >= MAX_QUICK_LINKS) {
    throw new Error(`You can save up to ${MAX_QUICK_LINKS} Quick Links.`);
  }

  const created = {
    id: makeId("ql"),
    title,
    url: href,
    categoryId: targetCategoryId,
    createdAt: Date.now(),
  };

  return {
    state: {
      ...working,
      links: [...working.links, created],
    },
    link: created,
    status: "created",
    createdCategory,
  };
}

export function removeQuickLink(state, linkId) {
  return {
    ...state,
    links: state.links.filter((l) => l.id !== linkId),
  };
}

export function moveQuickLink(state, linkId, targetCategoryId) {
  const validCatId =
    typeof targetCategoryId === "string" && state.categories.some((c) => c.id === targetCategoryId)
      ? targetCategoryId
      : null;
  return {
    ...state,
    links: state.links.map((l) => (l.id === linkId ? { ...l, categoryId: validCatId } : l)),
  };
}

/** Reorder a link left (-1) or right (+1) within its current group (uncategorized or category). */
export function reorderQuickLink(state, linkId, direction) {
  const target = state.links.find((l) => l.id === linkId);
  if (!target) return state;
  const groupIndices = [];
  state.links.forEach((l, idx) => {
    if (l.categoryId === target.categoryId) groupIndices.push(idx);
  });
  const pos = groupIndices.findIndex((idx) => state.links[idx].id === linkId);
  const swapPos = pos + (direction < 0 ? -1 : 1);
  if (pos === -1 || swapPos < 0 || swapPos >= groupIndices.length) return state;
  const i = groupIndices[pos];
  const j = groupIndices[swapPos];
  const nextLinks = [...state.links];
  [nextLinks[i], nextLinks[j]] = [nextLinks[j], nextLinks[i]];
  return { ...state, links: nextLinks };
}

export function getUncategorizedLinks(links) {
  return links.filter((l) => !l.categoryId);
}

export function getLinksForCategory(links, categoryId) {
  return links.filter((l) => l.categoryId === categoryId);
}
