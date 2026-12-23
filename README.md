# TabsPlus

**TabsPlus** is a standalone Chrome Manifest V3 extension combining:

1. **Calm New Tab with Categorized Quick Links**: Light/Dark/System modes, 5 color palettes, adaptive, uploaded & URL-resolved wallpapers, web search (Chrome default / Google / Google AI), optional opt-in ZIP-code weather (°F default), and Quick Links with **collapsible category sections** plus uncategorized top tiles.
2. **Rich Floating Stickies**: Apple-style color-themed Stickies with collapsible collections, bundled offline fonts, rich formatting (Tiptap checklists, lists, headings, highlights), title-bar roll-up, floating pop-out windows, Always-on-Top Document Picture-in-Picture, and live sync across all TabsPlus views.
3. **One-Click Save Links to Quick Links**: Save any active tab, right-clicked link, or open/wrangled tab into Quick Links with an interactive **Category prompt** (choose an existing category, create a new category inline, or leave uncategorized).
4. **Tab Wrangler & Open Tabs Manager**: Live inactivity countdowns, automatic tab wrangling into the searchable Tab Corral, manual/pinned/audio/group/domain whitelist locks, Tab Sessions save & restore, duplicate tab cleanup, and JSON backup import/export.
5. **Screenshots, Screen Recording & Built-in Canvas Image Editor**: Capture the visible viewport, an interactive area, a scrolling container, a full stitched page, page images, or a shared screen/tab recording — and annotate, crop, redact, pixelate, add numbered steps, rich text boxes, sections, connectors, and export (PNG / JPEG / WebP) or copy to clipboard completely offline in **TabsPlus Canvas** with local IndexedDB project persistence.

## Setup & Build

```sh
pnpm install
pnpm build
```

## Load unpacked in Chrome

1. Open `chrome://extensions` in Google Chrome.
2. Enable **Developer mode** (top right).
3. Click **Load unpacked** and select the generated `dist/` folder in this repository.

## Checks & Packaging

```sh
pnpm typecheck
pnpm test:unit
pnpm test:e2e
pnpm build
pnpm zip
```

For Chrome Web Store submission notes (permission justifications, privacy disclosures, and store listing checklist), see [docs/chrome-web-store.md](docs/chrome-web-store.md).
