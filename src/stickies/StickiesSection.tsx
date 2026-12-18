import * as React from "react";
import { createPortal } from "react-dom";
import {
  ChevronDown,
  FolderPlus,
  Pencil,
  Pin,
  Plus,
  Search,
  StickyNote as StickyIcon,
  Trash2,
  X,
} from "lucide-react";
import {
  MAX_COLLECTION_NAME,
  STICKY_THEMES,
  filterStickies,
  getStickyDisplayTitle,
  type StickyCollection,
  type StickyNote,
  type StickyThemeId,
} from "./stickies-model";
import {
  createNewSticky,
  createNewStickyCollection,
  deleteStickyCollectionById,
  duplicateStickyById,
  emptyStickyTrash,
  openStickyPopout,
  patchStickyNote,
  permanentlyDeleteStickyById,
  renameStickyCollectionById,
  restoreStickyById,
  toggleStickyCollectionById,
  trashStickyById,
  useStickiesStore,
} from "./stickies-store";
import { openStickyPiPWindow, supportsDocumentPiP } from "./pip-helper";
import { StickySurface } from "./StickySurface";

type ModalState =
  | null
  | { kind: "new-collection" }
  | { kind: "rename-collection"; collection: StickyCollection }
  | { kind: "delete-collection"; collection: StickyCollection; noteCount: number };

interface ActivePiP {
  noteId: string;
  win: Window;
  container: HTMLElement;
}

export function StickiesSection({ compact = false }: { compact?: boolean }) {
  const { notes, collections } = useStickiesStore();
  const [query, setQuery] = React.useState("");
  const [themeFilter, setThemeFilter] = React.useState<StickyThemeId | "all">("all");
  const [collectionFilter, setCollectionFilter] = React.useState<string>("all");
  const [pinnedOnly, setPinnedOnly] = React.useState(false);
  const [showTrash, setShowTrash] = React.useState(false);
  const [modal, setModal] = React.useState<ModalState>(null);
  const [colNameInput, setColNameInput] = React.useState("");
  const [colError, setColError] = React.useState("");
  const [undoTrashId, setUndoTrashId] = React.useState<string | null>(null);
  const [activePiP, setActivePiP] = React.useState<ActivePiP | null>(null);

  const activeNotes = React.useMemo(() => notes.filter((n) => n.trashedAt === null), [notes]);
  const trashedNotes = React.useMemo(() => notes.filter((n) => n.trashedAt !== null), [notes]);

  const filteredNotes = React.useMemo(
    () =>
      filterStickies(notes, collections, {
        query,
        theme: themeFilter,
        collectionId: collectionFilter,
        pinnedOnly,
        onlyTrashed: showTrash,
      }),
    [notes, collections, query, themeFilter, collectionFilter, pinnedOnly, showTrash],
  );

  const uncategorizedNotes = React.useMemo(
    () => filteredNotes.filter((n) => !n.collectionId),
    [filteredNotes],
  );

  const hasFilters =
    query.trim().length > 0 ||
    themeFilter !== "all" ||
    collectionFilter !== "all" ||
    pinnedOnly;

  const handleCreateSticky = async (collectionId: string | null = null) => {
    setShowTrash(false);
    await createNewSticky({
      collectionId,
      theme: themeFilter !== "all" ? themeFilter : "yellow",
    });
  };

  const handleTrashSticky = async (noteId: string) => {
    await trashStickyById(noteId);
    setUndoTrashId(noteId);
  };

  const handleFloatAlwaysOnTop = async (note: StickyNote) => {
    if (!supportsDocumentPiP()) {
      await openStickyPopout(note.id);
      return;
    }
    try {
      if (activePiP) {
        try {
          activePiP.win.close();
        } catch {
          // ignore
        }
      }
      const pipWin = await openStickyPiPWindow({
        width: note.windowBounds?.width ?? 340,
        height: note.collapsed ? 74 : note.windowBounds?.height ?? 380,
        title: `${getStickyDisplayTitle(note)} — Stickies`,
      });
      const container = pipWin.document.createElement("div");
      container.className = "st-popout-root";
      pipWin.document.body.appendChild(container);
      pipWin.addEventListener("pagehide", () => {
        setActivePiP((cur) => (cur?.win === pipWin ? null : cur));
      });
      setActivePiP({ noteId: note.id, win: pipWin, container });
    } catch {
      await openStickyPopout(note.id);
    }
  };

  const handleCollectionSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setColError("");
    try {
      if (modal?.kind === "new-collection") {
        const res = await createNewStickyCollection(colNameInput);
        if (!res.created) {
          setColError(`A collection named "${res.collection.name}" already exists.`);
          return;
        }
        setModal(null);
      } else if (modal?.kind === "rename-collection") {
        await renameStickyCollectionById(modal.collection.id, colNameInput);
        setModal(null);
      }
    } catch (cause) {
      setColError(cause instanceof Error ? cause.message : "Could not save collection.");
    }
  };

  const renderCard = (note: StickyNote) => (
    <StickySurface
      key={note.id}
      note={note}
      collections={collections}
      mode="card"
      onPatch={(patch) => void patchStickyNote(note.id, patch)}
      onDuplicate={() => void duplicateStickyById(note.id)}
      onTrash={() => void handleTrashSticky(note.id)}
      onRestore={() => void restoreStickyById(note.id)}
      onDeleteForever={() => void permanentlyDeleteStickyById(note.id)}
      onPopOut={() => void openStickyPopout(note.id)}
      onFloatAlwaysOnTop={() => void handleFloatAlwaysOnTop(note)}
    />
  );

  const pipNote = activePiP ? notes.find((n) => n.id === activePiP.noteId) ?? null : null;

  return (
    <section
      id="stickies"
      className={`st-section ${compact ? "is-compact" : ""}`}
      aria-label="Stickies"
      data-testid="stickies-section"
    >
      {/* Top Bar */}
      <div className="st-topbar">
        <div className="st-topbar-title">
          <StickyIcon size={16} aria-hidden="true" />
          <h2>Stickies</h2>
          <span className="ql-cat-badge" aria-label={`${activeNotes.length} stickies`}>
            {activeNotes.length}
          </span>
        </div>

        <div className="st-topbar-actions">
          <button
            type="button"
            className="p-btn primary"
            data-testid="new-sticky-btn"
            onClick={() => void handleCreateSticky(null)}
          >
            <Plus size={14} />
            <span>New Sticky</span>
          </button>

          <button
            type="button"
            className="ql-new-cat-btn"
            data-testid="new-collection-btn"
            onClick={() => {
              setColNameInput("");
              setColError("");
              setModal({ kind: "new-collection" });
            }}
          >
            <FolderPlus size={13} />
            <span>New collection</span>
          </button>

          {(trashedNotes.length > 0 || showTrash) && (
            <button
              type="button"
              className={`ql-new-cat-btn ${showTrash ? "is-active" : ""}`}
              data-testid="stickies-trash-toggle"
              onClick={() => setShowTrash((v) => !v)}
            >
              <Trash2 size={13} />
              <span>Trash ({trashedNotes.length})</span>
            </button>
          )}
        </div>
      </div>

      {/* Search & Filter Bar */}
      {(activeNotes.length > 0 || collections.length > 0 || showTrash) && (
        <div className="st-filterbar" aria-label="Filter stickies">
          <label className="st-search-box">
            <Search size={13} aria-hidden="true" />
            <input
              type="search"
              placeholder="Search stickies…"
              aria-label="Search stickies"
              data-testid="stickies-search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            {query && (
              <button
                type="button"
                className="st-clear-search"
                aria-label="Clear search"
                onClick={() => setQuery("")}
              >
                <X size={12} />
              </button>
            )}
          </label>

          <div className="st-filter-pills">
            <div className="st-color-filters" role="group" aria-label="Filter by sticky color">
              <button
                type="button"
                className={`st-filter-chip ${themeFilter === "all" ? "is-active" : ""}`}
                onClick={() => setThemeFilter("all")}
              >
                All
              </button>
              {STICKY_THEMES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className={`st-theme-dot sm ${themeFilter === t.id ? "is-selected" : ""}`}
                  style={{ background: t.swatch }}
                  title={`Filter ${t.name}`}
                  aria-label={`Filter by ${t.name}`}
                  aria-pressed={themeFilter === t.id}
                  onClick={() => setThemeFilter((cur) => (cur === t.id ? "all" : t.id))}
                />
              ))}
            </div>

            {collections.length > 0 && !showTrash && (
              <select
                className="st-filter-select"
                aria-label="Filter by collection"
                value={collectionFilter}
                onChange={(event) => setCollectionFilter(event.target.value)}
              >
                <option value="all">All collections</option>
                <option value="uncategorized">Stickies (Uncategorized)</option>
                {collections.map((col) => (
                  <option key={col.id} value={col.id}>
                    {col.name}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              className={`st-filter-chip ${pinnedOnly ? "is-active" : ""}`}
              aria-pressed={pinnedOnly}
              onClick={() => setPinnedOnly((v) => !v)}
            >
              <Pin size={11} />
              <span>Pinned</span>
            </button>
          </div>
        </div>
      )}

      {/* Undo Trash Banner */}
      {undoTrashId && (
        <div className="st-undo-banner" role="status">
          <span>Sticky moved to Trash.</span>
          <button
            type="button"
            className="ql-inline-btn"
            onClick={() => {
              void restoreStickyById(undoTrashId);
              setUndoTrashId(null);
            }}
          >
            Undo
          </button>
          <button
            type="button"
            className="st-clear-search"
            aria-label="Dismiss"
            onClick={() => setUndoTrashId(null)}
          >
            <X size={12} />
          </button>
        </div>
      )}

      {/* Trash View */}
      {showTrash ? (
        <div className="st-trash-wrap" data-testid="stickies-trash-view">
          <div className="st-trash-header">
            <span>Trashed Stickies ({filteredNotes.length})</span>
            {trashedNotes.length > 0 && (
              <button
                type="button"
                className="p-btn ghost danger"
                onClick={() => void emptyStickyTrash()}
              >
                Empty Trash
              </button>
            )}
          </div>
          {filteredNotes.length === 0 ? (
            <p className="st-empty-hint">Trash is empty.</p>
          ) : (
            <div className="st-grid">{filteredNotes.map(renderCard)}</div>
          )}
        </div>
      ) : (
        <>
          {/* Main Uncategorized "Stickies" Area */}
          {uncategorizedNotes.length > 0 ? (
            <div className="st-grid" data-testid="stickies-main-grid">
              {uncategorizedNotes.map(renderCard)}
            </div>
          ) : activeNotes.length === 0 && collections.length === 0 ? (
            <div className="st-empty-card">
              <p>Keep floating Apple-style Stickies right here or popped out over any tab.</p>
              <button
                type="button"
                className="p-btn primary"
                onClick={() => void handleCreateSticky(null)}
              >
                <Plus size={14} />
                <span>Create your first Sticky</span>
              </button>
            </div>
          ) : hasFilters && filteredNotes.length === 0 ? (
            <p className="st-empty-hint">No stickies match your current filter.</p>
          ) : null}

          {/* Collapsible Named Collections (Matching Quick Links Ergonomics) */}
          {collections.length > 0 && (
            <div className="ql-categories st-collections" aria-label="Sticky collections">
              {collections.map((collection) => {
                if (collectionFilter !== "all" && collectionFilter !== collection.id) {
                  return null;
                }
                const colNotes = filteredNotes.filter((n) => n.collectionId === collection.id);
                const totalInCol = activeNotes.filter((n) => n.collectionId === collection.id).length;
                const panelId = `st-col-panel-${collection.id}`;
                return (
                  <section
                    key={collection.id}
                    className={`ql-cat-section st-col-section ${collection.collapsed ? "is-collapsed" : "is-expanded"}`}
                    aria-label={collection.name}
                    data-testid={`sticky-collection-${collection.id}`}
                  >
                    <div className="ql-cat-header">
                      <button
                        type="button"
                        className="ql-cat-toggle"
                        aria-expanded={!collection.collapsed}
                        aria-controls={panelId}
                        onClick={() => void toggleStickyCollectionById(collection.id)}
                      >
                        <ChevronDown size={14} className="ql-cat-chevron" aria-hidden="true" />
                        <span className="ql-cat-name">{collection.name}</span>
                        <span className="ql-cat-badge" aria-label={`${colNotes.length} stickies`}>
                          {colNotes.length}
                        </span>
                      </button>

                      <div className="ql-cat-actions">
                        <button
                          type="button"
                          className="ql-cat-action"
                          aria-label={`New Sticky in ${collection.name}`}
                          data-testid={`new-sticky-in-${collection.id}`}
                          onClick={() => void handleCreateSticky(collection.id)}
                        >
                          + New Sticky
                        </button>
                        <button
                          type="button"
                          className="ql-cat-action icon-only"
                          aria-label={`Rename ${collection.name}`}
                          title="Rename collection"
                          onClick={() => {
                            setColNameInput(collection.name);
                            setColError("");
                            setModal({ kind: "rename-collection", collection });
                          }}
                        >
                          <Pencil size={12} />
                        </button>
                        <button
                          type="button"
                          className="ql-cat-action icon-only danger"
                          aria-label={`Delete ${collection.name}`}
                          title="Delete collection"
                          onClick={() =>
                            setModal({
                              kind: "delete-collection",
                              collection,
                              noteCount: totalInCol,
                            })
                          }
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>

                    {!collection.collapsed && (
                      <div id={panelId} className="ql-cat-body st-col-body">
                        {colNotes.length === 0 ? (
                          <p className="ql-cat-empty">
                            No stickies in {collection.name} yet.{" "}
                            <button
                              type="button"
                              className="ql-inline-btn"
                              onClick={() => void handleCreateSticky(collection.id)}
                            >
                              Add one
                            </button>
                          </p>
                        ) : (
                          <div className="st-grid">{colNotes.map(renderCard)}</div>
                        )}
                      </div>
                    )}
                  </section>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Document Picture-in-Picture Portal ("Always on Top") */}
      {activePiP &&
        pipNote &&
        createPortal(
          <StickySurface
            note={pipNote}
            collections={collections}
            mode="pip"
            onPatch={(patch) => void patchStickyNote(pipNote.id, patch)}
            onDuplicate={() => void duplicateStickyById(pipNote.id)}
            onTrash={() => {
              void handleTrashSticky(pipNote.id);
              try {
                activePiP.win.close();
              } catch {
                // ignore
              }
            }}
          />,
          activePiP.container,
        )}

      {/* Create / Rename Collection Modal */}
      {(modal?.kind === "new-collection" || modal?.kind === "rename-collection") && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={modal.kind === "new-collection" ? "New sticky collection" : "Rename sticky collection"}
          onClick={(event) => {
            if (event.target === event.currentTarget) setModal(null);
          }}
        >
          <form className="modal-card" onSubmit={(e) => void handleCollectionSubmit(e)}>
            <h2>{modal.kind === "new-collection" ? "New collection" : "Rename collection"}</h2>
            <div className="field-stack">
              <label htmlFor="st-col-name-input">Collection name</label>
              <input
                id="st-col-name-input"
                className="p-input"
                autoFocus
                required
                maxLength={MAX_COLLECTION_NAME}
                placeholder="e.g. Daily, Ideas, Meetings"
                value={colNameInput}
                onChange={(event) => setColNameInput(event.target.value)}
              />
            </div>
            {colError && (
              <p role="alert" className="drawer-status error" style={{ margin: 0 }}>
                {colError}
              </p>
            )}
            <div className="save-link-actions">
              <div />
              <div className="save-link-actions-right">
                <button type="button" className="p-btn" onClick={() => setModal(null)}>
                  Cancel
                </button>
                <button type="submit" className="p-btn primary">
                  {modal.kind === "new-collection" ? "Create" : "Rename"}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Delete Collection Confirmation Modal */}
      {modal?.kind === "delete-collection" && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={`Delete ${modal.collection.name}`}
          onClick={(event) => {
            if (event.target === event.currentTarget) setModal(null);
          }}
        >
          <div className="modal-card">
            <h2>Delete “{modal.collection.name}”?</h2>
            <p style={{ margin: 0, fontSize: 13, color: "var(--fg-2)" }}>
              {modal.noteCount === 0
                ? "This collection has no stickies and will be removed."
                : `This collection contains ${modal.noteCount} ${modal.noteCount === 1 ? "sticky" : "stickies"}. Choose what to do with them:`}
            </p>
            <div className="ql-delete-choices">
              {modal.noteCount > 0 ? (
                <>
                  <button
                    type="button"
                    className="p-btn primary"
                    onClick={() => {
                      void deleteStickyCollectionById(modal.collection.id, "uncategorize");
                      setModal(null);
                    }}
                  >
                    Keep stickies in main Stickies
                  </button>
                  <button
                    type="button"
                    className="p-btn danger"
                    onClick={() => {
                      void deleteStickyCollectionById(modal.collection.id, "trash-notes");
                      setModal(null);
                    }}
                  >
                    Delete collection and trash {modal.noteCount} {modal.noteCount === 1 ? "sticky" : "stickies"}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="p-btn danger"
                  onClick={() => {
                    void deleteStickyCollectionById(modal.collection.id, "uncategorize");
                    setModal(null);
                  }}
                >
                  Delete collection
                </button>
              )}
              <button type="button" className="p-btn ghost" onClick={() => setModal(null)}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
