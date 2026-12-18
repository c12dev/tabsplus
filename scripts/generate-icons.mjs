import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const root = path.resolve(import.meta.dirname, "..");
const iconsDir = path.join(root, "assets", "icons");
const svg = fs.readFileSync(path.join(iconsDir, "logo.svg"), "utf8");
const sizes = [16, 32, 48, 128];

const browser = await chromium.launch();
try {
  for (const size of sizes) {
    const page = await browser.newPage({
      viewport: { width: size, height: size },
      deviceScaleFactor: 1,
    });
    await page.setContent(
      `<!doctype html><html><body style="margin:0;padding:0;background:transparent;overflow:hidden;width:${size}px;height:${size}px;">${svg.replace(/width="256"\s+height="256"/, `width="${size}" height="${size}"`)}</body></html>`,
    );
    await page.screenshot({
      path: path.join(iconsDir, `${size}.png`),
      omitBackground: true,
    });
    await page.close();
  }
  console.log(`Generated TabsPlus PNG icons (${sizes.join(", ")}) in ${iconsDir}`);
} finally {
  await browser.close();
}
