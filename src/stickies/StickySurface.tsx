import * as React from "react";
import {
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  MoreHorizontal,
  Palette,
  PictureInPicture2,
  Pin,
  Plus,
  RotateCcw,
  Trash2,
  Type,
} from "lucide-react";
import { RichTextEditor } from "../rich-text/RichTextEditor";
import { FontPicker } from "../rich-text/FontPicker";
import { BorderControls, PaddingControls } from "../rich-text/StyleControls";
import {
  firstLineTitle,
  richDocToMarkdown,
  richDocToPlainText,
  type RichTextDoc,
} from "../rich-text/tiptap-utils";
import { downloadFile } from "../utils";
import {
  STICKY_FONT_SIZES,
  STICKY_THEMES,
  getStickyDisplayTitle,
  getStickyTheme,
  type StickyCollection,
  type StickyFontSizeId,
  type StickyNote,
} from "./stickies-model";
import { supportsDocumentPiP } from "./pip-helper";

export interface StickySurfaceProps {
  note: StickyNote;
  collections: StickyCollection[];
  mode?: "card" | "popout" | "pip";
  onPatch: (patch: Partial<Omit<StickyNote, "id" | "createdAt">>) => void;
  onDuplicate?: () => void;
  onTrash?: () => void;
  onRestore?: () => void;
  onDeleteForever?: () => void;
  onPopOut?: () => void;
  onFloatAlwaysOnTop?: () => void;
  onNewSticky?: () => void;
  onToggleCollapse?: (nextCollapsed: boolean) => void;
}

export function StickySurface({
  note,
  collections,
  mode = "card",
  onPatch,
  onDuplicate,
  onTrash,
  onRestore,
  onDeleteForever,
  onPopOut,
  onFloatAlwaysOnTop,
  onNewSticky,
  onToggleCollapse,
}: StickySurfaceProps) {
  const theme = getStickyTheme(note.theme);
  const [titleDraft, setTitleDraft] = React.useState(note.title);
  const [styleOpen, setStyleOpen] = React.useState(false);
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [formatBarOpen, setFormatBarOpen] = React.useState(false);
  const [editorFocused, setEditorFocused] = React.useState(false);
  const [toast, setToast] = React.useState<string | null>(null);

  const styleRef = React.useRef<HTMLDivElement>(null);
  const menuRef = React.useRef<HTMLDivElement>(null);
  const saveTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  React.useEffect(() => {
    setTitleDraft(note.title);
  }, [note.title]);

  React.useEffect(() => {
    if (!styleOpen && !menuOpen) return;
    const onDown = (event: MouseEvent) => {
      if (styleOpen && styleRef.current && !styleRef.current.contains(event.target as Node)) {
        setStyleOpen(false);
      }
      if (menuOpen && menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [styleOpen, menuOpen]);

  React.useEffect(() => {
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, []);

  const flashToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 1800);
  };

  const handleToggleCollapse = () => {
    const next = !note.collapsed;
    if (onToggleCollapse) onToggleCollapse(next);
    else onPatch({ collapsed: next });
  };

  const commitTitle = (value: string) => {
    setTitleDraft(value);
    if (value !== note.title) {
      onPatch({ title: value });
    }
  };

  const handleRichChange = (richDoc: RichTextDoc, plainText: string) => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null;
      onPatch({ richDoc, plainText });
    }, 120);
  };

  const copyText = async (asMarkdown: boolean) => {
    const content = asMarkdown ? richDocToMarkdown(note.richDoc) : richDocToPlainText(note.richDoc);
    try {
      await navigator.clipboard.writeText(content);
      flashToast(asMarkdown ? "Copied Markdown" : "Copied plain text");
    } catch {
      flashToast("Clipboard unavailable");
    }
    setMenuOpen(false);
  };

  const exportNote = (ext: "md" | "txt") => {
    const displayTitle = getStickyDisplayTitle(note);
    const stem = displayTitle
      .replace(/[<>:"/\\|?*]+/g, "-")
      .replace(/\s+/g, "-")
      .slice(0, 60) || "sticky";
    const body = ext === "md" ? richDocToMarkdown(note.richDoc) : richDocToPlainText(note.richDoc);
    const full = ext === "md" && note.title.trim() ? `# ${note.title.trim()}\n\n${body}\n` : `${body}\n`;
    downloadFile(new Blob([full], { type: ext === "md" ? "text/markdown" : "text/plain" }), `${stem}.${ext}`);
    flashToast(`Exported ${stem}.${ext}`);
    setMenuOpen(false);
  };

  const placeholderTitle = firstLineTitle(note.plainText, "Untitled Sticky");
  const showToolbar = !note.collapsed && (formatBarOpen || editorFocused);
  const isTrashed = note.trashedAt !== null;
  const pipSupported = supportsDocumentPiP();

  const surfaceStyle: React.CSSProperties = {
    background: note.translucent ? theme.bgTranslucent : theme.bg,
    color: theme.ink,
    border: note.borderWidth > 0 ? `${note.borderWidth}px solid ${note.borderColor}` : "1px solid transparent",
    ["--st-ink" as string]: theme.ink,
    ["--st-muted" as string]: theme.muted,
    ["--st-header" as string]: note.translucent ? theme.headerTranslucent : theme.header,
  };

  return (
    <article
      className={`st-note mode-${mode} ${theme.dark ? "is-dark" : "is-light"} ${note.translucent ? "is-translucent" : ""} ${note.collapsed ? "is-collapsed" : ""} ${note.pinned ? "is-pinned" : ""}`}
      style={surfaceStyle}
      data-testid={`sticky-note-${note.id}`}
      data-sticky-theme={note.theme}
      data-sticky-collapsed={String(note.collapsed)}
      onKeyDown={(event) => {
        if ((event.metaKey || event.ctrlKey) && event.shiftKey) {
          const k = event.key.toLowerCase();
          if (k === "m") {
            event.preventDefault();
            handleToggleCollapse();
          } else if (k === "d" && onDuplicate) {
            event.preventDefault();
            onDuplicate();
          }
        }
      }}
    >
      {/* Apple Stickies Color-Tinted Title Strip */}
      <header
        className="st-header"
        data-testid={`sticky-header-${note.id}`}
        onDoubleClick={(event) => {
          if (event.target instanceof Element && event.target.closest("button, input")) return;
          handleToggleCollapse();
        }}
      >
        <button
          type="button"
          className="st-icon-btn"
          aria-label={note.collapsed ? "Expand sticky" : "Roll up sticky"}
          title={note.collapsed ? "Expand sticky (⌘⇧M)" : "Roll up to title bar (⌘⇧M)"}
          data-testid={`sticky-collapse-${note.id}`}
          onClick={handleToggleCollapse}
        >
          {note.collapsed ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
        </button>

        <input
          type="text"
          className="st-title-input"
          aria-label="Sticky title"
          placeholder={placeholderTitle}
          value={titleDraft}
          disabled={isTrashed}
          onChange={(event) => setTitleDraft(event.target.value)}
          onBlur={() => commitTitle(titleDraft)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.currentTarget.blur();
            }
          }}
        />

        <div className="st-header-actions">
          {!isTrashed && (
            <>
              <button
                type="button"
                className={`st-icon-btn ${note.pinned ? "is-active" : ""}`}
                aria-label={note.pinned ? "Unpin sticky" : "Pin sticky"}
                aria-pressed={note.pinned}
                title={note.pinned ? "Unpin" : "Pin to top"}
                data-testid={`sticky-pin-${note.id}`}
                onClick={() => onPatch({ pinned: !note.pinned })}
              >
                <Pin size={13} />
              </button>

              {!note.collapsed && (
                <button
                  type="button"
                  className={`st-icon-btn ${formatBarOpen ? "is-active" : ""}`}
                  aria-label="Toggle formatting bar"
                  aria-pressed={formatBarOpen}
                  title="Formatting toolbar"
                  data-testid={`sticky-format-toggle-${note.id}`}
                  onClick={() => setFormatBarOpen((v) => !v)}
                >
                  <Type size={13} />
                </button>
              )}

              {/* Style Popover (Color, Font, Border, Padding, Collection) */}
              <div className="st-popover-anchor" ref={styleRef}>
                <button
                  type="button"
                  className={`st-icon-btn ${styleOpen ? "is-active" : ""}`}
                  aria-label="Sticky appearance and style"
                  aria-expanded={styleOpen}
                  title="Style, font, border & padding"
                  data-testid={`sticky-style-btn-${note.id}`}
                  onClick={() => {
                    setMenuOpen(false);
                    setStyleOpen((prev) => !prev);
                  }}
                >
                  <Palette size={13} />
                </button>

                {styleOpen && (
                  <div
                    className="st-popover st-style-popover"
                    role="dialog"
                    aria-label="Sticky style controls"
                    data-testid={`sticky-style-popover-${note.id}`}
                  >
                    <div className="st-pop-row">
                      <span className="st-pop-label">Color</span>
                      <div className="st-theme-swatches" role="radiogroup" aria-label="Sticky color theme">
                        {STICKY_THEMES.map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            role="radio"
                            aria-checked={note.theme === t.id}
                            aria-label={`${t.name} theme`}
                            title={t.name}
                            data-testid={`sticky-theme-${t.id}`}
                            className={`st-theme-dot ${note.theme === t.id ? "is-selected" : ""}`}
                            style={{ background: t.swatch }}
                            onClick={() => onPatch({ theme: t.id })}
                          />
                        ))}
                      </div>
                    </div>

                    <div className="st-pop-row">
                      <span className="st-pop-label">Font</span>
                      <FontPicker
                        value={note.fontFamily}
                        ariaLabel="Sticky font family"
                        compact
                        testId="sticky-font-picker"
                        onChange={(fontFamily) => onPatch({ fontFamily })}
                      />
                    </div>

                    <div className="st-pop-row">
                      <span className="st-pop-label">Text size</span>
                      <div className="rt-pill-group" role="radiogroup" aria-label="Sticky text size">
                        {([
                          ["sm", "S"],
                          ["md", "M"],
                          ["lg", "L"],
                        ] as [StickyFontSizeId, string][]).map(([id, label]) => (
                          <button
                            key={id}
                            type="button"
                            role="radio"
                            aria-checked={note.fontSize === id}
                            className={`rt-pill-btn ${note.fontSize === id ? "is-active" : ""}`}
                            onClick={() => onPatch({ fontSize: id })}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="st-pop-block">
                      <BorderControls
                        compact
                        borderWidth={note.borderWidth}
                        borderColor={note.borderColor}
                        onBorderWidthChange={(borderWidth) => onPatch({ borderWidth })}
                        onBorderColorChange={(borderColor) => onPatch({ borderColor })}
                      />
                    </div>

                    <div className="st-pop-block">
                      <PaddingControls
                        compact
                        padding={note.padding}
                        onChange={(padding) => onPatch({ padding })}
                      />
                    </div>

                    <div className="st-pop-row">
                      <span className="st-pop-label">Collection</span>
                      <select
                        className="st-pop-select"
                        aria-label="Move to collection"
                        data-testid={`sticky-collection-select-${note.id}`}
                        value={note.collectionId ?? ""}
                        onChange={(event) => onPatch({ collectionId: event.target.value || null })}
                      >
                        <option value="">Stickies (Uncategorized)</option>
                        {collections.map((col) => (
                          <option key={col.id} value={col.id}>
                            {col.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <label className="st-pop-check">
                      <input
                        type="checkbox"
                        checked={note.translucent}
                        onChange={(event) => onPatch({ translucent: event.target.checked })}
                      />
                      <span>Translucent glass style</span>
                    </label>
                  </div>
                )}
              </div>

              {mode === "card" && onPopOut && (
                <button
                  type="button"
                  className="st-icon-btn"
                  aria-label="Pop out sticky window"
                  title="Pop out floating window"
                  data-testid={`sticky-popout-${note.id}`}
                  onClick={onPopOut}
                >
                  <ExternalLink size={13} />
                </button>
              )}

              {mode !== "pip" && onFloatAlwaysOnTop && (
                <button
                  type="button"
                  className="st-icon-btn"
                  aria-label="Always on top"
                  title={
                    pipSupported
                      ? "Float Always on Top (Picture-in-Picture)"
                      : "Float window (Picture-in-Picture fallback)"
                  }
                  data-testid={`sticky-pip-${note.id}`}
                  onClick={onFloatAlwaysOnTop}
                >
                  <PictureInPicture2 size={13} />
                </button>
              )}

              {mode === "popout" && onNewSticky && (
                <button
                  type="button"
                  className="st-icon-btn"
                  aria-label="New sticky"
                  title="New sticky window"
                  onClick={onNewSticky}
                >
                  <Plus size={13} />
                </button>
              )}

              {/* Overflow Actions Menu */}
              <div className="st-popover-anchor" ref={menuRef}>
                <button
                  type="button"
                  className={`st-icon-btn ${menuOpen ? "is-active" : ""}`}
                  aria-label="More sticky actions"
                  aria-expanded={menuOpen}
                  title="More actions"
                  data-testid={`sticky-menu-${note.id}`}
                  onClick={() => {
                    setStyleOpen(false);
                    setMenuOpen((prev) => !prev);
                  }}
                >
                  <MoreHorizontal size={13} />
                </button>

                {menuOpen && (
                  <div className="st-popover st-menu-popover" role="menu">
                    {onDuplicate && (
                      <button
                        type="button"
                        role="menuitem"
                        className="st-menu-item"
                        onClick={() => {
                          setMenuOpen(false);
                          onDuplicate();
                        }}
                      >
                        <Copy size={13} />
                        <span>Duplicate</span>
                      </button>
                    )}
                    <button
                      type="button"
                      role="menuitem"
                      className="st-menu-item"
                      onClick={() => void copyText(true)}
                    >
                      <Copy size={13} />
                      <span>Copy as Markdown</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="st-menu-item"
                      onClick={() => void copyText(false)}
                    >
                      <Copy size={13} />
                      <span>Copy as plain text</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="st-menu-item"
                      onClick={() => exportNote("md")}
                    >
                      <Download size={13} />
                      <span>Export .md</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="st-menu-item"
                      onClick={() => exportNote("txt")}
                    >
                      <Download size={13} />
                      <span>Export .txt</span>
                    </button>
                    {onTrash && (
                      <button
                        type="button"
                        role="menuitem"
                        className="st-menu-item danger"
                        data-testid={`sticky-trash-${note.id}`}
                        onClick={() => {
                          setMenuOpen(false);
                          onTrash();
                        }}
                      >
                        <Trash2 size={13} />
                        <span>Move to Trash</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            </>
          )}

          {isTrashed && (
            <>
              {onRestore && (
                <button
                  type="button"
                  className="st-icon-btn"
                  aria-label="Restore sticky"
                  title="Restore sticky"
                  data-testid={`sticky-restore-${note.id}`}
                  onClick={onRestore}
                >
                  <RotateCcw size={13} />
                </button>
              )}
              {onDeleteForever && (
                <button
                  type="button"
                  className="st-icon-btn danger"
                  aria-label="Delete permanently"
                  title="Delete permanently"
                  data-testid={`sticky-delete-forever-${note.id}`}
                  onClick={onDeleteForever}
                >
                  <Trash2 size={13} />
                </button>
              )}
            </>
          )}
        </div>
      </header>

      {/* Body with Shared Tiptap Rich-Text Editor */}
      {!note.collapsed && (
        <div className="st-body" data-testid={`sticky-body-${note.id}`}>
          <RichTextEditor
            doc={note.richDoc}
            onChange={handleRichChange}
            fontFamily={note.fontFamily}
            fontSize={STICKY_FONT_SIZES[note.fontSize]}
            textColor={theme.ink}
            padding={note.padding}
            placeholder="Write a note, checklist, or quick idea…"
            showToolbar={showToolbar && !isTrashed}
            toolbarCompact
            className="st-rich-editor"
            ariaLabel={`Sticky note editor for ${getStickyDisplayTitle(note)}`}
            onFocusChange={setEditorFocused}
          />
        </div>
      )}

      {toast && (
        <div className="st-mini-toast" role="status">
          {toast}
        </div>
      )}
    </article>
  );
}
