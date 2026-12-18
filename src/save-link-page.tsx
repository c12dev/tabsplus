import * as React from "react";
import { createRoot } from "react-dom/client";
import { BrandWordmark } from "./BrandMark";
import { SaveLinkForm, type SaveLinkSubmission } from "./SaveLinkPrompt";
import { saveQuickLinkToStorage, useQuickLinks } from "./quick-links-storage";
import { followTheme } from "./theme";
import "./style.css";

type PendingLink = {
  title: string;
  url: string;
};

function SaveLinkPage() {
  const { links, categories } = useQuickLinks();
  const [initial, setInitial] = React.useState<PendingLink>({ title: "", url: "" });
  const [loaded, setLoaded] = React.useState(false);
  const [status, setStatus] = React.useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    const params = new URLSearchParams(location.search);
    const key = params.get("key");
    const directUrl = params.get("url") || "";
    const directTitle = params.get("title") || "";

    if (key && key.startsWith("saveLink:") && globalThis.chrome?.storage?.session) {
      void chrome.storage.session.get(key).then((stored) => {
        const entry = stored[key] as PendingLink | undefined;
        if (entry?.url) {
          setInitial({ title: entry.title || "", url: entry.url });
          void chrome.storage.session.remove(key).catch(() => {});
        } else {
          setInitial({ title: directTitle, url: directUrl });
        }
        setLoaded(true);
      });
      return;
    }

    if (directUrl) {
      setInitial({ title: directTitle, url: directUrl });
      setLoaded(true);
      return;
    }

    if (typeof globalThis.chrome?.tabs?.query === "function") {
      void chrome.tabs
        .query({ active: true, lastFocusedWindow: true })
        .then(([active]) => {
          if (active?.url && /^https?:\/\//i.test(active.url)) {
            setInitial({ title: active.title || "", url: active.url });
          }
          setLoaded(true);
        })
        .catch(() => setLoaded(true));
    } else {
      setLoaded(true);
    }
  }, []);

  const handleSubmit = async (submission: SaveLinkSubmission) => {
    setBusy(true);
    setStatus(null);
    try {
      const res = await saveQuickLinkToStorage({
        title: submission.title,
        url: submission.url,
        categoryId: submission.categoryId,
        newCategoryName: submission.newCategoryName,
        updateDuplicate: true,
      });
      const catName = res.link.categoryId
        ? res.dashboard.categories.find((c) => c.id === res.link.categoryId)?.name
        : null;
      const where = catName ? `"${catName}"` : "Quick Links";
      setStatus({
        ok: true,
        text:
          res.status === "updated-duplicate"
            ? `Updated link in ${where}.`
            : `Saved to ${where}.`,
      });
      setTimeout(() => {
        window.close();
      }, 650);
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="panel-root">
      <header className="panel-header">
        <BrandWordmark size={22} />
        <a className="p-btn ghost" href="newtab.html" target="_blank" rel="noreferrer">
          New Tab
        </a>
      </header>

      <section className="card" aria-label="Save link to Quick Links">
        <h1 className="card-title">Save to Quick Links</h1>
        {loaded ? (
          <SaveLinkForm
            initialTitle={initial.title}
            initialUrl={initial.url}
            categories={categories}
            existingLinks={links}
            submitLabel="Save link"
            autoFocusField={initial.url ? "category" : "url"}
            busy={busy}
            onSubmit={handleSubmit}
            onCancel={() => window.close()}
          />
        ) : (
          <p style={{ margin: 0, color: "var(--fg-muted)" }}>Loading link details…</p>
        )}
      </section>

      {status && (
        <p role={status.ok ? "status" : "alert"} className={`receipt ${status.ok ? "ok" : "error"}`}>
          {status.text}
        </p>
      )}
    </main>
  );
}

followTheme();
createRoot(document.getElementById("root")!).render(<SaveLinkPage />);
