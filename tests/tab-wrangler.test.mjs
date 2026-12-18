import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_WRANGLER_SETTINGS,
  addCorralEntries,
  computeWranglerBadge,
  countCorralDuplicates,
  createCorralEntry,
  dedupeCorralEntries,
  exportWranglerData,
  filterAndSortCorral,
  findMatchingWhitelistPattern,
  formatCountdown,
  formatRelativeTime,
  getTabCountdown,
  getTabLockInfo,
  getTimeoutMs,
  matchesWhitelistPattern,
  normalizeWranglerSettings,
  parseWranglerImport,
  reconcileWranglerState,
  removeCorralEntries,
  selectTabsToWrangle,
  sortOpenTabs,
  whitelistPatternForUrl,
} from "../src/tab-wrangler-core.js";

test("normalizeWranglerSettings clamps invalid inputs and enforces minimum 5s timeout", () => {
  const s = normalizeWranglerSettings({
    stayOpenMinutes: 0,
    stayOpenSeconds: 1,
    minTabs: -5,
    maxCorralTabs: 99999,
    badgeMode: "invalid",
    whitelist: [" github.com ", "GITHUB.COM", "", "  chrome://  "],
    lockPinned: false,
    paused: true,
  });
  assert.equal(s.stayOpenMinutes, 0);
  assert.equal(s.stayOpenSeconds, 5);
  assert.equal(getTimeoutMs(s), 5000);
  assert.equal(s.minTabs, 0);
  assert.equal(s.maxCorralTabs, 2000);
  assert.equal(s.badgeMode, "corral");
  assert.deepEqual(s.whitelist, ["github.com", "chrome://"]);
  assert.equal(s.lockPinned, false);
  assert.equal(s.paused, true);
});

test("whitelist pattern matching supports schemes, domains, subdomains, globs, and substrings safely", () => {
  // Schemes
  assert.equal(matchesWhitelistPattern("chrome://extensions", "chrome://"), true);
  assert.equal(matchesWhitelistPattern("about:blank", "about:"), true);
  assert.equal(matchesWhitelistPattern("https://chrome.google.com", "chrome://"), false);

  // Bare domain + subdomains (without false positives on sibling domain names)
  assert.equal(matchesWhitelistPattern("https://github.com/org/repo", "github.com"), true);
  assert.equal(matchesWhitelistPattern("https://gist.github.com/abc", "github.com"), true);
  assert.equal(matchesWhitelistPattern("https://evilgithub.com/phish", "github.com"), false);
  assert.equal(matchesWhitelistPattern("http://app.local:3000/page", "app.local:3000"), true);

  // Wildcard globs + special regex chars
  assert.equal(matchesWhitelistPattern("https://app.asana.com/0/123", "*.asana.com/*"), true);
  assert.equal(matchesWhitelistPattern("https://docs.google.com/document/d/1", "https://docs.google.com/*"), true);
  assert.equal(matchesWhitelistPattern("https://example.com/a+b?c=1", "example.com/a+b?c=*"), true);

  // Substring path matching
  assert.equal(matchesWhitelistPattern("https://docs.google.com/spreadsheets/d/1", "docs.google.com/spreadsheets"), true);
  assert.equal(whitelistPatternForUrl("https://www.nytimes.com/section/tech"), "nytimes.com");
  assert.equal(findMatchingWhitelistPattern("https://mail.google.com/mail/u/0/", ["about:", "mail.google.com"]), "mail.google.com");
});

test("getTabLockInfo evaluates precedence across active, manual, pinned, audible, grouped, and whitelist rules", () => {
  const settings = normalizeWranglerSettings({
    lockPinned: true,
    lockAudible: true,
    lockGrouped: true,
    whitelist: ["github.com"],
  });

  assert.equal(getTabLockInfo({ id: 1, active: true, url: "https://example.com" }, settings, []).reason, "active");
  assert.equal(getTabLockInfo({ id: 2, active: false, pinned: true, url: "https://example.com" }, settings, [2]).reason, "manual");
  assert.equal(getTabLockInfo({ id: 3, active: false, pinned: true, url: "https://example.com" }, settings, []).reason, "pinned");
  assert.equal(getTabLockInfo({ id: 4, active: false, audible: true, url: "https://example.com" }, settings, []).reason, "audible");
  assert.equal(getTabLockInfo({ id: 5, active: false, groupId: 42, url: "https://example.com" }, settings, []).reason, "grouped");
  assert.equal(getTabLockInfo({ id: 6, active: false, groupId: -1, url: "https://github.com/a" }, settings, []).reason, "whitelisted");
  assert.equal(getTabLockInfo({ id: 7, active: false, groupId: -1, url: "https://news.example.com" }, settings, []).locked, false);

  // Toggling rules off unlocks those tabs
  const relaxed = normalizeWranglerSettings({ lockPinned: false, lockAudible: false, lockGrouped: false, whitelist: [] });
  assert.equal(getTabLockInfo({ id: 3, active: false, pinned: true, audible: true, groupId: 1, url: "https://github.com" }, relaxed, []).locked, false);
});

test("selectTabsToWrangle orders oldest-inactive first and enforces minTabs strategies and pause state", () => {
  const now = 1_000_000;
  const settings = normalizeWranglerSettings({
    stayOpenMinutes: 10,
    stayOpenSeconds: 0,
    minTabs: 3,
    minTabsExcludeLocked: false,
    lockPinned: true,
    whitelist: ["keep.example"],
  });

  const tabs = [
    { id: 1, active: true, pinned: false, url: "https://active.example" },
    { id: 2, active: false, pinned: true, url: "https://pinned.example" },
    { id: 3, active: false, pinned: false, url: "https://keep.example/doc" },
    { id: 4, active: false, pinned: false, url: "https://old-a.example" },
    { id: 5, active: false, pinned: false, url: "https://old-b.example" },
    { id: 6, active: false, pinned: false, url: "https://fresh.example" },
  ];
  const lastActive = {
    "1": now,
    "2": now - 900_000,
    "3": now - 900_000,
    "4": now - 800_000, // oldest unlocked
    "5": now - 700_000, // second oldest unlocked
    "6": now - 60_000, // not expired
  };

  // Total 6 tabs, minTabs = 3 -> up to 3 closable, 2 overdue -> closes [4, 5] in oldest-first order
  const picked = selectTabsToWrangle(tabs, lastActive, settings, [], now);
  assert.deepEqual(picked.map((t) => t.id), [4, 5]);

  // If minTabs = 5 -> maxClosable = 6 - 5 = 1 -> only closes oldest tab (4)
  const capped = selectTabsToWrangle(tabs, lastActive, { ...settings, minTabs: 5 }, [], now);
  assert.deepEqual(capped.map((t) => t.id), [4]);

  // Exclude locked from minTabs: 3 unlocked tabs (4, 5, 6), minTabs = 2 -> maxClosable = 1 -> only tab 4
  const excl = selectTabsToWrangle(tabs, lastActive, { ...settings, minTabs: 2, minTabsExcludeLocked: true }, [], now);
  assert.deepEqual(excl.map((t) => t.id), [4]);

  // Paused stops automatic sweeps, but ignorePaused allows manual wrangle
  const pausedSettings = { ...settings, paused: true };
  assert.deepEqual(selectTabsToWrangle(tabs, lastActive, pausedSettings, [], now), []);
  assert.deepEqual(selectTabsToWrangle(tabs, lastActive, pausedSettings, [], now, { ignorePaused: true }).map((t) => t.id), [4, 5]);
});

test("reconcileWranglerState preserves persisted timestamps across MV3 restarts and drops closed tabs", () => {
  const state = {
    lastActive: { "10": 5000, "20": 6000, "99": 1000 },
    lockedTabIds: [20, 99],
    activeByWindow: { "1": 10 },
    totalWrangled: 12,
  };
  const openTabs = [
    { id: 10, windowId: 1, active: true },
    { id: 20, windowId: 1, active: false },
    { id: 30, windowId: 1, active: false },
  ];
  const next = reconcileWranglerState(state, openTabs, 50_000);
  assert.equal(next.lastActive["10"], 50_000); // active updated
  assert.equal(next.lastActive["20"], 6000); // inactive preserved!
  assert.equal(next.lastActive["30"], 50_000); // new tab seeded
  assert.equal("99" in next.lastActive, false); // closed tab pruned
  assert.deepEqual(next.lockedTabIds, [20]); // closed lock pruned
  assert.equal(next.totalWrangled, 12);
});

test("Corral add, dedupe, capacity limit, search, sort, and remove work accurately", () => {
  const settings = normalizeWranglerSettings({ maxCorralTabs: 10, dedupeCorral: true });
  const aOld = createCorralEntry({ id: 1, url: "https://alpha.example/page", title: "Alpha Old" }, 1000, "wrangled", "a1");
  const b = createCorralEntry({ id: 2, url: "https://beta.example/", title: "Beta" }, 2000, "wrangled", "b1");
  const aNew = createCorralEntry({ id: 3, url: "https://alpha.example/page", title: "Alpha New" }, 3000, "wrangled", "a2");
  const c = createCorralEntry({ id: 4, url: "https://gamma.example/", title: "Gamma" }, 4000, "manual", "c1");
  const d = createCorralEntry({ id: 5, url: "https://delta.example/", title: "Delta" }, 5000, "wrangled", "d1");
  const unsafe = createCorralEntry({ id: 6, url: "javascript:alert(1)", title: "Bad" }, 6000, "wrangled", "bad");
  assert.equal(unsafe, null);

  // Dedupe keeps newest Alpha (a2), drops older a1
  const corral = addCorralEntries([], [aOld, b, aNew, c, d], settings);
  assert.deepEqual(corral.map((e) => e.id), ["d1", "c1", "a2", "b1"]);

  // Capacity cap of 10 drops oldest entries when 12 unique items are added
  const many = Array.from({ length: 12 }, (_, i) =>
    createCorralEntry({ url: `https://site-${i}.example/`, title: `Site ${i}` }, 10_000 + i * 1000, "wrangled", `s${i}`),
  );
  const capped = addCorralEntries([], many, settings);
  assert.equal(capped.length, 10);
  assert.equal(capped[0].id, "s11");
  assert.equal(capped[9].id, "s2");

  // Explicit dedupe counts duplicates when dedupeCorral was off
  const rawList = [aOld, aNew, b];
  assert.equal(countCorralDuplicates(rawList), 1);
  assert.deepEqual(dedupeCorralEntries(rawList).map((e) => e.id), ["a2", "b1"]);

  // Search & sort
  assert.deepEqual(filterAndSortCorral(corral, "alpha", "closed-desc").map((e) => e.id), ["a2"]);
  assert.deepEqual(filterAndSortCorral(corral, "", "title-asc").map((e) => e.id), ["a2", "b1", "d1", "c1"]);
  assert.deepEqual(filterAndSortCorral(corral, "", "closed-asc").map((e) => e.id), ["b1", "a2", "c1", "d1"]);

  // Remove
  assert.deepEqual(removeCorralEntries(corral, ["c1"]).map((e) => e.id), ["d1", "a2", "b1"]);
});

test("export and import support TabsPlus JSON and classic Tab Wrangler JSON safely", () => {
  const settings = normalizeWranglerSettings({ stayOpenMinutes: 45, minTabs: 7, whitelist: ["github.com", "mail.google.com"] });
  const corral = [createCorralEntry({ url: "https://docs.example/spec", title: "Spec" }, 9000, "wrangled", "e1")];
  const exported = exportWranglerData(settings, corral, { totalWrangled: 42 }, 10_000);
  const roundtrip = parseWranglerImport(exported);
  assert.equal(roundtrip.source, "tabsplus");
  assert.equal(roundtrip.settings.stayOpenMinutes, 45);
  assert.equal(roundtrip.settings.minTabs, 7);
  assert.equal(roundtrip.corral.length, 1);
  assert.equal(roundtrip.totalWrangled, 42);

  // Classic Tab Wrangler export compatibility + unsafe URL filtering
  const twImport = parseWranglerImport({
    minutesInactive: 30,
    secondsInactive: 15,
    minTabs: 4,
    minTabsStrategy: "givenTabs",
    filterAudio: false,
    filterGroupedTabs: true,
    maxTabs: 500,
    purgeClosedTabs: true,
    whitelist: ["asana.com"],
    totalTabsWrangled: 120,
    savedTabs: [
      { title: "Good Tab", url: "https://example.org/work", closedAt: 8000 },
      { title: "Bad Tab", url: "javascript:void(0)", closedAt: 9000 },
    ],
  });
  assert.equal(twImport.source, "tab-wrangler");
  assert.equal(twImport.settings.stayOpenMinutes, 30);
  assert.equal(twImport.settings.stayOpenSeconds, 15);
  assert.equal(twImport.settings.minTabsExcludeLocked, true);
  assert.equal(twImport.settings.lockAudible, false);
  assert.equal(twImport.settings.lockGrouped, true);
  assert.equal(twImport.settings.maxCorralTabs, 500);
  assert.deepEqual(twImport.corral.map((e) => e.url), ["https://example.org/work"]);
  assert.equal(twImport.totalWrangled, 120);

  assert.throws(() => parseWranglerImport({ hello: "world" }));
});

test("countdown, badge, sorting, and time formatters behave predictably", () => {
  const settings = DEFAULT_WRANGLER_SETTINGS;
  const now = 1_000_000;
  const c1 = getTabCountdown({ id: 1, active: false, url: "https://a.test" }, { "1": now - 60_000 }, settings, [], now);
  assert.equal(c1.status, "counting");
  assert.equal(formatCountdown(c1.remainingMs), "19m");
  assert.equal(formatCountdown(45_000), "45s");
  assert.equal(formatCountdown(0), "Due");
  assert.equal(formatRelativeTime(now - 300_000, now), "5m ago");
  assert.equal(formatRelativeTime(now - 10_000, now), "Just now");

  assert.deepEqual(computeWranglerBadge({ badgeMode: "corral", paused: false }, 12, 5), { text: "12", color: "#315DA8" });
  assert.deepEqual(computeWranglerBadge({ badgeMode: "open", paused: false }, 0, 11), { text: "11", color: "#315DA8" });
  assert.deepEqual(computeWranglerBadge({ badgeMode: "corral", paused: true }, 0, 5), { text: "||", color: "#64748B" });
  assert.deepEqual(computeWranglerBadge({ badgeMode: "off", paused: false }, 50, 10), { text: "", color: "#315DA8" });

  const countdownMap = new Map([
    [1, { status: "locked", remainingMs: null }],
    [2, { status: "counting", remainingMs: 120_000 }],
    [3, { status: "overdue", remainingMs: 0 }],
  ]);
  const sorted = sortOpenTabs(
    [{ id: 1, title: "A" }, { id: 2, title: "B" }, { id: 3, title: "C" }],
    countdownMap,
    "closing-soon",
  );
  assert.deepEqual(sorted.map((t) => t.id), [3, 2, 1]);
});
