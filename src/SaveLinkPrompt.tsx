import * as React from "react";
import {
  findDuplicateLink,
  MAX_CATEGORY_NAME,
  MAX_LINK_TITLE,
  type QuickLink,
  type QuickLinkCategory,
} from "./quick-links.js";

const CREATE_NEW_SENTINEL = "__new__";

export type SaveLinkSubmission = {
  id?: string | null;
  title: string;
  url: string;
  categoryId: string | null;
  newCategoryName?: string;
};

export interface SaveLinkFormProps {
  initialTitle?: string;
  initialUrl?: string;
  initialCategoryId?: string | null;
  editingLinkId?: string | null;
  categories: QuickLinkCategory[];
  existingLinks: QuickLink[];
  submitLabel?: string;
  showUrlField?: boolean;
  autoFocusField?: "title" | "url" | "category" | "none";
  busy?: boolean;
  onSubmit: (submission: SaveLinkSubmission) => Promise<void> | void;
  onCancel?: () => void;
  extraFooterLeft?: React.ReactNode;
}

export function SaveLinkForm({
  initialTitle = "",
  initialUrl = "",
  initialCategoryId = null,
  editingLinkId = null,
  categories,
  existingLinks,
  submitLabel = "Save to Quick Links",
  showUrlField = true,
  autoFocusField = "title",
  busy = false,
  onSubmit,
  onCancel,
  extraFooterLeft,
}: SaveLinkFormProps) {
  const [title, setTitle] = React.useState(initialTitle);
  const [url, setUrl] = React.useState(initialUrl);
  const [categoryChoice, setCategoryChoice] = React.useState<string>(initialCategoryId || "");
  const [newCategoryName, setNewCategoryName] = React.useState("");
  const [error, setError] = React.useState("");
  const titleId = React.useId();
  const urlId = React.useId();
  const catId = React.useId();
  const newCatId = React.useId();
  const newCatInputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    setTitle(initialTitle);
  }, [initialTitle]);

  React.useEffect(() => {
    setUrl(initialUrl);
  }, [initialUrl]);

  React.useEffect(() => {
    setCategoryChoice(initialCategoryId || "");
  }, [initialCategoryId]);

  React.useEffect(() => {
    if (categoryChoice === CREATE_NEW_SENTINEL) {
      newCatInputRef.current?.focus();
    }
  }, [categoryChoice]);

  const duplicate: QuickLink | null = React.useMemo(() => {
    if (!url.trim()) return null;
    return findDuplicateLink(existingLinks, url, editingLinkId);
  }, [existingLinks, url, editingLinkId]);

  const duplicateCategoryName = React.useMemo(() => {
    if (!duplicate) return null;
    if (!duplicate.categoryId) return "Quick Links (uncategorized)";
    return categories.find((c) => c.id === duplicate.categoryId)?.name || "Quick Links";
  }, [duplicate, categories]);

  const creatingCategory = categoryChoice === CREATE_NEW_SENTINEL;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    if (!url.trim()) {
      setError("Enter a web address.");
      return;
    }
    if (creatingCategory && !newCategoryName.trim()) {
      setError("Enter a name for the new category.");
      return;
    }
    try {
      await onSubmit({
        id: editingLinkId,
        title: title.trim(),
        url: url.trim(),
        categoryId: creatingCategory ? null : categoryChoice || null,
        newCategoryName: creatingCategory ? newCategoryName.trim() : undefined,
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save this link.");
    }
  };

  return (
    <form className="save-link-form" onSubmit={(e) => void handleSubmit(e)}>
      <div className="field-stack">
        <label htmlFor={titleId}>Title</label>
        <input
          id={titleId}
          className="p-input"
          autoFocus={autoFocusField === "title"}
          value={title}
          maxLength={MAX_LINK_TITLE}
          placeholder="e.g. GitHub"
          onChange={(event) => setTitle(event.target.value)}
        />
      </div>

      {showUrlField && (
        <div className="field-stack">
          <label htmlFor={urlId}>URL</label>
          <input
            id={urlId}
            className="p-input"
            autoFocus={autoFocusField === "url"}
            value={url}
            required
            placeholder="https://example.com"
            onChange={(event) => setUrl(event.target.value)}
          />
        </div>
      )}

      <div className="field-stack">
        <label htmlFor={catId}>Category</label>
        <select
          id={catId}
          className="p-select"
          autoFocus={autoFocusField === "category"}
          value={categoryChoice}
          onChange={(event) => setCategoryChoice(event.target.value)}
        >
          <option value="">No category (Quick Links)</option>
          {categories.map((cat) => (
            <option key={cat.id} value={cat.id}>
              {cat.name}
            </option>
          ))}
          <option value={CREATE_NEW_SENTINEL}>+ Create new category…</option>
        </select>
      </div>

      {creatingCategory && (
        <div className="field-stack">
          <label htmlFor={newCatId}>New category name</label>
          <input
            ref={newCatInputRef}
            id={newCatId}
            className="p-input"
            value={newCategoryName}
            maxLength={MAX_CATEGORY_NAME}
            placeholder="e.g. Work, Reading, Design"
            required
            onChange={(event) => setNewCategoryName(event.target.value)}
          />
        </div>
      )}

      {duplicate && !editingLinkId && (
        <p className="save-link-hint" role="note">
          Already in <strong>{duplicateCategoryName}</strong> — saving will update its title and category.
        </p>
      )}

      {error && (
        <p role="alert" className="drawer-status error" style={{ margin: 0 }}>
          {error}
        </p>
      )}

      <div className="save-link-actions">
        <div className="save-link-actions-left">{extraFooterLeft}</div>
        <div className="save-link-actions-right">
          {onCancel && (
            <button type="button" className="p-btn" onClick={onCancel} disabled={busy}>
              Cancel
            </button>
          )}
          <button type="submit" className="p-btn primary" disabled={busy}>
            {busy ? "Saving…" : submitLabel}
          </button>
        </div>
      </div>
    </form>
  );
}

export interface SaveLinkModalProps extends Omit<SaveLinkFormProps, "onCancel"> {
  heading: string;
  onClose: () => void;
}

export function SaveLinkModal({ heading, onClose, ...formProps }: SaveLinkModalProps) {
  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={heading}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal-card">
        <h2>{heading}</h2>
        <SaveLinkForm {...formProps} onCancel={onClose} />
      </div>
    </div>
  );
}
