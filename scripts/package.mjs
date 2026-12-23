import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve(import.meta.dirname, "..");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

const manifest = {
  manifest_version: 3,
  name: "TabsPlus",
  short_name: "Tabs+",
  version: pkg.version,
  description:
    "Calm New Tab with categorized Quick Links, floating Stickies, Tab Wrangler, screenshots, and a built-in Canvas image editor.",
  minimum_chrome_version: "116",
  permissions: [
    "sidePanel",
    "storage",
    "contextMenus",
    "activeTab",
    "scripting",
    "tabs",
    "search",
    "alarms",
  ],
  optional_permissions: ["downloads"],
  optional_host_permissions: ["https://*/*", "http://*/*"],
  chrome_url_overrides: { newtab: "newtab.html" },
  options_ui: { page: "newtab.html#settings", open_in_tab: true },
  background: { service_worker: "background.js", type: "module" },
  action: {
    default_title: "TabsPlus — Quick Links, Tab Wrangler & Canvas",
    default_popup: "popup.html",
    default_icon: {
      16: "icons/16.png",
      32: "icons/32.png",
    },
  },
  side_panel: { default_path: "panel.html" },
  icons: {
    16: "icons/16.png",
    32: "icons/32.png",
    48: "icons/48.png",
    128: "icons/128.png",
  },
  commands: {
    "open-tabsplus": { description: "Open the TabsPlus side panel" },
    "save-quick-link": { description: "Save the active tab to Quick Links" },
    "new-sticky": { description: "Open a new floating Sticky note" },
    "annotate-area": { description: "Capture an area and open it in TabsPlus Canvas" },
    "wrangler-toggle-lock": { description: "Lock or unlock the active tab in Tab Wrangler" },
    "wrangler-toggle-pause": { description: "Pause or resume Tab Wrangler auto-closing" },
    "wrangler-wrangle-now": { description: "Close inactive tabs to the Tab Corral now" },
  },
  content_security_policy: {
    extension_pages: "script-src 'self'; object-src 'none'; base-uri 'none'",
  },
};

const dist = path.join(root, "dist");
fs.mkdirSync(dist, { recursive: true });
fs.cpSync(path.join(root, "assets"), dist, {
  recursive: true,
  filter: (src) => !src.endsWith(`${path.sep}logo.svg`) && !path.basename(src).startsWith("."),
});
fs.writeFileSync(
  path.join(dist, "manifest.json"),
  JSON.stringify(manifest, null, 2) + "\n",
);

if (process.argv.includes("--zip")) {
  const directory = path.join(root, "artifacts");
  fs.mkdirSync(directory, { recursive: true });
  const file = path.join(directory, `tabsplus-chrome-${pkg.version}.zip`);
  fs.rmSync(file, { force: true });
  execFileSync("zip", ["-qr", file, ".", "-x", "*.DS_Store", "__MACOSX/*"], { cwd: dist });
  process.stdout.write(`${file}\n`);
}
