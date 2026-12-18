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

test("Unified Canvas Text tool supports Tiptap rich text, bundled Google Fonts, border/padding, crop-style handles, zero number boxes, and taint-free export", async () => {
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });

  await page.goto(`chrome-extension://${extensionId}/canvas.html`);
  await expect(page.getByRole("button", { name: "Text (T)" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Text card/i })).toHaveCount(0);

  // Activate unified Text tool and verify zero number inputs in Text box controls
  await page.getByRole("button", { name: "Text (T)" }).click();
  const barControls = page.getByTestId("text-box-controls");
  await expect(barControls).toBeVisible();
  await expect(barControls.locator('input[type="number"]')).toHaveCount(0);

  // Open rich-text editor from empty state CTA
  await page.getByRole("button", { name: "Add text" }).click();
  const dialog = page.getByTestId("canvas-text-editor-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('input[type="number"]')).toHaveCount(0);

  // Pick bundled Google Font and confirm each option renders in its own typeface
  await dialog.getByTestId("canvas-font-picker").click();
  const fontMenu = dialog.getByTestId("canvas-font-picker-menu");
  const fontOptions = fontMenu.getByRole("option");
  await expect(fontOptions).toHaveCount(10);
  const playfairOption = fontMenu.getByRole("option", { name: "Playfair Display" });
  const optionFontFamily = await playfairOption.evaluate((el) => getComputedStyle(el).fontFamily);
  expect(optionFontFamily).toContain("Playfair Display");
  await playfairOption.click();

  // Set border preset, border color, padding, and solid fill
  await dialog.getByTestId("fill-preset-solid").click();
  await dialog.getByTestId("border-preset-medium").click();
  await dialog.getByTestId("border-color-input").fill("#e5484d");
  await dialog.getByTestId("padding-preset-spacious").click();

  // Enter rich formatted text with Tiptap (Bold + text)
  await dialog.getByTestId("rt-bold").click();
  const editor = dialog.getByRole("textbox", { name: "Canvas rich text editor" });
  await editor.click();
  await page.keyboard.type("Unified Rich Text");
  await page.keyboard.press("Enter");
  await dialog.getByTestId("rt-task-list").click();
  await page.keyboard.type("Shipped offline fonts");

  await dialog.getByRole("button", { name: "Apply" }).click();
  await expect(dialog).toBeHidden();

  // Verify selected Text box renders all 8 crop-style direct manipulation handles
  const frame = page.getByTestId("text-box-frame");
  await expect(frame).toBeVisible();
  for (const h of ["nw", "n", "ne", "e", "se", "s", "sw", "w"]) {
    await expect(page.getByTestId(`text-handle-${h}`)).toBeVisible();
  }

  // Drag the bottom-right crop-style handle to resize the Text box directly on canvas
  const beforeBox = (await frame.boundingBox())!;
  const seHandle = page.getByTestId("text-handle-se");
  const seBox = (await seHandle.boundingBox())!;
  await page.mouse.move(seBox.x + seBox.width / 2, seBox.y + seBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(seBox.x + 80, seBox.y + 50, { steps: 5 });
  await page.mouse.up();
  const afterBox = (await frame.boundingBox())!;
  expect(afterBox.width).toBeGreaterThan(beforeBox.width + 20);
  expect(afterBox.height).toBeGreaterThan(beforeBox.height + 15);

  // Verify live canvas export renders cleanly with zero tainting errors (PNG blob succeeds)
  await page.getByRole("button", { name: "Download image" }).click();
  await expect(page.getByRole("dialog", { name: "Download image" })).toBeVisible();
  await expect(page.getByTestId("export-crop-preview")).toBeVisible();
  const canvasDataUrlLen = await page.getByTestId("editor-canvas").evaluate((el) => {
    const c = el as HTMLCanvasElement;
    return c.toDataURL("image/png").length;
  });
  expect(canvasDataUrlLen).toBeGreaterThan(500);

  expect(errors).toEqual([]);
  await page.close();
});

test("Stickies supports collections like Quick Links, rich text, bundled Google Fonts, border/padding, roll-up, and real-time pop-out sync", async () => {
  const newTab = await context.newPage();
  const errors: string[] = [];
  newTab.on("pageerror", (e) => errors.push(e.message));
  newTab.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });

  await newTab.goto(`chrome-extension://${extensionId}/newtab.html`);
  await expect(newTab.getByTestId("stickies-section")).toBeVisible();

  // Create a named collection matching Quick Links ergonomics
  await newTab.getByTestId("new-collection-btn").click();
  await newTab.getByLabel("Collection name").fill("Work");
  await newTab.getByRole("button", { name: "Create", exact: true }).click();

  // Add a Sticky directly inside the Work collection
  const addInWork = newTab.getByRole("button", { name: "New Sticky in Work" });
  await expect(addInWork).toBeVisible();
  await addInWork.click();

  const stickyCard = newTab.locator('[data-testid^="sticky-note-"]').first();
  await expect(stickyCard).toBeVisible();
  const stickyTestId = (await stickyCard.getAttribute("data-testid"))!;
  const noteId = stickyTestId.replace("sticky-note-", "");

  // Edit title and rich Tiptap body
  const titleInput = stickyCard.getByLabel("Sticky title");
  await titleInput.fill("Sprint Notes");
  await titleInput.blur();

  const richBox = stickyCard.getByRole("textbox", { name: /Sticky note editor/i });
  await richBox.click();
  await newTab.keyboard.type("Initial sticky body");
  await newTab.waitForTimeout(250);

  // Open style popover: verify zero number inputs, pick bundled Google Font, border, padding, and theme color
  await newTab.getByTestId(`sticky-style-btn-${noteId}`).click();
  const stylePopover = newTab.getByTestId(`sticky-style-popover-${noteId}`);
  await expect(stylePopover).toBeVisible();
  await expect(stylePopover.locator('input[type="number"]')).toHaveCount(0);

  await stylePopover.getByTestId("sticky-theme-blue").click();
  await stylePopover.getByTestId("sticky-font-picker").click();
  const stickyFontMenu = stylePopover.getByTestId("sticky-font-picker-menu");
  await expect(stickyFontMenu.getByRole("option")).toHaveCount(10);
  await stickyFontMenu.getByRole("option", { name: "JetBrains Mono" }).click();
  await stylePopover.getByTestId("border-preset-thick").click();
  await stylePopover.getByTestId("padding-preset-spacious").click();
  await expect(stickyCard).toHaveAttribute("data-sticky-theme", "blue");

  // Verify Apple Stickies roll-up to title bar and expand
  await newTab.getByTestId(`sticky-collapse-${noteId}`).click();
  await expect(stickyCard).toHaveAttribute("data-sticky-collapsed", "true");
  await expect(newTab.getByTestId(`sticky-body-${noteId}`)).toHaveCount(0);
  await newTab.getByTestId(`sticky-collapse-${noteId}`).click();
  await expect(stickyCard).toHaveAttribute("data-sticky-collapsed", "false");
  await expect(newTab.getByTestId(`sticky-body-${noteId}`)).toBeVisible();

  // Open the floating pop-out Sticky window route and verify real-time bidirectional sync
  const popout = await context.newPage();
  popout.on("pageerror", (e) => errors.push(e.message));
  popout.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });

  await popout.goto(`chrome-extension://${extensionId}/sticky.html?id=${encodeURIComponent(noteId)}`);
  await expect(popout.getByTestId("sticky-popout-root")).toBeVisible();
  await expect(popout.getByLabel("Sticky title")).toHaveValue("Sprint Notes");
  await expect(popout.getByRole("textbox", { name: /Sticky note editor/i })).toContainText("Initial sticky body");

  // Edit title & theme in the popped-out Sticky -> verify live sync to New Tab without reload!
  const popTitle = popout.getByLabel("Sticky title");
  await popTitle.fill("Synced From Popout");
  await popTitle.blur();
  await popout.getByTestId(`sticky-style-btn-${noteId}`).click();
  await popout.getByTestId("sticky-theme-green").click();

  await expect(newTab.getByLabel("Sticky title")).toHaveValue("Synced From Popout", { timeout: 5000 });
  await expect(stickyCard).toHaveAttribute("data-sticky-theme", "green", { timeout: 5000 });

  // Edit body in New Tab -> verify live sync back to popped-out Sticky without reload!
  const ntEditor = stickyCard.getByRole("textbox", { name: /Sticky note editor/i });
  await ntEditor.click();
  await newTab.keyboard.type(" + live sync!");
  await expect(popout.getByRole("textbox", { name: /Sticky note editor/i })).toContainText("live sync!", { timeout: 5000 });

  // Also check Side Panel shows the Stickies card with our synced sticky
  const panelPage = await context.newPage();
  panelPage.on("pageerror", (e) => errors.push(e.message));
  panelPage.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  await panelPage.goto(`chrome-extension://${extensionId}/panel.html`);
  await expect(panelPage.getByRole("heading", { name: "Stickies" })).toBeVisible();
  await expect(panelPage.getByText("Synced From Popout")).toBeVisible();

  expect(errors).toEqual([]);
  await panelPage.close();
  await popout.close();
  await newTab.close();
});
