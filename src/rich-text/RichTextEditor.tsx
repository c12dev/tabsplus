import * as React from "react";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { TextStyle } from "@tiptap/extension-text-style";
import Color from "@tiptap/extension-color";
import FontFamily from "@tiptap/extension-font-family";
import TextAlign from "@tiptap/extension-text-align";
import Highlight from "@tiptap/extension-highlight";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import Placeholder from "@tiptap/extension-placeholder";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Heading1,
  Heading2,
  Heading3,
  Highlighter,
  Italic,
  List,
  ListChecks,
  ListOrdered,
  Palette,
  Strikethrough,
  Underline as UnderlineIcon,
} from "lucide-react";
import { getFontCssFamily } from "./fonts";
import {
  RICH_TEXT_COLORS,
  ensureRichDoc,
  richDocToPlainText,
  type RichTextDoc,
} from "./tiptap-utils";

export interface RichTextEditorProps {
  doc: RichTextDoc;
  onChange: (nextDoc: RichTextDoc, plainText: string) => void;
  fontFamily?: string;
  fontSize?: number;
  textColor?: string;
  padding?: number;
  placeholder?: string;
  autoFocus?: boolean;
  showToolbar?: boolean;
  toolbarCompact?: boolean;
  className?: string;
  ariaLabel?: string;
  onSubmitShortcut?: () => void;
  onFocusChange?: (focused: boolean) => void;
  editorRef?: React.MutableRefObject<Editor | null>;
}

function ToolbarBtn({
  label,
  active,
  onClick,
  children,
  testId,
}: {
  label: string;
  active?: boolean;
  onClick: () => void;
  children: React.ReactNode;
  testId?: string;
}) {
  return (
    <button
      type="button"
      className={`rt-tb-btn ${active ? "is-active" : ""}`}
      aria-label={label}
      title={label}
      aria-pressed={active}
      data-testid={testId}
      onMouseDown={(event) => {
        // Keep Tiptap selection alive when clicking formatting controls
        event.preventDefault();
      }}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

export function RichTextToolbar({
  editor,
  compact = false,
}: {
  editor: Editor | null;
  compact?: boolean;
}) {
  const [colorOpen, setColorOpen] = React.useState(false);
  const colorWrapRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!colorOpen) return;
    const onDown = (event: MouseEvent) => {
      if (colorWrapRef.current && !colorWrapRef.current.contains(event.target as Node)) {
        setColorOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [colorOpen]);

  if (!editor) return null;

  const currentColor = (editor.getAttributes("textStyle").color as string | undefined) || "";

  return (
    <div
      className={`rt-toolbar ${compact ? "is-compact" : ""}`}
      role="toolbar"
      aria-label="Text formatting"
      data-testid="rich-text-toolbar"
    >
      <div className="rt-tb-group">
        <ToolbarBtn
          label="Bold"
          active={editor.isActive("bold")}
          testId="rt-bold"
          onClick={() => editor.chain().focus().toggleBold().run()}
        >
          <Bold size={14} />
        </ToolbarBtn>
        <ToolbarBtn
          label="Italic"
          active={editor.isActive("italic")}
          testId="rt-italic"
          onClick={() => editor.chain().focus().toggleItalic().run()}
        >
          <Italic size={14} />
        </ToolbarBtn>
        <ToolbarBtn
          label="Underline"
          active={editor.isActive("underline")}
          testId="rt-underline"
          onClick={() => editor.chain().focus().toggleUnderline().run()}
        >
          <UnderlineIcon size={14} />
        </ToolbarBtn>
        <ToolbarBtn
          label="Strikethrough"
          active={editor.isActive("strike")}
          testId="rt-strike"
          onClick={() => editor.chain().focus().toggleStrike().run()}
        >
          <Strikethrough size={14} />
        </ToolbarBtn>
      </div>

      <span className="rt-tb-sep" aria-hidden="true" />

      <div className="rt-tb-group">
        <ToolbarBtn
          label="Heading 1"
          active={editor.isActive("heading", { level: 1 })}
          testId="rt-h1"
          onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}
        >
          <Heading1 size={14} />
        </ToolbarBtn>
        <ToolbarBtn
          label="Heading 2"
          active={editor.isActive("heading", { level: 2 })}
          testId="rt-h2"
          onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
        >
          <Heading2 size={14} />
        </ToolbarBtn>
        <ToolbarBtn
          label="Heading 3"
          active={editor.isActive("heading", { level: 3 })}
          testId="rt-h3"
          onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
        >
          <Heading3 size={14} />
        </ToolbarBtn>
      </div>

      <span className="rt-tb-sep" aria-hidden="true" />

      <div className="rt-tb-group">
        <ToolbarBtn
          label="Bulleted list"
          active={editor.isActive("bulletList")}
          testId="rt-bullet-list"
          onClick={() => editor.chain().focus().toggleBulletList().run()}
        >
          <List size={14} />
        </ToolbarBtn>
        <ToolbarBtn
          label="Numbered list"
          active={editor.isActive("orderedList")}
          testId="rt-ordered-list"
          onClick={() => editor.chain().focus().toggleOrderedList().run()}
        >
          <ListOrdered size={14} />
        </ToolbarBtn>
        <ToolbarBtn
          label="Checklist"
          active={editor.isActive("taskList")}
          testId="rt-task-list"
          onClick={() => editor.chain().focus().toggleTaskList().run()}
        >
          <ListChecks size={14} />
        </ToolbarBtn>
      </div>

      <span className="rt-tb-sep" aria-hidden="true" />

      <div className="rt-tb-group">
        <ToolbarBtn
          label="Align left"
          active={editor.isActive({ textAlign: "left" })}
          testId="rt-align-left"
          onClick={() => editor.chain().focus().setTextAlign("left").run()}
        >
          <AlignLeft size={14} />
        </ToolbarBtn>
        <ToolbarBtn
          label="Align center"
          active={editor.isActive({ textAlign: "center" })}
          testId="rt-align-center"
          onClick={() => editor.chain().focus().setTextAlign("center").run()}
        >
          <AlignCenter size={14} />
        </ToolbarBtn>
        <ToolbarBtn
          label="Align right"
          active={editor.isActive({ textAlign: "right" })}
          testId="rt-align-right"
          onClick={() => editor.chain().focus().setTextAlign("right").run()}
        >
          <AlignRight size={14} />
        </ToolbarBtn>
      </div>

      <span className="rt-tb-sep" aria-hidden="true" />

      <div className="rt-tb-group">
        <ToolbarBtn
          label="Highlight"
          active={editor.isActive("highlight")}
          testId="rt-highlight"
          onClick={() => editor.chain().focus().toggleHighlight({ color: "#fef08a" }).run()}
        >
          <Highlighter size={14} />
        </ToolbarBtn>

        <div className="rt-color-popover-wrap" ref={colorWrapRef}>
          <button
            type="button"
            className={`rt-tb-btn ${colorOpen ? "is-active" : ""}`}
            aria-label="Text color"
            title="Text color"
            data-testid="rt-text-color"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => setColorOpen((prev) => !prev)}
          >
            <Palette size={14} />
            <span
              className="rt-color-indicator"
              style={{ background: currentColor || "currentColor" }}
            />
          </button>

          {colorOpen && (
            <div className="rt-color-popover" role="group" aria-label="Text color swatches">
              <div className="rt-color-swatch-grid">
                {RICH_TEXT_COLORS.map((swatch) => (
                  <button
                    key={swatch.value}
                    type="button"
                    className={`rt-swatch-dot ${currentColor.toLowerCase() === swatch.value ? "is-active" : ""}`}
                    style={{ background: swatch.value }}
                    title={swatch.label}
                    aria-label={`Text color ${swatch.label}`}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      editor.chain().focus().setColor(swatch.value).run();
                      setColorOpen(false);
                    }}
                  />
                ))}
              </div>
              <div className="rt-color-popover-row">
                <label className="rt-custom-color-link">
                  <span>Custom</span>
                  <input
                    type="color"
                    aria-label="Custom text color"
                    value={/^#[\da-f]{6}$/i.test(currentColor) ? currentColor : "#0a2540"}
                    onChange={(event) => {
                      editor.chain().focus().setColor(event.target.value).run();
                    }}
                  />
                </label>
                <button
                  type="button"
                  className="rt-reset-color-btn"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    editor.chain().focus().unsetColor().run();
                    setColorOpen(false);
                  }}
                >
                  Reset
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function RichTextEditor({
  doc,
  onChange,
  fontFamily = "inter",
  fontSize = 15,
  textColor,
  padding = 12,
  placeholder = "Type something…",
  autoFocus = false,
  showToolbar = true,
  toolbarCompact = false,
  className = "",
  ariaLabel = "Rich text editor",
  onSubmitShortcut,
  onFocusChange,
  editorRef,
}: RichTextEditorProps) {
  const onChangeRef = React.useRef(onChange);
  onChangeRef.current = onChange;
  const onSubmitRef = React.useRef(onSubmitShortcut);
  onSubmitRef.current = onSubmitShortcut;
  const onFocusRef = React.useRef(onFocusChange);
  onFocusRef.current = onFocusChange;
  const lastSerializedRef = React.useRef<string>(JSON.stringify(ensureRichDoc(doc)));

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        link: false,
      }),
      TextStyle,
      Color,
      FontFamily,
      TextAlign.configure({
        types: ["heading", "paragraph"],
      }),
      Highlight.configure({
        multicolor: true,
      }),
      TaskList,
      TaskItem.configure({
        nested: true,
      }),
      Placeholder.configure({
        placeholder,
      }),
    ],
    content: ensureRichDoc(doc),
    autofocus: autoFocus ? "end" : false,
    editorProps: {
      attributes: {
        class: "rt-prosemirror",
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": ariaLabel,
      },
      handleKeyDown: (_view, event) => {
        if ((event.metaKey || event.ctrlKey) && event.key === "Enter" && onSubmitRef.current) {
          event.preventDefault();
          onSubmitRef.current();
          return true;
        }
        return false;
      },
    },
    onUpdate: ({ editor: ed }) => {
      const json = ed.getJSON() as RichTextDoc;
      const serialized = JSON.stringify(json);
      lastSerializedRef.current = serialized;
      onChangeRef.current(json, richDocToPlainText(json));
    },
    onFocus: () => onFocusRef.current?.(true),
    onBlur: () => onFocusRef.current?.(false),
  });

  React.useEffect(() => {
    if (editorRef) editorRef.current = editor;
  }, [editor, editorRef]);

  // Sync external updates (e.g., real-time BroadcastChannel updates from popped-out Sticky)
  // without clobbering the user's cursor when content already matches.
  React.useEffect(() => {
    if (!editor) return;
    const normalized = ensureRichDoc(doc);
    const incoming = JSON.stringify(normalized);
    if (incoming === lastSerializedRef.current) return;
    const current = JSON.stringify(editor.getJSON());
    if (incoming === current) {
      lastSerializedRef.current = incoming;
      return;
    }
    lastSerializedRef.current = incoming;
    editor.commands.setContent(normalized, { emitUpdate: false });
  }, [doc, editor]);

  const cssFamily = getFontCssFamily(fontFamily);

  return (
    <div className={`rt-editor-shell ${className}`}>
      {showToolbar && <RichTextToolbar editor={editor} compact={toolbarCompact} />}
      <div
        className="rt-editor-body"
        style={{
          fontFamily: cssFamily,
          fontSize: `${fontSize}px`,
          color: textColor,
          padding: `${padding}px`,
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget && editor && !editor.isFocused) {
            editor.commands.focus("end");
          }
        }}
      >
        <EditorContent editor={editor} />
      </div>
    </div>
  );
}
