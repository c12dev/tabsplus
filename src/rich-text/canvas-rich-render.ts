/**
 * Pure Canvas 2D rich-text renderer for Tiptap JSONContent.
 * Draws directly onto CanvasRenderingContext2D using bundled local fonts —
 * zero foreignObject tainting, crisp at any zoom or export scale.
 */

import { getFontCssFamily } from "./fonts";
import type { RichMark, RichNode, RichTextDoc } from "./tiptap-utils";

export interface RichCanvasOptions {
  x: number;
  y: number;
  w: number;
  h: number;
  baseFontSize: number;
  baseFontFamily?: string;
  baseColor: string;
  padding: number;
}

interface StyledRun {
  text: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  code: boolean;
  color: string;
  highlight: string | null;
  fontFamily: string;
  fontSize: number;
}

interface LayoutLine {
  runs: Array<StyledRun & { width: number }>;
  width: number;
  height: number;
  fontSize: number;
}

interface RenderBlock {
  runs: StyledRun[];
  align: "left" | "center" | "right";
  fontSize: number;
  indent: number;
  marker?: { kind: "bullet" | "ordered"; text: string } | { kind: "task"; checked: boolean };
  blockquote?: boolean;
  spaceAfter: number;
}

function resolveFont(run: Pick<StyledRun, "bold" | "italic" | "fontSize" | "fontFamily" | "code">): string {
  const style = run.italic ? "italic" : "normal";
  const weight = run.bold ? "700" : "400";
  const family = run.code ? getFontCssFamily("jetbrains-mono") : run.fontFamily;
  return `${style} ${weight} ${Math.round(run.fontSize)}px ${family}`;
}

function collectRuns(
  nodes: RichNode[] | undefined,
  defaults: {
    fontSize: number;
    fontFamily: string;
    color: string;
    bold: boolean;
    strike?: boolean;
  },
): StyledRun[] {
  if (!Array.isArray(nodes)) return [];
  const runs: StyledRun[] = [];

  const applyMarks = (marks: RichMark[] | undefined) => {
    let bold = defaults.bold;
    let italic = false;
    let underline = false;
    let strike = defaults.strike ?? false;
    let code = false;
    let color = defaults.color;
    let highlight: string | null = null;
    let fontFamily = defaults.fontFamily;

    for (const mark of marks ?? []) {
      if (mark.type === "bold") bold = true;
      else if (mark.type === "italic") italic = true;
      else if (mark.type === "underline") underline = true;
      else if (mark.type === "strike") strike = true;
      else if (mark.type === "code") code = true;
      else if (mark.type === "highlight") {
        highlight = typeof mark.attrs?.color === "string" ? mark.attrs.color : "#fef08a";
      } else if (mark.type === "textStyle") {
        if (typeof mark.attrs?.color === "string" && mark.attrs.color.trim()) {
          color = mark.attrs.color.trim();
        }
        if (typeof mark.attrs?.fontFamily === "string" && mark.attrs.fontFamily.trim()) {
          fontFamily = getFontCssFamily(mark.attrs.fontFamily);
        }
      }
    }

    return { bold, italic, underline, strike, code, color, highlight, fontFamily };
  };

  for (const node of nodes) {
    if (node.type === "hardBreak") {
      runs.push({
        text: "\n",
        bold: defaults.bold,
        italic: false,
        underline: false,
        strike: false,
        code: false,
        color: defaults.color,
        highlight: null,
        fontFamily: defaults.fontFamily,
        fontSize: defaults.fontSize,
      });
    } else if (node.type === "text" && typeof node.text === "string") {
      const style = applyMarks(node.marks);
      runs.push({
        text: node.text,
        ...style,
        fontSize: style.code ? Math.max(10, defaults.fontSize * 0.9) : defaults.fontSize,
      });
    } else if (node.content) {
      runs.push(...collectRuns(node.content, defaults));
    }
  }

  return runs;
}

function getAlign(attrs?: Record<string, unknown>): "left" | "center" | "right" {
  const a = attrs?.textAlign;
  if (a === "center" || a === "right") return a;
  return "left";
}

function flattenDocToBlocks(
  doc: RichTextDoc,
  baseFontSize: number,
  baseFontFamily: string,
  baseColor: string,
): RenderBlock[] {
  const blocks: RenderBlock[] = [];
  const headingScale = (level: number) =>
    level === 1 ? 1.55 : level === 2 ? 1.3 : level === 3 ? 1.12 : 1;

  const visit = (
    node: RichNode,
    ctx: { indent: number; marker?: RenderBlock["marker"]; blockquote?: boolean; checked?: boolean },
  ) => {
    switch (node.type) {
      case "heading": {
        const level = Math.max(1, Math.min(3, Number(node.attrs?.level) || 1));
        const fontSize = Math.round(baseFontSize * headingScale(level));
        blocks.push({
          runs: collectRuns(node.content, {
            fontSize,
            fontFamily: baseFontFamily,
            color: baseColor,
            bold: true,
          }),
          align: getAlign(node.attrs),
          fontSize,
          indent: ctx.indent,
          marker: ctx.marker,
          blockquote: ctx.blockquote,
          spaceAfter: Math.round(baseFontSize * 0.35),
        });
        break;
      }
      case "paragraph": {
        blocks.push({
          runs: collectRuns(node.content, {
            fontSize: baseFontSize,
            fontFamily: baseFontFamily,
            color: baseColor,
            bold: false,
            strike: ctx.checked,
          }),
          align: getAlign(node.attrs),
          fontSize: baseFontSize,
          indent: ctx.indent,
          marker: ctx.marker,
          blockquote: ctx.blockquote,
          spaceAfter: Math.round(baseFontSize * 0.3),
        });
        break;
      }
      case "codeBlock": {
        const fontSize = Math.max(10, Math.round(baseFontSize * 0.9));
        blocks.push({
          runs: collectRuns(node.content, {
            fontSize,
            fontFamily: getFontCssFamily("jetbrains-mono"),
            color: baseColor,
            bold: false,
          }),
          align: "left",
          fontSize,
          indent: ctx.indent + 8,
          blockquote: true,
          spaceAfter: Math.round(baseFontSize * 0.35),
        });
        break;
      }
      case "blockquote": {
        for (const child of node.content ?? []) {
          visit(child, { ...ctx, indent: ctx.indent + Math.round(baseFontSize * 0.8), blockquote: true });
        }
        break;
      }
      case "bulletList": {
        for (const item of node.content ?? []) {
          (item.content ?? []).forEach((child, idx) => {
            visit(child, {
              ...ctx,
              indent: ctx.indent + Math.round(baseFontSize * 1.15),
              marker: idx === 0 ? { kind: "bullet", text: "•" } : undefined,
            });
          });
        }
        break;
      }
      case "orderedList": {
        const start = typeof node.attrs?.start === "number" ? node.attrs.start : 1;
        (node.content ?? []).forEach((item, itemIdx) => {
          (item.content ?? []).forEach((child, idx) => {
            visit(child, {
              ...ctx,
              indent: ctx.indent + Math.round(baseFontSize * 1.45),
              marker: idx === 0 ? { kind: "ordered", text: `${start + itemIdx}.` } : undefined,
            });
          });
        });
        break;
      }
      case "taskList": {
        for (const item of node.content ?? []) {
          const checked = item.attrs?.checked === true;
          (item.content ?? []).forEach((child, idx) => {
            visit(child, {
              ...ctx,
              indent: ctx.indent + Math.round(baseFontSize * 1.35),
              marker: idx === 0 ? { kind: "task", checked } : undefined,
              checked,
            });
          });
        }
        break;
      }
      default: {
        if (node.content) {
          for (const child of node.content) visit(child, ctx);
        }
      }
    }
  };

  for (const child of doc.content ?? []) {
    visit(child, { indent: 0 });
  }
  return blocks;
}

function wrapRuns(
  ctx: CanvasRenderingContext2D,
  runs: StyledRun[],
  maxWidth: number,
  fallbackFontSize: number,
): LayoutLine[] {
  const lines: LayoutLine[] = [];
  let current: Array<StyledRun & { width: number }> = [];
  let currentWidth = 0;

  const pushLine = () => {
    // Trim trailing whitespace on wrapped line
    while (current.length > 0 && /^\s+$/.test(current[current.length - 1].text)) {
      const removed = current.pop()!;
      currentWidth -= removed.width;
    }
    const maxFont = current.reduce((m, r) => Math.max(m, r.fontSize), fallbackFontSize);
    lines.push({
      runs: current,
      width: Math.max(0, currentWidth),
      height: maxFont * 1.32,
      fontSize: maxFont,
    });
    current = [];
    currentWidth = 0;
  };

  if (runs.length === 0) {
    lines.push({ runs: [], width: 0, height: fallbackFontSize * 1.32, fontSize: fallbackFontSize });
    return lines;
  }

  for (const run of runs) {
    if (run.text === "\n") {
      pushLine();
      continue;
    }
    ctx.font = resolveFont(run);
    const tokens = run.text.split(/(\s+)/).filter((t) => t.length > 0);
    for (const token of tokens) {
      const isSpace = /^\s+$/.test(token);
      if (isSpace && current.length === 0) continue;
      const tokenWidth = ctx.measureText(token).width;

      if (currentWidth + tokenWidth > maxWidth && current.length > 0 && !isSpace) {
        pushLine();
      }

      if (tokenWidth > maxWidth && !isSpace) {
        // Break oversized single word by characters
        let chunk = "";
        let chunkWidth = 0;
        for (const ch of token) {
          const chW = ctx.measureText(ch).width;
          if (currentWidth + chunkWidth + chW > maxWidth && (current.length > 0 || chunk.length > 0)) {
            if (chunk) {
              current.push({ ...run, text: chunk, width: chunkWidth });
              currentWidth += chunkWidth;
              chunk = "";
              chunkWidth = 0;
            }
            pushLine();
          }
          chunk += ch;
          chunkWidth += chW;
        }
        if (chunk) {
          current.push({ ...run, text: chunk, width: chunkWidth });
          currentWidth += chunkWidth;
        }
      } else {
        current.push({ ...run, text: token, width: tokenWidth });
        currentWidth += tokenWidth;
      }
    }
  }

  if (current.length > 0 || lines.length === 0) {
    pushLine();
  }

  return lines;
}

export function drawRichText(ctx: CanvasRenderingContext2D, doc: RichTextDoc, opts: RichCanvasOptions): void {
  const { x, y, w, h, baseFontSize, baseColor, padding } = opts;
  const baseFontFamily = getFontCssFamily(opts.baseFontFamily);

  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.textBaseline = "top";
  ctx.textAlign = "left";

  const blocks = flattenDocToBlocks(doc, baseFontSize, baseFontFamily, baseColor);
  const contentLeft = x + padding;
  const contentWidth = Math.max(12, w - padding * 2);
  let cursorY = y + padding;
  const bottomLimit = y + h;

  for (let bIdx = 0; bIdx < blocks.length; bIdx++) {
    const block = blocks[bIdx];
    if (cursorY >= bottomLimit) break;

    const blockLeft = contentLeft + block.indent;
    const availWidth = Math.max(12, contentWidth - block.indent);
    const lines = wrapRuns(ctx, block.runs, availWidth, block.fontSize);
    const blockTop = cursorY;

    if (block.blockquote) {
      const totalH = lines.reduce((sum, l) => sum + l.height, 0);
      ctx.save();
      ctx.fillStyle = baseColor;
      ctx.globalAlpha = 0.28;
      ctx.fillRect(contentLeft + Math.max(0, block.indent - Math.round(baseFontSize * 0.55)), blockTop + 2, 3, Math.max(10, totalH - 4));
      ctx.restore();
    }

    for (let lIdx = 0; lIdx < lines.length; lIdx++) {
      if (cursorY >= bottomLimit) break;
      const line = lines[lIdx];

      // Draw list/task marker on first line of block
      if (lIdx === 0 && block.marker) {
        if (block.marker.kind === "task") {
          const boxSize = Math.max(10, Math.round(baseFontSize * 0.72));
          const bx = blockLeft - Math.round(baseFontSize * 1.15);
          const by = cursorY + Math.round((line.height - boxSize) * 0.42);
          ctx.save();
          ctx.strokeStyle = baseColor;
          ctx.lineWidth = Math.max(1.25, baseFontSize * 0.08);
          if (block.marker.checked) {
            ctx.fillStyle = "#155fd5";
            ctx.beginPath();
            if (typeof ctx.roundRect === "function") ctx.roundRect(bx, by, boxSize, boxSize, 3);
            else ctx.rect(bx, by, boxSize, boxSize);
            ctx.fill();
            ctx.strokeStyle = "#ffffff";
            ctx.lineWidth = Math.max(1.5, boxSize * 0.14);
            ctx.beginPath();
            ctx.moveTo(bx + boxSize * 0.22, by + boxSize * 0.52);
            ctx.lineTo(bx + boxSize * 0.44, by + boxSize * 0.74);
            ctx.lineTo(bx + boxSize * 0.8, by + boxSize * 0.28);
            ctx.stroke();
          } else {
            ctx.globalAlpha = 0.65;
            ctx.beginPath();
            if (typeof ctx.roundRect === "function") ctx.roundRect(bx, by, boxSize, boxSize, 3);
            else ctx.rect(bx, by, boxSize, boxSize);
            ctx.stroke();
          }
          ctx.restore();
        } else {
          ctx.save();
          ctx.font = resolveFont({
            bold: block.marker.kind === "bullet",
            italic: false,
            code: false,
            fontSize: baseFontSize,
            fontFamily: baseFontFamily,
          });
          ctx.fillStyle = baseColor;
          const markerOffset =
            block.marker.kind === "ordered" ? Math.round(baseFontSize * 1.3) : Math.round(baseFontSize * 0.9);
          ctx.fillText(block.marker.text, blockLeft - markerOffset, cursorY + (line.height - baseFontSize) * 0.15);
          ctx.restore();
        }
      }

      let drawX = blockLeft;
      if (block.align === "center") {
        drawX = blockLeft + Math.max(0, (availWidth - line.width) / 2);
      } else if (block.align === "right") {
        drawX = blockLeft + Math.max(0, availWidth - line.width);
      }

      for (const run of line.runs) {
        ctx.font = resolveFont(run);
        const topOffset = cursorY + (line.height - run.fontSize) * 0.18;

        if (run.highlight) {
          ctx.save();
          ctx.fillStyle = run.highlight;
          ctx.fillRect(drawX - 1, topOffset - 1, run.width + 2, run.fontSize * 1.16);
          ctx.restore();
        } else if (run.code) {
          ctx.save();
          ctx.fillStyle = "rgba(127, 127, 127, 0.16)";
          ctx.fillRect(drawX - 2, topOffset - 1, run.width + 4, run.fontSize * 1.15);
          ctx.restore();
        }

        ctx.save();
        ctx.fillStyle = run.color;
        if (block.marker?.kind === "task" && block.marker.checked) {
          ctx.globalAlpha = 0.62;
        }
        ctx.fillText(run.text, drawX, topOffset);

        const strokeThickness = Math.max(1, run.fontSize * 0.065);
        if (run.underline) {
          ctx.fillRect(drawX, topOffset + run.fontSize * 1.04, run.width, strokeThickness);
        }
        if (run.strike) {
          ctx.fillRect(drawX, topOffset + run.fontSize * 0.56, run.width, strokeThickness);
        }
        ctx.restore();

        drawX += run.width;
      }

      cursorY += line.height;
    }

    if (bIdx < blocks.length - 1) {
      cursorY += block.spaceAfter;
    }
  }

  ctx.restore();
}
