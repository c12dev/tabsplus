# Chrome Web Store Submission Guide

Use this reference when submitting `artifacts/tabsplus-chrome-<version>.zip` (`pnpm zip`) in the Chrome Web Store Developer Dashboard.

## Single Purpose Description

> TabsPlus replaces the Chrome New Tab with a calm, local-first browser workspace uniting categorized Quick Links, rich floating Stickies, automatic Tab Wrangler cleanup, and offline screenshot capture & Canvas annotation.

## Manifest Summary

- **Name:** `TabsPlus` (8 chars)
- **Short Name:** `Tabs+` (5 chars)
- **Manifest Description:** `Calm New Tab with categorized Quick Links, floating Stickies, Tab Wrangler, screenshots, and a built-in Canvas image editor.` (124 / 132 chars)
- **Minimum Chrome Version:** `116`
- **Remote Code:** **No** — all JavaScript, CSS, and fonts (`@fontsource/*`) are bundled inside the extension package.

## Permission Justifications

Copy these into the **Privacy practices → Permission justifications** form in the Developer Dashboard:

| Permission | Justification |
| --- | --- |
| `sidePanel` | Opens the TabsPlus Side Panel so users can save links, trigger screenshots, manage floating Stickies, and control Tab Wrangler alongside any webpage. |
| `storage` | Saves user preferences, Quick Links, categories, Tab Wrangler rules, Tab Corral history, and saved tab sessions locally in `chrome.storage.local` and temporary capture handoffs in `chrome.storage.session`. |
| `contextMenus` | Provides right-click actions to save a page or link to Quick Links, save highlighted text to a Sticky note, capture a page area, or open a webpage image in TabsPlus Canvas. |
| `activeTab` | Grants temporary, user-initiated access to the currently active tab when the user invokes screenshot capture (visible area, region, scrolling container, full page), page image inspection, or context menu actions from the toolbar popup, keyboard shortcut, or right-click menu. |
| `scripting` | Injects TabsPlus's local area selector, scrolling-container picker, and page-image collector scripts strictly on user action to perform area/container/full-page screenshots and list images on the active page. |
| `tabs` | Powers the Open Tabs manager, duplicate tab detection, Tab Sessions save/restore, and Tab Wrangler inactivity tracking and auto-closing into the Tab Corral. |
| `search` | Executes user-submitted queries from the New Tab search bar using the user's configured Chrome default search engine (`chrome.search.query`). |
| `alarms` | Runs the periodic background check (`chrome.alarms`) for Tab Wrangler so inactive tabs are closed on schedule without keeping a persistent background page alive. |
| `downloads` *(optional)* | Requested only when the user clicks "Download selected" in Page Images to download multiple images individually instead of as a ZIP archive. |
| `optional_host_permissions` (`https://*/*`, `http://*/*`) | Never requested at install time. Requested per-origin only when the user initiates a capture from the Side Panel (where `activeTab` is not granted), pastes a non-CDN Wallpaper page URL to resolve its image metadata, or explicitly grants access to import/bundle a cross-origin image into Canvas or ZIP. |
| `chrome_url_overrides.newtab` | Replaces the Chrome New Tab page with the TabsPlus workspace (clock, search, categorized Quick Links, Stickies, and Open Tabs/Wrangler drawer). |

## Privacy Practices & Data Usage Disclosures

- **Does TabsPlus collect or transmit user data to developer servers?** **No.** All Quick Links, Stickies, Tab Wrangler state, sessions, screenshots, and Canvas projects remain strictly local in Chrome storage and IndexedDB.
- **External network requests (all optional or user-initiated):**
  - **Open-Meteo** (`geocoding-api.open-meteo.com`, `api.open-meteo.com`): Only when the user opts in to Weather and enters a ZIP code or city.
  - **Google Favicon service** (`www.google.com/s2/favicons`): Requests site icons by domain (with `no-referrer`) for saved Quick Links.
  - **User-pasted Wallpaper URLs**: Only when the user pastes a URL to resolve a wallpaper image (fetched with `credentials: "omit"` and `referrerPolicy: "no-referrer"`).
  - **Search**: Only when the user submits a search query.
- **Privacy Policy URL:** Host `assets/privacy.html` at a stable public HTTPS URL (for example via GitHub Pages) and paste that URL into the Chrome Web Store Privacy Policy field.

## Store Listing Asset Checklist

Before clicking **Submit for review**, prepare these visual assets in the Developer Dashboard:

- [ ] **Store icon:** `assets/icons/128.png` (128×128 PNG, already generated)
- [ ] **Screenshots:** 1–5 screenshots at `1280×800` (or `640×400`), PNG/JPEG (24-bit, no alpha) showcasing:
  1. Calm New Tab with Categorized Quick Links & Wallpaper
  2. Rich Floating Stickies + Collections & Pop-out Sync
  3. Tab Wrangler & Tab Corral drawer
  4. TabsPlus Canvas image editor (annotations, crop, rich text)
  5. Side Panel / Action Popup
- [ ] **Small promotional tile:** `440×280` PNG/JPEG (no alpha)
- [ ] **Hosted Privacy Policy URL:** Public HTTPS link to `assets/privacy.html`
- [ ] **Support email / homepage URL** verified in Developer Dashboard Account tab
