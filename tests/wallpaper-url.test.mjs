import { test } from "node:test";
import assert from "node:assert/strict";
import {
  classifyWallpaperUrl,
  extractImageFromHtml,
  normalizeUrlWallpapers,
  parseOEmbedResponse,
  parseRedditResponse,
  parseWallhavenResponse,
  parseWikimediaResponse,
  upgradeImageResolution,
  validateWallpaperInputUrl,
} from "../src/wallpaper-url.js";
import { normalizeDashboard } from "../src/dashboard.js";

test("validateWallpaperInputUrl accepts http(s) URLs and rejects unsafe schemes and credentials", () => {
  assert.equal(
    validateWallpaperInputUrl("https://images.unsplash.com/photo-12345"),
    "https://images.unsplash.com/photo-12345",
  );
  assert.equal(
    validateWallpaperInputUrl("unsplash.com/photos/mountain-view-abc123"),
    "https://unsplash.com/photos/mountain-view-abc123",
  );
  assert.throws(() => validateWallpaperInputUrl("javascript:alert(1)"), /Only http/);
  assert.throws(() => validateWallpaperInputUrl("file:///Users/me/pic.png"), /Only http/);
  assert.throws(() => validateWallpaperInputUrl("data:image/png;base64,AAAA"), /Only http/);
  assert.throws(() => validateWallpaperInputUrl("https://user:pass@example.com/pic.jpg"), /credentials/);
  assert.throws(() => validateWallpaperInputUrl("not a url"), /valid/);
});

test("classifyWallpaperUrl routes popular image-sharing sites and direct image URLs accurately", () => {
  // Direct Unsplash CDN + resolution upgrade
  const unsplashCdn = classifyWallpaperUrl("https://images.unsplash.com/photo-1500?w=400&h=300&fit=crop");
  assert.equal(unsplashCdn.kind, "direct");
  assert.equal(unsplashCdn.site, "Unsplash");
  assert.match(unsplashCdn.candidateUrls[0], /w=2400/);
  assert.doesNotMatch(unsplashCdn.candidateUrls[0], /h=300/);

  // Unsplash page URL
  const unsplashPage = classifyWallpaperUrl("https://unsplash.com/photos/snowy-mountain-peak-AbCdEf12345");
  assert.equal(unsplashPage.kind, "fetch");
  assert.equal(unsplashPage.site, "Unsplash");
  assert.match(unsplashPage.oembedUrl, /unsplash\.com\/oembed/);
  assert.equal(unsplashPage.titleHint, "Snowy Mountain Peak");

  // Pexels photo page -> deterministic CDN URL
  const pexels = classifyWallpaperUrl("https://www.pexels.com/photo/ocean-waves-at-sunset-1234567/");
  assert.equal(pexels.kind, "direct-or-fetch");
  assert.equal(pexels.site, "Pexels");
  assert.match(pexels.candidateUrls[0], /images\.pexels\.com\/photos\/1234567\/pexels-photo-1234567\.jpeg/);

  // Pixabay photo & illustration pages
  assert.equal(classifyWallpaperUrl("https://pixabay.com/photos/forest-mist-987654/").site, "Pixabay");
  assert.equal(classifyWallpaperUrl("https://pixabay.com/illustrations/abstract-art-111222/").site, "Pixabay");

  // Imgur single vs gallery vs direct
  const imgurSingle = classifyWallpaperUrl("https://imgur.com/AbC1234");
  assert.equal(imgurSingle.kind, "direct-or-fetch");
  assert.equal(imgurSingle.candidateUrls[0], "https://i.imgur.com/AbC1234.jpg");
  assert.equal(classifyWallpaperUrl("https://imgur.com/gallery/cool-wallpapers-xyz").kind, "fetch");
  assert.equal(classifyWallpaperUrl("https://imgur.com/a/album123").kind, "fetch");
  assert.equal(classifyWallpaperUrl("https://i.imgur.com/AbC1234.png").kind, "direct");

  // Wikimedia Commons
  const wiki = classifyWallpaperUrl("https://commons.wikimedia.org/wiki/File:Starry_Night.jpg");
  assert.equal(wiki.kind, "wikimedia");
  assert.match(wiki.apiUrl, /origin=\*/);
  assert.deepEqual(wiki.origins, []);

  // Wallhaven
  const wh = classifyWallpaperUrl("https://wallhaven.cc/w/ab12cd");
  assert.equal(wh.kind, "wallhaven");
  assert.equal(wh.apiUrl, "https://wallhaven.cc/api/v1/w/ab12cd");
  assert.equal(wh.candidateUrls[0], "https://w.wallhaven.cc/full/ab/wallhaven-ab12cd.jpg");

  // Flickr, Reddit, Pinterest, DeviantArt
  assert.equal(classifyWallpaperUrl("https://www.flickr.com/photos/user/555555").kind, "oembed-or-fetch");
  assert.equal(classifyWallpaperUrl("https://www.reddit.com/r/EarthPorn/comments/abc123/glacier/").kind, "reddit");
  assert.equal(classifyWallpaperUrl("https://www.pinterest.com/pin/123456789/").kind, "fetch");
  assert.equal(classifyWallpaperUrl("https://www.deviantart.com/artist/art/Skyline-999").kind, "oembed-or-fetch");

  // Generic direct extension vs extensionless probe-or-fetch
  assert.equal(classifyWallpaperUrl("https://cdn.example.net/wallpapers/aurora.webp").kind, "direct");
  assert.equal(classifyWallpaperUrl("https://picsum.photos/2560/1440").kind, "probe-or-fetch");
});

test("Wikimedia, Wallhaven, oEmbed, and Reddit response parsers extract high-res images and metadata", () => {
  const wiki = parseWikimediaResponse(
    {
      query: {
        pages: {
          "1": {
            title: "File:Alpine_Lake.jpg",
            imageinfo: [
              {
                url: "https://upload.wikimedia.org/wikipedia/commons/a/ab/Alpine_Lake.jpg",
                thumburl: "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Alpine_Lake.jpg/2560px-Alpine_Lake.jpg",
                extmetadata: {
                  ObjectName: { value: "Alpine Lake at Dawn" },
                  Artist: { value: "<a href='x'>Jane Photographer</a>" },
                },
              },
            ],
          },
        },
      },
    },
    "https://commons.wikimedia.org/wiki/File:Alpine_Lake.jpg",
  );
  assert.equal(wiki.imageUrl, "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Alpine_Lake.jpg/2560px-Alpine_Lake.jpg");
  assert.equal(wiki.title, "Alpine Lake at Dawn");
  assert.equal(wiki.author, "Jane Photographer");

  const wh = parseWallhavenResponse(
    { data: { id: "ab12cd", path: "https://w.wallhaven.cc/full/ab/wallhaven-ab12cd.png", resolution: "3840x2160", uploader: { username: "skyline" } } },
    "https://wallhaven.cc/w/ab12cd",
  );
  assert.equal(wh.imageUrl, "https://w.wallhaven.cc/full/ab/wallhaven-ab12cd.png");
  assert.equal(wh.author, "skyline");

  const oembed = parseOEmbedResponse(
    { type: "photo", url: "https://live.staticflickr.com/123/photo_b.jpg", title: "Sunset &amp; Sea", author_name: "Alex" },
    "https://www.flickr.com/photos/alex/123",
    "Flickr",
  );
  assert.equal(oembed.imageUrl, "https://live.staticflickr.com/123/photo_b.jpg");
  assert.equal(oembed.title, "Sunset & Sea");
  assert.equal(oembed.author, "Alex");

  const reddit = parseRedditResponse(
    [{ data: { children: [{ data: { title: "Dolomites", author: "hiker", url_overridden_by_dest: "https://i.redd.it/xyz123.jpg" } }] } }],
    "https://www.reddit.com/r/EarthPorn/comments/1/dolomites/",
  );
  assert.equal(reddit.imageUrl, "https://i.redd.it/xyz123.jpg");
  assert.equal(reddit.author, "u/hiker");
});

test("extractImageFromHtml resolves JSON-LD, OpenGraph, Twitter Card, link[rel=image_src], and upgrades Unsplash URLs", () => {
  const ogHtml = `
    <html><head>
      <title>Misty Forest | Unsplash</title>
      <meta property="og:image" content="https://images.unsplash.com/photo-999?w=1000&amp;fit=crop&amp;h=630" />
      <meta name="author" content="Casey Photo" />
    </head></html>`;
  const fromOg = extractImageFromHtml(ogHtml, "https://unsplash.com/photos/misty-forest-123", "Unsplash");
  assert.match(fromOg.imageUrl, /^https:\/\/images\.unsplash\.com\/photo-999\?/);
  assert.match(fromOg.imageUrl, /w=2400/);
  assert.equal(fromOg.title, "Misty Forest");
  assert.equal(fromOg.author, "Casey Photo");

  const jsonLdHtml = `
    <html><head>
      <script type="application/ld+json">
        {"@type":"ImageObject","name":"Desert Dunes","contentUrl":"/media/dunes.jpg","author":{"name":"Sam"}}
      </script>
    </head></html>`;
  const fromLd = extractImageFromHtml(jsonLdHtml, "https://gallery.example/photo/1", "gallery.example");
  assert.equal(fromLd.imageUrl, "https://gallery.example/media/dunes.jpg");
  assert.equal(fromLd.title, "Desert Dunes");
  assert.equal(fromLd.author, "Sam");

  const linkSrcHtml = `<html><head><link rel="image_src" href="https://cdn.example/pic.png" /></head></html>`;
  assert.equal(extractImageFromHtml(linkSrcHtml, "https://example.org/p").imageUrl, "https://cdn.example/pic.png");

  // Rejects unsafe meta image URLs
  const unsafeHtml = `<html><head><meta property="og:image" content="javascript:alert(1)" /></head></html>`;
  assert.equal(extractImageFromHtml(unsafeHtml, "https://example.org/p"), null);

  // Resolution upgrade helper for Pixabay
  assert.equal(
    upgradeImageResolution("https://cdn.pixabay.com/photo/2025/01/01/tree_640.jpg"),
    "https://cdn.pixabay.com/photo/2025/01/01/tree_1280.jpg",
  );
});

test("dashboard normalizes saved urlWallpapers and rejects invalid URL wallpaper entries", () => {
  const list = normalizeUrlWallpapers([
    { id: "ok-1", imageUrl: "https://cdn.example/a.jpg", title: "Aurora" },
    { id: "dup", imageUrl: "https://cdn.example/a.jpg", title: "Duplicate" },
    { id: "bad", imageUrl: "javascript:alert(1)", title: "Bad" },
  ]);
  assert.equal(list.length, 1);
  assert.equal(list[0].id, "ok-1");

  const d = normalizeDashboard({
    wallpaper: "url",
    activeUrlWallpaperId: "ok-1",
    urlWallpapers: [{ id: "ok-1", imageUrl: "https://cdn.example/a.jpg", title: "Aurora" }],
  });
  assert.equal(d.wallpaper, "url");
  assert.equal(d.activeUrlWallpaperId, "ok-1");

  // Falls back to adaptive if url wallpaper list is empty
  const empty = normalizeDashboard({ wallpaper: "url", urlWallpapers: [] });
  assert.equal(empty.wallpaper, "adaptive");
});
