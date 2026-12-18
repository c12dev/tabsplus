import test from "node:test";
import assert from "node:assert/strict";
import {
  createCategory,
  deleteCategory,
  findDuplicateLink,
  getLinksForCategory,
  getUncategorizedLinks,
  moveQuickLink,
  normalizeLinkUrl,
  normalizeQuickLinksState,
  removeQuickLink,
  renameCategory,
  reorderQuickLink,
  toggleCategoryCollapsed,
  upsertQuickLink,
} from "../src/quick-links.js";
import { DEFAULT_DASHBOARD, normalizeDashboard } from "../src/dashboard.js";

test("normalizeQuickLinksState migrates legacy {title, url} links to uncategorized Quick Links", () => {
  const legacy = [
    { title: "GitHub", url: "https://github.com/" },
    { title: "Bad scheme", url: "javascript:alert(1)" },
    { title: "With creds", url: "https://user:pass@example.com/" },
    { title: "Duplicate", url: "https://github.com/" },
  ];
  const state = normalizeQuickLinksState(legacy, undefined, false);
  assert.equal(state.links.length, 1);
  assert.equal(state.links[0].title, "GitHub");
  assert.equal(state.links[0].url, "https://github.com/");
  assert.equal(state.links[0].categoryId, null);
  assert.ok(state.links[0].id);
  assert.deepEqual(state.categories, []);
});

test("normalizeDashboard preserves defaults, migrates legacy links, and persists category collapsed state", () => {
  const d = normalizeDashboard({
    version: 2,
    links: [
      { id: "l1", title: "Docs", url: "https://docs.example.com/", categoryId: "cat-work" },
      { id: "l2", title: "Orphan", url: "https://orphan.example.com/", categoryId: "cat-missing" },
    ],
    categories: [
      { id: "cat-work", name: "Work", collapsed: true },
      { id: "cat-read", name: "Reading", collapsed: false },
    ],
  });
  assert.equal(d.version, 3);
  assert.equal(d.appearance.palette, "tabsplus");
  assert.equal(d.categories.length, 2);
  assert.equal(d.categories[0].collapsed, true);
  assert.equal(d.categories[1].collapsed, false);
  assert.equal(d.links[0].categoryId, "cat-work");
  assert.equal(d.links[1].categoryId, null);

  const fallback = normalizeDashboard(null);
  assert.equal(fallback.links.length, DEFAULT_DASHBOARD.links.length);
  assert.equal(fallback.links[0].categoryId, null);
});

test("upsertQuickLink saves uncategorized, categorized, and inline new categories cleanly", () => {
  let state = normalizeQuickLinksState([], [], false);

  // Save uncategorized link (auto-prefixes https://)
  const r1 = upsertQuickLink(state, { title: "Example", url: "example.com" });
  state = r1.state;
  assert.equal(r1.status, "created");
  assert.equal(r1.link.url, "https://example.com/");
  assert.equal(r1.link.categoryId, null);
  assert.equal(getUncategorizedLinks(state.links).length, 1);

  // Save with inline new category
  const r2 = upsertQuickLink(state, {
    title: "Linear",
    url: "https://linear.app/",
    newCategoryName: "Work",
  });
  state = r2.state;
  assert.equal(r2.status, "created");
  assert.equal(r2.createdCategory?.name, "Work");
  assert.equal(state.categories.length, 1);
  assert.equal(getLinksForCategory(state.links, r2.createdCategory.id).length, 1);

  // Saving duplicate URL updates title & moves category instead of duplicating
  const r3 = upsertQuickLink(state, {
    title: "Linear App",
    url: "https://linear.app/",
    categoryId: null,
    updateDuplicate: true,
  });
  state = r3.state;
  assert.equal(r3.status, "updated-duplicate");
  assert.equal(state.links.length, 2);
  assert.equal(r3.link.title, "Linear App");
  assert.equal(r3.link.categoryId, null);
  assert.equal(findDuplicateLink(state.links, "https://linear.app/")?.id, r3.link.id);
});

test("category CRUD: create dedupes case-insensitively, rename rejects collisions, collapse toggles, delete supports both modes", () => {
  let state = normalizeQuickLinksState([], [], false);
  const c1 = createCategory(state, "  Design  ");
  state = c1.state;
  assert.equal(c1.created, true);
  assert.equal(c1.category.name, "Design");

  // Case-insensitive dedupe
  const c1Dup = createCategory(state, "design");
  assert.equal(c1Dup.created, false);
  assert.equal(c1Dup.category.id, c1.category.id);

  const c2 = createCategory(state, "Research");
  state = c2.state;

  // Rename & collision rejection
  assert.throws(() => renameCategory(state, c2.category.id, "DESIGN"), /already exists/i);
  state = renameCategory(state, c2.category.id, "Reading");
  assert.equal(state.categories.find((c) => c.id === c2.category.id)?.name, "Reading");

  // Collapse persistence
  state = toggleCategoryCollapsed(state, c1.category.id);
  assert.equal(state.categories.find((c) => c.id === c1.category.id)?.collapsed, true);
  state = toggleCategoryCollapsed(state, c1.category.id, false);
  assert.equal(state.categories.find((c) => c.id === c1.category.id)?.collapsed, false);

  // Add links to both categories
  state = upsertQuickLink(state, { title: "Figma", url: "https://figma.com/", categoryId: c1.category.id }).state;
  state = upsertQuickLink(state, { title: "MDN", url: "https://developer.mozilla.org/", categoryId: c2.category.id }).state;

  // Delete category keeping links as uncategorized
  state = deleteCategory(state, c1.category.id, "uncategorize");
  assert.equal(state.categories.length, 1);
  const figma = state.links.find((l) => l.title === "Figma");
  assert.ok(figma);
  assert.equal(figma.categoryId, null);

  // Delete category removing its links
  state = deleteCategory(state, c2.category.id, "delete-links");
  assert.equal(state.categories.length, 0);
  assert.equal(state.links.some((l) => l.title === "MDN"), false);
  assert.equal(state.links.length, 1);
});

test("moving and reordering links works within uncategorized and categorized groups", () => {
  let state = normalizeQuickLinksState([], [], false);
  const cat = createCategory(state, "Tools");
  state = cat.state;
  const a = upsertQuickLink(state, { title: "A", url: "https://a.example/", categoryId: null });
  state = a.state;
  const b = upsertQuickLink(state, { title: "B", url: "https://b.example/", categoryId: cat.category.id });
  state = b.state;
  const c = upsertQuickLink(state, { title: "C", url: "https://c.example/", categoryId: null });
  state = c.state;

  // Reorder C left within uncategorized (skips B which is in Tools)
  state = reorderQuickLink(state, c.link.id, -1);
  assert.deepEqual(
    getUncategorizedLinks(state.links).map((l) => l.title),
    ["C", "A"],
  );

  // Move A into Tools
  state = moveQuickLink(state, a.link.id, cat.category.id);
  assert.deepEqual(
    getLinksForCategory(state.links, cat.category.id).map((l) => l.title),
    ["B", "A"],
  );

  // Remove C
  state = removeQuickLink(state, c.link.id);
  assert.equal(getUncategorizedLinks(state.links).length, 0);
  assert.equal(normalizeLinkUrl("example.org/path"), "https://example.org/path");
});
