# TabsPlus

**TabsPlus** is a completely standalone Chrome Manifest V3 extension combining:

1. **Calm New Tab with Categorized Quick Links**: Light/Dark/System modes, 5 color palettes, adaptive & custom wallpapers (including Wallpaper URL resolver), web search (Chrome default / Google / Google AI), optional ZIP-code weather (°F default), and Quick Links with **collapsible category sections** plus uncategorized top tiles.
2. **One-Click Save Links to Quick Links**: Save any active tab, clicked link, or open/wrangled tab into Quick Links with an interactive **Category prompt** (choose an existing category, create a new category inline, or leave uncategorized).
3. **Tab Wrangler & Open Tabs Manager**: Live inactivity countdowns, automatic tab wrangling into the searchable Tab Corral, manual/pinned/audio/group/domain whitelist locks, Tab Sessions save & restore, duplicate tab cleanup, and JSON backup import/export.
4. **Screenshots, Screen Recording & Full Standalone Canvas Image Editor**: Capture the visible viewport, an interactive area, a scrolling container, a full stitched page, page images, or a shared screen/tab recording — and annotate, crop, redact, pixelate, add numbered steps, text boxes, cards, sections, connectors, and export (PNG / JPEG / WebP) or copy to clipboard completely offline in **TabsPlus Canvas** with local IndexedDB project persistence.

## Setup & Build

```sh
pnpm install
pnpm build
```

## Load unpacked in Chrome

1. Open `chrome://extensions` in Google Chrome.
2. Enable **Developer mode** (top right).
3. Click **Load unpacked** and select the generated `dist/` folder in this repository.

## Checks

```sh
pnpm typecheck
pnpm test:unit
pnpm build
pnpm zip
```
