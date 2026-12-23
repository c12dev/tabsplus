import * as React from "react";
import { createRoot } from "react-dom/client";
import { zipBlobs } from "./image-zip.js";
import { downloadFile, ensureOriginsPermission } from "./utils";
import { getCaptureSettings } from "./capture-settings";
import { fetchImage } from "./capture";
import type { PageImageJob } from "./pageframe";
import { BrandWordmark } from "./BrandMark";
import { followTheme } from "./theme";
import "./tokens.css";

function PageImages() {
  const key = new URLSearchParams(location.search).get("key") || "";
  const [job, setJob] = React.useState<PageImageJob | null>();
  const [chosen, setChosen] = React.useState<string[]>([]);
  const [bundle, setBundle] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [result, setResult] = React.useState("");

  React.useEffect(() => {
    void getCaptureSettings().then((settings) => setBundle(settings.imageZip));
  }, []);

  React.useEffect(() => {
    if (!key.startsWith("pageImages:")) {
      setJob(null);
      return;
    }
    void chrome.storage.session.get(key).then((value) => {
      const entry = value[key] as PageImageJob | undefined;
      setJob(entry && entry.deadline > Date.now() ? entry : null);
    });
  }, [key]);

  const downloadSelected = async () => {
    setBusy(true);
    setResult("");
    try {
      if (bundle && chosen.length > 1) {
        if (!(await ensureOriginsPermission(chosen))) {
          setResult("Allow access to the selected image sites to bundle them as a ZIP.");
          return;
        }
        const files = [];
        let total = 0;
        for (const [index, url] of chosen.entries()) {
          const blob = await fetchImage(url, Math.min(25 * 1024 * 1024, 100 * 1024 * 1024 - total));
          const ext = blob.type.split("/")[1]?.replace(/[^a-z0-9]/gi, "").slice(0, 8) || "png";
          files.push({ name: `image-${index + 1}.${ext}`, data: await blob.arrayBuffer() });
          total += blob.size;
        }
        downloadFile(await zipBlobs(files), "page-images.zip");
        setResult(`Downloaded ${files.length} images as a ZIP.`);
        return;
      }
      if (!(await chrome.permissions.request({ permissions: ["downloads"] }))) {
        setResult("Chrome needs download permission for this action.");
        return;
      }
      let completed = 0;
      let lastError = "";
      for (const url of chosen) {
        try {
          await chrome.downloads.download({ url });
          completed++;
        } catch (cause) {
          lastError = cause instanceof Error ? cause.message : "An image could not be downloaded.";
        }
      }
      setResult(`Started downloads for ${completed} of ${chosen.length} images.${lastError ? ` ${lastError}` : ""}`);
    } catch (cause) {
      setResult(cause instanceof Error ? cause.message : "This action failed.");
    } finally {
      setBusy(false);
    }
  };

  const editInCanvas = async (url: string) => {
    setBusy(true);
    setResult("");
    try {
      if (!(await ensureOriginsPermission([url]))) {
        setResult("Allow access to this image host to open it in TabsPlus Canvas.");
        return;
      }
      const reply = await chrome.runtime.sendMessage({
        type: "capture.openPageImageInCanvas",
        key,
        url,
      });
      if (!reply?.ok) throw new Error(reply?.error || "Could not open the image in Canvas.");
      setResult("Opened image in TabsPlus Canvas.");
    } catch (cause) {
      setResult(cause instanceof Error ? cause.message : "Could not open the image.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main style={{ maxWidth: 1180, margin: "0 auto", padding: "24px 28px 48px" }}>
      <header style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 20 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <BrandWordmark size={24} />
          <span style={{ color: "var(--fg-muted)" }}>· Page images</span>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <a className="p-btn ghost" href="canvas.html" style={{ textDecoration: "none" }}>
            Canvas
          </a>
          <a className="p-btn ghost" href="newtab.html" style={{ textDecoration: "none" }}>
            New Tab
          </a>
        </div>
      </header>

      {job === undefined ? (
        <p role="status">Loading images…</p>
      ) : !job ? (
        <p style={{ color: "var(--fg-2)" }}>
          This image list has expired. Open the source page and choose Find images on this page again.
        </p>
      ) : (
        <>
          <h1 style={{ fontSize: 20, margin: "0 0 12px" }}>{job.title}</h1>
          {!job.images.length ? (
            <p style={{ color: "var(--fg-2)" }}>No images were found on this page.</p>
          ) : (
            <>
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, marginBottom: 14 }}>
                <button
                  className="p-btn"
                  disabled={busy}
                  onClick={() => setChosen(chosen.length ? [] : job.images.map((image) => image.url))}
                >
                  {chosen.length ? "Clear selection" : "Select all"}
                </button>
                <button className="p-btn primary" disabled={busy || !chosen.length} onClick={() => void downloadSelected()}>
                  Download selected
                </button>
                <label
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    marginLeft: 8,
                    fontSize: 12.5,
                    color: "var(--fg-2)",
                  }}
                >
                  <input type="checkbox" checked={bundle} onChange={(e) => setBundle(e.target.checked)} />
                  Bundle multiple as ZIP
                </label>
              </div>
              <p role="status" style={{ fontSize: 12.5, color: "var(--fg-2)", margin: "0 0 16px" }}>
                {result || `${chosen.length} of ${job.images.length} selected`}
              </p>
              <ul
                style={{
                  listStyle: "none",
                  padding: 0,
                  margin: 0,
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))",
                  gap: 12,
                }}
              >
                {job.images.map((image, index) => (
                  <li
                    key={image.url}
                    style={{
                      background: "var(--surface-raised)",
                      border: "1px solid var(--border-subtle)",
                      borderRadius: 12,
                      padding: 10,
                      display: "flex",
                      flexDirection: "column",
                      gap: 8,
                    }}
                  >
                    <label style={{ display: "flex", flexDirection: "column", gap: 6, cursor: "pointer" }}>
                      <img
                        src={image.url}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        alt=""
                        style={{
                          width: "100%",
                          height: 140,
                          objectFit: "contain",
                          background: "var(--surface-sunken)",
                          borderRadius: 8,
                        }}
                      />
                      <span style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, overflowWrap: "anywhere" }}>
                        <input
                          type="checkbox"
                          disabled={busy}
                          checked={chosen.includes(image.url)}
                          onChange={(event) => {
                            const checked = event.target.checked;
                            setChosen((current) =>
                              checked ? [...current, image.url] : current.filter((url) => url !== image.url),
                            );
                          }}
                        />
                        {image.alt || `Image ${index + 1}`}
                      </span>
                    </label>
                    <div style={{ display: "flex", gap: 6, marginTop: "auto" }}>
                      <button
                        className="p-btn"
                        style={{ flex: 1 }}
                        disabled={busy}
                        onClick={() => void editInCanvas(image.url)}
                      >
                        Edit in Canvas
                      </button>
                      <a
                        className="p-btn ghost"
                        style={{ textDecoration: "none" }}
                        href={image.url}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Open
                      </a>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </main>
  );
}

followTheme();
createRoot(document.getElementById("root")!).render(<PageImages />);
