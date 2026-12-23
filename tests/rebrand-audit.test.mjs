import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");

function walk(dir, results = []) {
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (["node_modules", ".git", "artifacts", "test-results"].includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, results);
    else results.push(full);
  }
  return results;
}

test("source, assets, scripts, and built dist contain zero Pensiv or companion-server references", () => {
  const dirsToCheck = [
    path.join(root, "src"),
    path.join(root, "assets"),
    path.join(root, "scripts"),
    path.join(root, "dist"),
  ];
  const rootFiles = [
    "package.json",
    "README.md",
    "newtab.html",
    "panel.html",
    "popup.html",
    "display.html",
    "page-images.html",
    "canvas.html",
    "save-link.html",
    "sticky.html",
  ].map((name) => path.join(root, name));

  const files = [...rootFiles, ...dirsToCheck.flatMap((dir) => walk(dir))].filter((file) =>
    /\.(ts|tsx|js|mjs|cjs|json|html|css|md|svg)$/i.test(file),
  );

  const forbidden = [
    /\bpensiv\b/i,
    /\bniffl/i,
    /nativeMessaging/i,
    /connectNative/i,
    /127\.0\.0\.1/,
    /browser-connection\.json/i,
    /meeting-call/i,
    /com\.t2digitalsolutions/i,
  ];

  const violations = [];
  for (const file of files) {
    if (!fs.existsSync(file)) continue;
    const content = fs.readFileSync(file, "utf8");
    for (const pattern of forbidden) {
      if (pattern.test(content)) {
        violations.push(`${path.relative(root, file)} matched ${pattern}`);
      }
    }
  }

  assert.deepEqual(violations, [], `Found forbidden leftover references:\n${violations.join("\n")}`);
});

test("source and assets contain zero unsafe DOM/code execution sinks (innerHTML, eval, new Function)", () => {
  const dirsToCheck = [path.join(root, "src"), path.join(root, "assets")];
  const files = dirsToCheck
    .flatMap((dir) => walk(dir))
    .filter((file) => /\.(ts|tsx|js|mjs|cjs)$/i.test(file));

  const unsafePatterns = [
    /\.innerHTML\s*=/,
    /\.outerHTML\s*=/,
    /dangerouslySetInnerHTML/,
    /\beval\s*\(/,
    /new\s+Function\s*\(/,
    /document\.write\s*\(/,
  ];

  const violations = [];
  for (const file of files) {
    const content = fs.readFileSync(file, "utf8");
    for (const pattern of unsafePatterns) {
      if (pattern.test(content)) {
        violations.push(`${path.relative(root, file)} matched ${pattern}`);
      }
    }
  }

  assert.deepEqual(violations, [], `Found unsafe DOM/eval sinks:\n${violations.join("\n")}`);
});

test("dist/manifest.json is valid MV3 and meets Chrome Web Store requirements", () => {
  const distDir = path.join(root, "dist");
  const manifestPath = path.join(distDir, "manifest.json");
  assert.ok(fs.existsSync(manifestPath), "dist/manifest.json must exist (run pnpm build first)");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));

  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.name, "TabsPlus");
  assert.ok(manifest.name.length <= 75, `name exceeds CWS 75-char limit (${manifest.name.length})`);
  assert.equal(manifest.short_name, "Tabs+");
  assert.ok(manifest.short_name.length <= 12, `short_name exceeds 12-char limit (${manifest.short_name.length})`);
  assert.ok(
    typeof manifest.description === "string" && manifest.description.length > 0 && manifest.description.length <= 132,
    `manifest description must be 1..132 chars for Chrome Web Store (got ${manifest.description?.length})`,
  );
  assert.equal(manifest.permissions.includes("nativeMessaging"), false);
  assert.equal(
    (manifest.host_permissions || []).some((h) => /127\.0\.0\.1|localhost|<all_urls>|^\*|https?:\/\/\*/i.test(h)),
    false,
    "Avoid broad or localhost mandatory host_permissions; use activeTab + optional_host_permissions",
  );
  assert.deepEqual(manifest.optional_host_permissions, ["https://*/*", "http://*/*"]);
  assert.equal(fs.existsSync(path.join(distDir, "icons", "logo.svg")), false, "Dev SVG source should not be shipped in dist/");

  const requiredFiles = [
    manifest.background.service_worker,
    manifest.chrome_url_overrides.newtab,
    manifest.action.default_popup,
    manifest.side_panel.default_path,
    "canvas.html",
    "canvas.js",
    "save-link.html",
    "save-link.js",
    "sticky.html",
    "sticky.js",
    "display.html",
    "page-images.html",
    "privacy.html",
    ...Object.values(manifest.icons),
    ...Object.values(manifest.action.default_icon),
  ];

  for (const rel of requiredFiles) {
    const abs = path.join(distDir, rel);
    assert.ok(fs.existsSync(abs), `Missing built file: dist/${rel}`);
    assert.ok(fs.statSync(abs).size > 0, `Empty built file: dist/${rel}`);
  }
});
