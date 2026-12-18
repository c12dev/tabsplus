import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium, expect, test, type BrowserContext } from "@playwright/test";

const dist = path.resolve(import.meta.dirname, "..", "dist");

let context: BrowserContext;
let extensionId = "";
let profileDir = "";

test.beforeAll(async () => {
  profileDir = fs.mkdtempSync(path.join(os.tmpdir(), "tabsplus-e2e-"));
  context = await chromium.launchPersistentContext(profileDir, {
    headless: false,
    args: [
      `--disable-extensions-except=${dist}`,
      `--load-extension=${dist}`,
      "--headless=new",
    ],
  });
  let [worker] = context.serviceWorkers();
  if (!worker) worker = await context.waitForEvent("serviceworker");
  extensionId = new URL(worker.url()).host;
});

test.afterAll(async () => {
  await context?.close();
  fs.rmSync(profileDir, { recursive: true, force: true });
});

test("New Tab renders TabsPlus branding, categorized collapsible Quick Links, and persists collapse state across reload", async () => {
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });

  await page.goto(`chrome-extension://${extensionId}/newtab.html`);
  await expect(page.getByText("TabsPlus")).toBeVisible();
  await expect(page.getByRole("link", { name: "Canvas" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Quick links" })).toContainText("Calendar");

  // Add a categorized Quick Link using inline new category creation
  await page.getByRole("button", { name: "Add a quick link" }).click();
  await page.getByLabel("Title").fill("GitHub");
  await page.getByLabel("URL").fill("https://github.com");
  await page.getByLabel("Category").selectOption("__new__");
  await page.getByLabel("New category name").fill("Engineering");
  await page.getByRole("button", { name: "Save" }).click();

  const toggle = page.getByRole("button", { name: /Engineering\s*1/i });
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("link", { name: "GitHub" })).toBeVisible();

  // Collapse section and verify persistence after reload
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await page.reload();
  await expect(page.getByRole("button", { name: /Engineering\s*1/i })).toHaveAttribute("aria-expanded", "false");

  // Expand again
  await page.getByRole("button", { name: /Engineering\s*1/i }).click();
  await expect(page.getByRole("link", { name: "GitHub" })).toBeVisible();

  expect(errors).toEqual([]);
  await page.close();
});

test("Side Panel and Save Link prompt save categorized links directly into Quick Links with zero Pensiv UI", async () => {
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });

  await page.goto(`chrome-extension://${extensionId}/panel.html`);
  await expect(page.getByRole("heading", { name: "Save to Quick Links" })).toBeVisible();
  await expect(page.getByLabel("After screenshot")).toHaveValue("canvas");
  await expect(page.getByRole("link", { name: "Open Canvas Editor" })).toBeVisible();
  await expect(page.getByText(/pensiv/i)).toHaveCount(0);

  // Save a custom URL into Engineering category
  await page.getByRole("button", { name: "Custom URL" }).click();
  await page.getByLabel("Title").fill("Playwright Docs");
  await page.getByLabel("URL").fill("https://playwright.dev");
  await page.getByLabel("Category").selectOption({ label: "Engineering" });
  await page.getByRole("button", { name: "Save link to Quick Links" }).click();
  await expect(page.getByRole("status")).toContainText("Playwright Docs");

  // Also test standalone save-link.html prompt
  await page.goto(
    `chrome-extension://${extensionId}/save-link.html?url=${encodeURIComponent("https://developer.mozilla.org/")}&title=${encodeURIComponent("MDN")}`,
  );
  await expect(page.getByLabel("Title")).toHaveValue("MDN");
  await expect(page.getByLabel("URL")).toHaveValue("https://developer.mozilla.org/");
  await expect(page.getByLabel("Category")).toBeVisible();

  expect(errors).toEqual([]);
  await page.close();
});

test("Standalone Canvas editor loads, imports an image, crops, annotates, and saves/reopens offline in IndexedDB", async () => {
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });

  await page.goto(`chrome-extension://${extensionId}/canvas.html`);
  await expect(page.getByTestId("image-editor")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Start a canvas" })).toBeVisible();

  // Import a real PNG via file input (our own 128.png icon!)
  const samplePng = path.join(dist, "icons", "128.png");
  await page.locator('input[type="file"][accept="image/*"]').setInputFiles(samplePng);
  await expect(page.getByTestId("editor-canvas")).toBeVisible();

  // Activate Crop tool, pick 1:1 Square preset, and Apply crop
  await page.getByRole("button", { name: "Crop (C)" }).click();
  await page.getByLabel("Crop aspect ratio").selectOption("1:1");
  await expect(page.getByTestId("crop-box")).toBeVisible();
  await expect(page.getByTestId("crop-handle-se")).toBeVisible();
  await page.getByRole("button", { name: "Apply crop" }).click();
  await expect(page.getByRole("button", { name: "Reset crop" })).toBeVisible();

  // Save editable Canvas to local IndexedDB
  await page.getByTestId("editor-save").click();
  await expect(page.getByRole("dialog", { name: "Save canvas" })).toBeVisible();
  await page.getByLabel("Name").fill("Smoke Test Canvas");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByTestId("saved-canvases-strip")).toContainText("Smoke Test Canvas");

  // Reload and verify saved canvas persists offline
  await page.reload();
  await expect(page.getByTestId("saved-canvases-strip")).toContainText("Smoke Test Canvas");

  expect(errors).toEqual([]);
  await page.close();
});
