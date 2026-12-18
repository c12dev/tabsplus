import * as React from "react";
import {
  createCategory,
  deleteCategory,
  getLinksForCategory,
  getUncategorizedLinks,
  MAX_CATEGORY_NAME,
  removeQuickLink,
  renameCategory,
  reorderQuickLink,
  toggleCategoryCollapsed,
  upsertQuickLink,
  type QuickLink,
  type QuickLinkCategory,
  type QuickLinksState,
} from "./quick-links.js";
import { SaveLinkModal, type SaveLinkSubmission } from "./SaveLinkPrompt";

function LinkIcon({ url, title }: { url: string; title: string }) {
  const [failed, setFailed] = React.useState(false);
  let domain = "";
  try {
    domain = new URL(url).hostname;
  } catch {
    domain = "";
  }
  React.useEffect(() => setFailed(false), [url]);
  if (!domain || failed) {
    return <span>{(title || domain || "?").slice(0, 1).toUpperCase()}</span>;
  }
  return (
    <img
      src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64`}
      alt=""
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
    />
  );
}

type ModalState =
  | null
  | { kind: "add-link"; categoryId: string | null }
  | { kind: "edit-link"; link: QuickLink }
  | { kind: "new-category" }
  | { kind: "rename-category"; category: QuickLinkCategory }
  | { kind: "delete-category"; category: QuickLinkCategory; linkCount: number };

export function QuickLinksSection({
  links,
  categories,
  onChange,
}: {
  links: QuickLink[];
  categories: QuickLinkCategory[];
  onChange: (next: QuickLinksState) => void;
}) {
  const [modal, setModal] = React.useState<ModalState>(null);
  const [catNameInput, setCatNameInput] = React.useState("");
  const [catError, setCatError] = React.useState("");

  const state: QuickLinksState = React.useMemo(() => ({ links, categories }), [links, categories]);
  const uncategorized = React.useMemo(() => getUncategorizedLinks(links), [links]);

  const openNewCategoryModal = () => {
    setCatNameInput("");
    setCatError("");
    setModal({ kind: "new-category" });
  };

  const openRenameCategoryModal = (category: QuickLinkCategory) => {
    setCatNameInput(category.name);
    setCatError("");
    setModal({ kind: "rename-category", category });
  };

  const handleLinkSubmit = (submission: SaveLinkSubmission) => {
    const res = upsertQuickLink(state, {
      id: submission.id,
      title: submission.title,
      url: submission.url,
      categoryId: submission.categoryId,
      newCategoryName: submission.newCategoryName,
      updateDuplicate: !submission.id,
    });
    onChange(res.state);
    setModal(null);
  };

  const handleCategoryFormSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setCatError("");
    try {
      if (modal?.kind === "new-category") {
        const res = createCategory(state, catNameInput);
        if (!res.created) {
          setCatError(`A category named "${res.category.name}" already exists.`);
          return;
        }
        onChange(res.state);
        setModal(null);
      } else if (modal?.kind === "rename-category") {
        const next = renameCategory(state, modal.category.id, catNameInput);
        onChange(next);
        setModal(null);
      }
    } catch (cause) {
      setCatError(cause instanceof Error ? cause.message : "Could not save category.");
    }
  };

  const renderTile = (link: QuickLink) => (
    <div className="link-item" key={link.id}>
      <a
        href={link.url}
        className="link"
        onContextMenu={(event) => {
          event.preventDefault();
          setModal({ kind: "edit-link", link });
        }}
      >
        <span className="tile">
          <LinkIcon url={link.url} title={link.title} />
        </span>
        <span className="link-label">{link.title}</span>
      </a>
      <button
        type="button"
        className="link-edit-btn"
        aria-label={`Edit ${link.title}`}
        title="Edit quick link"
        onClick={() => setModal({ kind: "edit-link", link })}
      >
        <svg
          width="11"
          height="11"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M12 20h9" />
          <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
        </svg>
      </button>
    </div>
  );

  // Determine reorder availability when editing a link
  const editingGroup =
    modal?.kind === "edit-link"
      ? links.filter((l) => l.categoryId === modal.link.categoryId)
      : [];
  const editingIndex =
    modal?.kind === "edit-link"
      ? editingGroup.findIndex((l) => l.id === modal.link.id)
      : -1;

  return (
    <div className="links-wrap">
      {/* Uncategorized Quick Links area (preserves classic New Tab Quick Links layout) */}
      <nav className="links" aria-label="Quick links">
        {uncategorized.map(renderTile)}
        <div className="link-item">
          <button
            type="button"
            className="link"
            onClick={() => setModal({ kind: "add-link", categoryId: null })}
            aria-label="Add a quick link"
          >
            <span className="tile">+</span>
            <span className="link-label">Add</span>
          </button>
        </div>
      </nav>

      {/* Collapsible Categorized Quick Links sections */}
      <div className="ql-categories" aria-label="Quick link categories">
        {categories.map((category) => {
          const catLinks = getLinksForCategory(links, category.id);
          const panelId = `ql-cat-panel-${category.id}`;
          return (
            <section
              key={category.id}
              className={`ql-cat-section ${category.collapsed ? "is-collapsed" : "is-expanded"}`}
              aria-label={category.name}
            >
              <div className="ql-cat-header">
                <button
                  type="button"
                  className="ql-cat-toggle"
                  aria-expanded={!category.collapsed}
                  aria-controls={panelId}
                  onClick={() => onChange(toggleCategoryCollapsed(state, category.id))}
                >
                  <svg
                    className="ql-cat-chevron"
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="m6 9 6 6 6-6" />
                  </svg>
                  <span className="ql-cat-name">{category.name}</span>
                  <span className="ql-cat-badge" aria-label={`${catLinks.length} links`}>
                    {catLinks.length}
                  </span>
                </button>
                <div className="ql-cat-actions">
                  <button
                    type="button"
                    className="ql-cat-action"
                    aria-label={`Add link to ${category.name}`}
                    title={`Add link to ${category.name}`}
                    onClick={() => setModal({ kind: "add-link", categoryId: category.id })}
                  >
                    + Add link
                  </button>
                  <button
                    type="button"
                    className="ql-cat-action icon-only"
                    aria-label={`Rename ${category.name}`}
                    title="Rename category"
                    onClick={() => openRenameCategoryModal(category)}
                  >
                    <svg
                      width="12"
                      height="12"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M12 20h9" />
                      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    className="ql-cat-action icon-only danger"
                    aria-label={`Delete ${category.name}`}
                    title="Delete category"
                    onClick={() =>
                      setModal({
                        kind: "delete-category",
                        category,
                        linkCount: catLinks.length,
                      })
                    }
                  >
                    <svg
                      width="12"
                      height="12"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" />
                    </svg>
                  </button>
                </div>
              </div>

              {!category.collapsed && (
                <div id={panelId} className="ql-cat-body">
                  {catLinks.length === 0 ? (
                    <p className="ql-cat-empty">
                      No links in {category.name} yet.{" "}
                      <button
                        type="button"
                        className="ql-inline-btn"
                        onClick={() => setModal({ kind: "add-link", categoryId: category.id })}
                      >
                        Add one
                      </button>
                    </p>
                  ) : (
                    <div className="links ql-cat-links">{catLinks.map(renderTile)}</div>
                  )}
                </div>
              )}
            </section>
          );
        })}

        <div className="ql-cat-footer">
          <button
            type="button"
            className="ql-new-cat-btn"
            onClick={openNewCategoryModal}
          >
            + New category
          </button>
        </div>
      </div>

      {/* Add Link modal */}
      {modal?.kind === "add-link" && (
        <SaveLinkModal
          heading="Add quick link"
          initialCategoryId={modal.categoryId}
          categories={categories}
          existingLinks={links}
          submitLabel="Save"
          autoFocusField="title"
          onClose={() => setModal(null)}
          onSubmit={handleLinkSubmit}
        />
      )}

      {/* Edit Link modal */}
      {modal?.kind === "edit-link" && (
        <SaveLinkModal
          heading="Edit quick link"
          editingLinkId={modal.link.id}
          initialTitle={modal.link.title}
          initialUrl={modal.link.url}
          initialCategoryId={modal.link.categoryId}
          categories={categories}
          existingLinks={links}
          submitLabel="Save"
          autoFocusField="title"
          onClose={() => setModal(null)}
          onSubmit={handleLinkSubmit}
          extraFooterLeft={
            <>
              {editingIndex > 0 && (
                <button
                  className="p-btn ghost"
                  type="button"
                  title="Move left"
                  aria-label="Move left"
                  onClick={() => {
                    onChange(reorderQuickLink(state, modal.link.id, -1));
                  }}
                >
                  ←
                </button>
              )}
              {editingIndex >= 0 && editingIndex < editingGroup.length - 1 && (
                <button
                  className="p-btn ghost"
                  type="button"
                  title="Move right"
                  aria-label="Move right"
                  onClick={() => {
                    onChange(reorderQuickLink(state, modal.link.id, 1));
                  }}
                >
                  →
                </button>
              )}
              <button
                className="p-btn ghost danger"
                type="button"
                onClick={() => {
                  onChange(removeQuickLink(state, modal.link.id));
                  setModal(null);
                }}
              >
                Remove
              </button>
            </>
          }
        />
      )}

      {/* Create / Rename Category modal */}
      {(modal?.kind === "new-category" || modal?.kind === "rename-category") && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={modal.kind === "new-category" ? "New category" : "Rename category"}
          onClick={(event) => {
            if (event.target === event.currentTarget) setModal(null);
          }}
        >
          <form className="modal-card" onSubmit={handleCategoryFormSubmit}>
            <h2>{modal.kind === "new-category" ? "New category" : "Rename category"}</h2>
            <div className="field-stack">
              <label htmlFor="ql-cat-name-input">Category name</label>
              <input
                id="ql-cat-name-input"
                className="p-input"
                autoFocus
                required
                maxLength={MAX_CATEGORY_NAME}
                placeholder="e.g. Work, Design, Reading"
                value={catNameInput}
                onChange={(event) => setCatNameInput(event.target.value)}
              />
            </div>
            {catError && (
              <p role="alert" className="drawer-status error" style={{ margin: 0 }}>
                {catError}
              </p>
            )}
            <div className="save-link-actions">
              <div />
              <div className="save-link-actions-right">
                <button type="button" className="p-btn" onClick={() => setModal(null)}>
                  Cancel
                </button>
                <button type="submit" className="p-btn primary">
                  {modal.kind === "new-category" ? "Create" : "Rename"}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Delete Category confirmation modal */}
      {modal?.kind === "delete-category" && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={`Delete ${modal.category.name}`}
          onClick={(event) => {
            if (event.target === event.currentTarget) setModal(null);
          }}
        >
          <div className="modal-card">
            <h2>Delete “{modal.category.name}”?</h2>
            <p style={{ margin: 0, fontSize: 13, color: "var(--fg-2)" }}>
              {modal.linkCount === 0
                ? "This category has no links and will be removed."
                : `This category contains ${modal.linkCount} ${modal.linkCount === 1 ? "link" : "links"}. Choose what to do with them:`}
            </p>
            <div className="ql-delete-choices">
              {modal.linkCount > 0 ? (
                <>
                  <button
                    type="button"
                    className="p-btn primary"
                    onClick={() => {
                      onChange(deleteCategory(state, modal.category.id, "uncategorize"));
                      setModal(null);
                    }}
                  >
                    Keep links as uncategorized
                  </button>
                  <button
                    type="button"
                    className="p-btn danger"
                    onClick={() => {
                      onChange(deleteCategory(state, modal.category.id, "delete-links"));
                      setModal(null);
                    }}
                  >
                    Delete category and {modal.linkCount} {modal.linkCount === 1 ? "link" : "links"}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="p-btn danger"
                  onClick={() => {
                    onChange(deleteCategory(state, modal.category.id, "uncategorize"));
                    setModal(null);
                  }}
                >
                  Delete category
                </button>
              )}
              <button type="button" className="p-btn ghost" onClick={() => setModal(null)}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
