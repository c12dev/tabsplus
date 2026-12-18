import * as React from "react";
import { createRoot } from "react-dom/client";
import { createPortal } from "react-dom";
import { followTheme } from "../theme";
import { getStickyDisplayTitle, type StickyNote } from "./stickies-model";
import {
  createNewSticky,
  duplicateStickyById,
  openStickyPopout,
  patchStickyNote,
  permanentlyDeleteStickyById,
  restoreStickyById,
  trashStickyById,
  useStickyNote,
} from "./stickies-store";
import { openStickyPiPWindow, supportsDocumentPiP } from "./pip-helper";
import { StickySurface } from "./StickySurface";
import "../tokens.css";
import "../rich-text/fonts.css";
import "../rich-text/rich-text.css";
import "./stickies.css";

const ROLLED_UP_WINDOW_HEIGHT = 76;

function parseNoteId(search: string): string | null {
  return new URLSearchParams(search).get("id");
}

function StickyPopoutApp() {
  const [noteId, setNoteId] = React.useState<string | null>(() => parseNoteId(location.search));
  const { note, collections, loading } = useStickyNote(noteId);
  const [pipPortal, setPipPortal] = React.useState<{ win: Window; container: HTMLElement } | null>(null);
  const boundsTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  // If opened without an ?id=, automatically create a fresh Sticky and update the URL
  React.useEffect(() => {
    if (noteId) return;
    let cancelled = false;
    void createNewSticky().then((created) => {
      if (cancelled) return;
      setNoteId(created.id);
      try {
        history.replaceState(null, "", `?id=${encodeURIComponent(created.id)}`);
      } catch {
        // ignore
      }
    });
    return () => {
      cancelled = true;
    };
  }, [noteId]);

  React.useEffect(() => {
    if (note) {
      document.title = `${getStickyDisplayTitle(note)} — Stickies`;
    } else {
      document.title = "Stickies — TabsPlus";
    }
  }, [note]);

  // Remember floating window size & position
  React.useEffect(() => {
    if (!note) return;
    const persistBounds = () => {
      const width = window.outerWidth || 340;
      const height = window.outerHeight || 380;
      const left = Number.isFinite(window.screenX) ? window.screenX : undefined;
      const top = Number.isFinite(window.screenY) ? window.screenY : undefined;
      void patchStickyNote(note.id, {
        windowBounds: {
          ...note.windowBounds,
          width,
          height,
          left,
          top,
          ...(!note.collapsed && height >= 160 ? { expandedHeight: height } : {}),
        },
      });
    };

    const onResize = () => {
      if (boundsTimerRef.current) clearTimeout(boundsTimerRef.current);
      boundsTimerRef.current = setTimeout(persistBounds, 350);
    };
    window.addEventListener("resize", onResize);
    window.addEventListener("beforeunload", persistBounds);
    return () => {
      if (boundsTimerRef.current) clearTimeout(boundsTimerRef.current);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("beforeunload", persistBounds);
    };
  }, [note?.id, note?.collapsed]);

  const handleToggleCollapse = async (nextCollapsed: boolean) => {
    if (!note) return;
    const currentHeight = window.outerHeight || note.windowBounds?.height || 380;
    const expandedHeight = nextCollapsed
      ? Math.max(220, currentHeight)
      : note.windowBounds?.expandedHeight ?? 380;

    await patchStickyNote(note.id, {
      collapsed: nextCollapsed,
      windowBounds: {
        ...note.windowBounds,
        width: window.outerWidth || note.windowBounds?.width || 340,
        height: nextCollapsed ? ROLLED_UP_WINDOW_HEIGHT : expandedHeight,
        expandedHeight,
        left: Number.isFinite(window.screenX) ? window.screenX : note.windowBounds?.left,
        top: Number.isFinite(window.screenY) ? window.screenY : note.windowBounds?.top,
      },
    });

    // Resize the Chrome popup window itself to roll up like macOS Stickies!
    if (typeof globalThis.chrome?.windows?.getCurrent === "function") {
      try {
        const win = await chrome.windows.getCurrent();
        if (win.id !== undefined && win.type === "popup") {
          await chrome.windows.update(win.id, {
            height: nextCollapsed ? ROLLED_UP_WINDOW_HEIGHT : expandedHeight,
          });
        }
      } catch {
        // ignore if not a resizable popup window
      }
    }
  };

  const handleAlwaysOnTop = async (currentNote: StickyNote) => {
    if (!supportsDocumentPiP()) return;
    try {
      const pipWin = await openStickyPiPWindow({
        width: currentNote.windowBounds?.width ?? 340,
        height: currentNote.collapsed ? ROLLED_UP_WINDOW_HEIGHT : currentNote.windowBounds?.height ?? 380,
        title: `${getStickyDisplayTitle(currentNote)} — Stickies`,
      });
      const container = pipWin.document.createElement("div");
      container.className = "st-popout-root";
      pipWin.document.body.appendChild(container);
      pipWin.addEventListener("pagehide", () => setPipPortal(null));
      setPipPortal({ win: pipWin, container });
    } catch {
      // ignore if user cancelled PiP
    }
  };

  if (loading) {
    return <div className="st-popout-loading">Loading sticky…</div>;
  }

  if (!note) {
    return (
      <div className="st-popout-empty">
        <p>This sticky note was deleted.</p>
        <button
          type="button"
          className="p-btn primary"
          onClick={() => {
            void createNewSticky().then((created) => {
              setNoteId(created.id);
              history.replaceState(null, "", `?id=${encodeURIComponent(created.id)}`);
            });
          }}
        >
          New Sticky
        </button>
      </div>
    );
  }

  return (
    <main className="st-popout-root" data-testid="sticky-popout-root">
      <StickySurface
        note={note}
        collections={collections}
        mode="popout"
        onPatch={(patch) => void patchStickyNote(note.id, patch)}
        onToggleCollapse={(next) => void handleToggleCollapse(next)}
        onDuplicate={() => {
          void duplicateStickyById(note.id).then((copy) => {
            if (copy) void openStickyPopout(copy.id);
          });
        }}
        onNewSticky={() => {
          void createNewSticky({ collectionId: note.collectionId, theme: note.theme }).then((created) => {
            void openStickyPopout(created.id);
          });
        }}
        onFloatAlwaysOnTop={supportsDocumentPiP() ? () => void handleAlwaysOnTop(note) : undefined}
        onTrash={() => void trashStickyById(note.id)}
        onRestore={() => void restoreStickyById(note.id)}
        onDeleteForever={() => {
          void permanentlyDeleteStickyById(note.id).then(() => window.close());
        }}
      />

      {pipPortal &&
        createPortal(
          <StickySurface
            note={note}
            collections={collections}
            mode="pip"
            onPatch={(patch) => void patchStickyNote(note.id, patch)}
          />,
          pipPortal.container,
        )}
    </main>
  );
}

followTheme();
createRoot(document.getElementById("root")!).render(<StickyPopoutApp />);
