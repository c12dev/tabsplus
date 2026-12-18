/**
 * Pure Tiptap JSON utilities, serialization (plain text & Markdown),
 * and shared visual presets for border, padding, and text scale.
 */

export interface RichMark {
  type: string;
  attrs?: Record<string, unknown>;
}

export interface RichNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: RichNode[];
  marks?: RichMark[];
  text?: string;
}

export interface RichTextDoc extends RichNode {
  type: "doc";
  content: RichNode[];
}

export const BORDER_PRESETS = [
  { id: "none", label: "None", width: 0 },
  { id: "thin", label: "Thin", width: 1 },
  { id: "medium", label: "Medium", width: 2 },
  { id: "thick", label: "Thick", width: 4 },
] as const;

export type BorderPresetId = (typeof BORDER_PRESETS)[number]["id"];

export const PADDING_PRESETS = [
  { id: "none", label: "None", px: 0 },
  { id: "compact", label: "S", title: "Compact padding", px: 8 },
  { id: "normal", label: "M", title: "Normal padding", px: 16 },
  { id: "spacious", label: "L", title: "Spacious padding", px: 24 },
] as const;

export type PaddingPresetId = (typeof PADDING_PRESETS)[number]["id"];

export const TEXT_SIZE_PRESETS = [
  { id: "sm", label: "S", px: 14 },
  { id: "md", label: "M", px: 20 },
  { id: "lg", label: "L", px: 28 },
  { id: "xl", label: "XL", px: 40 },
] as const;

export const FILL_STYLE_PRESETS = [
  { id: "none", label: "None", opacity: 0 },
  { id: "soft", label: "Soft", opacity: 86 },
  { id: "solid", label: "Solid", opacity: 100 },
] as const;

export const RICH_TEXT_COLORS = [
  { label: "Ink", value: "#0a2540" },
  { label: "Charcoal", value: "#1e293b" },
  { label: "Slate", value: "#64748b" },
  { label: "Crimson", value: "#dc2626" },
  { label: "Amber", value: "#d97706" },
  { label: "Emerald", value: "#16a34a" },
  { label: "Royal", value: "#2563eb" },
  { label: "Violet", value: "#7c3aed" },
  { label: "White", value: "#ffffff" },
] as const;

export function nearestBorderWidth(width: number): number {
  if (!Number.isFinite(width) || width <= 0) return 0;
  if (width <= 1.5) return 1;
  if (width <= 3) return 2;
  return 4;
}

export function clampPadding(px: number): number {
  if (!Number.isFinite(px)) return 16;
  return Math.max(0, Math.min(36, Math.round(px)));
}

export function emptyRichDoc(): RichTextDoc {
  return {
    type: "doc",
    content: [{ type: "paragraph" }],
  };
}

export function plainTextToRichDoc(text: string): RichTextDoc {
  const normalized = (text ?? "").replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  return {
    type: "doc",
    content: lines.map((line) =>
      line.length > 0
        ? { type: "paragraph", content: [{ type: "text", text: line }] }
        : { type: "paragraph" },
    ),
  };
}

export function isValidRichDoc(value: unknown): value is RichTextDoc {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<RichTextDoc>;
  return candidate.type === "doc" && Array.isArray(candidate.content);
}

export function ensureRichDoc(doc: unknown, fallbackText = ""): RichTextDoc {
  if (isValidRichDoc(doc) && doc.content.length > 0) return doc;
  return plainTextToRichDoc(fallbackText);
}

function inlineText(nodes?: RichNode[]): string {
  if (!Array.isArray(nodes)) return "";
  let out = "";
  for (const node of nodes) {
    if (node.type === "text" && typeof node.text === "string") {
      out += node.text;
    } else if (node.type === "hardBreak") {
      out += "\n";
    } else if (node.content) {
      out += inlineText(node.content);
    }
  }
  return out;
}

export function richDocToPlainText(doc: RichTextDoc | null | undefined): string {
  if (!doc || !Array.isArray(doc.content)) return "";
  const lines: string[] = [];

  const visit = (node: RichNode, listPrefix = "") => {
    switch (node.type) {
      case "paragraph":
      case "heading":
      case "codeBlock": {
        lines.push(`${listPrefix}${inlineText(node.content)}`);
        break;
      }
      case "blockquote": {
        for (const child of node.content ?? []) {
          visit(child, listPrefix);
        }
        break;
      }
      case "bulletList": {
        for (const item of node.content ?? []) {
          for (const child of item.content ?? []) {
            visit(child, "• ");
          }
        }
        break;
      }
      case "orderedList": {
        const start = typeof node.attrs?.start === "number" ? node.attrs.start : 1;
        (node.content ?? []).forEach((item, index) => {
          for (const child of item.content ?? []) {
            visit(child, `${start + index}. `);
          }
        });
        break;
      }
      case "taskList": {
        for (const item of node.content ?? []) {
          const checked = item.attrs?.checked === true;
          for (const child of item.content ?? []) {
            visit(child, checked ? "[x] " : "[ ] ");
          }
        }
        break;
      }
      case "horizontalRule":
        lines.push("---");
        break;
      default: {
        const text = inlineText(node.content);
        if (text) lines.push(`${listPrefix}${text}`);
      }
    }
  };

  for (const child of doc.content) {
    visit(child);
  }
  return lines.join("\n").replace(/\n+$/g, "");
}

function inlineMarkdown(nodes?: RichNode[]): string {
  if (!Array.isArray(nodes)) return "";
  let out = "";
  for (const node of nodes) {
    if (node.type === "hardBreak") {
      out += "  \n";
      continue;
    }
    if (node.type === "text" && typeof node.text === "string") {
      let chunk = node.text;
      const marks = node.marks ?? [];
      const hasCode = marks.some((m) => m.type === "code");
      if (hasCode) {
        chunk = `\`${chunk.replace(/`/g, "\\`")}\``;
      } else {
        if (marks.some((m) => m.type === "bold")) chunk = `**${chunk}**`;
        if (marks.some((m) => m.type === "italic")) chunk = `*${chunk}*`;
        if (marks.some((m) => m.type === "strike")) chunk = `~~${chunk}~~`;
        if (marks.some((m) => m.type === "underline")) chunk = `<u>${chunk}</u>`;
        if (marks.some((m) => m.type === "highlight")) chunk = `==${chunk}==`;
      }
      out += chunk;
    } else if (node.content) {
      out += inlineMarkdown(node.content);
    }
  }
  return out;
}

export function richDocToMarkdown(doc: RichTextDoc | null | undefined): string {
  if (!doc || !Array.isArray(doc.content)) return "";
  const blocks: string[] = [];

  const renderBlock = (node: RichNode, indent = ""): string => {
    switch (node.type) {
      case "heading": {
        const level = Math.max(1, Math.min(6, Number(node.attrs?.level) || 1));
        return `${indent}${"#".repeat(level)} ${inlineMarkdown(node.content)}`;
      }
      case "paragraph":
        return `${indent}${inlineMarkdown(node.content)}`;
      case "codeBlock":
        return `\`\`\`\n${inlineText(node.content)}\n\`\`\``;
      case "blockquote":
        return (node.content ?? [])
          .map((child) => `> ${renderBlock(child)}`)
          .join("\n");
      case "bulletList":
        return (node.content ?? [])
          .map((item) =>
            (item.content ?? [])
              .map((child, i) =>
                i === 0 ? `${indent}- ${renderBlock(child)}` : renderBlock(child, `${indent}  `),
              )
              .join("\n"),
          )
          .join("\n");
      case "orderedList": {
        const start = typeof node.attrs?.start === "number" ? node.attrs.start : 1;
        return (node.content ?? [])
          .map((item, idx) =>
            (item.content ?? [])
              .map((child, i) =>
                i === 0
                  ? `${indent}${start + idx}. ${renderBlock(child)}`
                  : renderBlock(child, `${indent}   `),
              )
              .join("\n"),
          )
          .join("\n");
      }
      case "taskList":
        return (node.content ?? [])
          .map((item) => {
            const box = item.attrs?.checked === true ? "[x]" : "[ ]";
            return (item.content ?? [])
              .map((child, i) =>
                i === 0 ? `${indent}- ${box} ${renderBlock(child)}` : renderBlock(child, `${indent}  `),
              )
              .join("\n");
          })
          .join("\n");
      case "horizontalRule":
        return "---";
      default:
        return inlineMarkdown(node.content);
    }
  };

  for (const child of doc.content) {
    blocks.push(renderBlock(child));
  }
  return blocks.join("\n\n").replace(/\n{3,}/g, "\n\n").trim();
}

export function firstLineTitle(plainText: string, fallback = "Untitled Sticky"): string {
  const line = (plainText || "")
    .split("\n")
    .map((l) => l.replace(/^(?:•|\d+\.|\[[ xX]\])\s*/, "").trim())
    .find((l) => l.length > 0);
  if (!line) return fallback;
  return line.length > 64 ? `${line.slice(0, 63).trimEnd()}…` : line;
}

export function richDocHasContent(doc: RichTextDoc | null | undefined): boolean {
  return richDocToPlainText(doc).trim().length > 0;
}
