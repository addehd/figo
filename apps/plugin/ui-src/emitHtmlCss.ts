/**
 * Figo IR → HTML/CSS emitter.
 *
 * ============================================================================
 * Figma Auto Layout → CSS flexbox mapping (conceptual + enum parity)
 * ============================================================================
 *
 * Gate: We emit flex ONLY when IR `layout.kind === 'flex'` (Figma Auto Layout).
 * Manual frames (`layout.kind === 'absolute'`) use geometry snapshots only — never
 * infer flex from pixel positions.
 *
 * Axes (flex-direction):
 *   - Figma `layoutMode: HORIZONTAL`  → `flex-direction: row`
 *   - Figma `layoutMode: VERTICAL`    → `flex-direction: column`
 *
 * Primary axis (justify-content) ← `primaryAxisAlignItems`:
 *   MIN            → flex-start
 *   CENTER         → center
 *   MAX            → flex-end
 *   SPACE_BETWEEN  → space-between
 *   SPACE_AROUND   → space-around
 *   SPACE_EVENLY   → space-evenly
 *
 * Counter axis (align-items) ← `counterAxisAlignItems`:
 *   MIN       → flex-start
 *   CENTER    → center
 *   MAX       → flex-end
 *   STRETCH   → stretch
 *   BASELINE  → baseline
 *
 * Per-child cross override (align-self) ← `layoutAlign` (when not INHERIT):
 *   MIN | CENTER | MAX | STRETCH → same CSS as align-items row above.
 *
 * Padding vs gap:
 *   - Frame padding (paddingTop/Right/Bottom/Left) → CSS `padding` on the flex container.
 *   - `itemSpacing` → CSS `gap` (sibling spacing only — never substitute for padding).
 *
 * Sizing trilogy (`layoutSizingHorizontal` / `Vertical` on Auto Layout children):
 *   FIXED → explicit width/height in px from computed box on that axis (flex-basis auto).
 *   HUG   → `width`/`height: fit-content` (main axis); flex-shrink 0 on that axis.
 *   FILL  → `flex: max(layoutGrow,1) 1 0%` + `min-width: 0` (row) or `min-height: 0` (column).
 *
 * Text-in-flex: fill-width text gets `min-width: 0` + `overflow-wrap: break-word` to avoid
 * flex overflow bugs; hug-width uses `fit-content`.
 *
 * Constraints (`constraints.horizontal` / `vertical`): captured in IR for future smarter
 * absolute positioning — not emitted in v1.
 * ============================================================================
 */

import type { AlignCross, AlignMain, Axis, Box, FigoNode, FlexLayout } from "../shared/ir";
import { isFlexLayout } from "../shared/ir";

export function sanitizeClassName(name: string): string {
  return name
    .replace(/[^a-zA-Z0-9-_]/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-+/g, "-");
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Collapse whitespace for stable fixture comparisons */
export function normalizeHtmlWhitespace(html: string): string {
  return html
    .split("\n")
    .map((l) => l.trimEnd())
    .join("\n")
    .trim();
}

function quoteCssFontFamily(name: string): string {
  const escaped = name.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
  return `'${escaped}'`;
}

function cssJustifyMain(m: AlignMain): string {
  switch (m) {
    case "start":
      return "flex-start";
    case "end":
      return "flex-end";
    case "center":
      return "center";
    case "space-between":
      return "space-between";
    case "space-around":
      return "space-around";
    case "space-evenly":
      return "space-evenly";
  }
}

function cssAlignCross(a: AlignCross): string {
  switch (a) {
    case "start":
      return "flex-start";
    case "end":
      return "flex-end";
    case "center":
      return "center";
    case "stretch":
      return "stretch";
    case "baseline":
      return "baseline";
  }
}

function pushPaint(out: string[], paint?: FigoNode["paint"]): void {
  if (!paint) return;
  if (paint.background) out.push(`background-color: ${paint.background}`);
  if (paint.opacity !== undefined && paint.opacity !== 1) {
    out.push(`opacity: ${paint.opacity}`);
  }
  if (paint.borderRadius !== undefined) {
    out.push(`border-radius: ${paint.borderRadius}px`);
  }
}

function pushTypography(out: string[], node: FigoNode): void {
  const ts = node.text?.style;
  if (!ts) return;

  if (ts.fontFamily) out.push(`font-family: ${quoteCssFontFamily(ts.fontFamily)}`);
  if (typeof ts.fontWeight === "number") out.push(`font-weight: ${ts.fontWeight}`);
  if (ts.fontStyle === "italic") out.push("font-style: italic");
  if (typeof ts.fontSize === "number") out.push(`font-size: ${ts.fontSize}px`);
  if (ts.lineHeight) out.push(`line-height: ${ts.lineHeight}`);
  if (ts.letterSpacing) out.push(`letter-spacing: ${ts.letterSpacing}`);
  if (ts.textAlign) out.push(`text-align: ${ts.textAlign}`);

  switch (ts.autoResize) {
    case "truncate":
      out.push("white-space: nowrap", "overflow: hidden", "text-overflow: ellipsis");
      break;
    case "height":
      out.push("overflow: hidden");
      break;
    default:
      break;
  }
}

function flexContainerCss(fl: FlexLayout): string[] {
  const dir = fl.axis === "horizontal" ? "row" : "column";
  const wrap = fl.wrap ? "wrap" : "nowrap";
  const p = fl.padding;
  return [
    "display: flex",
    `flex-direction: ${dir}`,
    `flex-wrap: ${wrap}`,
    `gap: ${fl.gap}px`,
    `padding: ${p.top}px ${p.right}px ${p.bottom}px ${p.left}px`,
    `justify-content: ${cssJustifyMain(fl.main)}`,
    `align-items: ${cssAlignCross(fl.cross)}`,
  ];
}

function flexItemCss(node: FigoNode, parentAxis: Axis): string[] {
  const out: string[] = [];
  const grow = node.grow ?? 0;

  if (node.alignSelf) {
    out.push(`align-self: ${cssAlignCross(node.alignSelf)}`);
  }

  const sz = node.sizing;

  if (!sz) {
    out.push(`flex: ${grow} 1 auto`);
    out.push(`width: ${node.box.width}px`, `height: ${node.box.height}px`);
    if (node.text) out.push("min-width: 0");
    return out;
  }

  if (parentAxis === "horizontal") {
    if (sz.h === "fill") {
      const g = Math.max(grow, 1);
      out.push(`flex: ${g} 1 0%`, "min-width: 0");
      if (node.text) out.push("overflow-wrap: break-word");
    } else if (sz.h === "hug") {
      out.push(`flex: ${grow} 0 auto`, "width: fit-content", "max-width: 100%");
    } else {
      out.push(`flex: ${grow} 1 auto`, `width: ${node.box.width}px`);
    }

    if (sz.v === "fill" && !node.alignSelf) {
      out.push("align-self: stretch");
    }
  } else {
    if (sz.v === "fill") {
      const g = Math.max(grow, 1);
      out.push(`flex: ${g} 1 0%`, "min-height: 0");
    } else if (sz.v === "hug") {
      out.push(`flex: ${grow} 0 auto`, "height: fit-content");
    } else {
      out.push(`flex: ${grow} 1 auto`, `height: ${node.box.height}px`);
    }

    if (sz.h === "fill" && !node.alignSelf) {
      out.push("align-self: stretch");
    }
    if (node.text && sz.h === "fill") {
      out.push("min-width: 0", "overflow-wrap: break-word");
    }
  }

  if (parentAxis === "horizontal") {
    out.push(`min-height: ${node.box.height}px`);
  } else {
    out.push(`min-width: ${node.box.width}px`);
  }

  return out;
}

function absoluteChildCss(node: FigoNode, parent: Box): string[] {
  const st: string[] = ["position: absolute"];
  const { x, y, width, height } = node.box;
  const pw = parent.width;
  const ph = parent.height;

  let cx = false;
  let cy = false;

  if (pw > 0 && width > 0) {
    const nodeCx = x + width / 2;
    const parentCx = pw / 2;
    cx = Math.abs(nodeCx - parentCx) < 5;
    st.push(`width: ${((width / pw) * 100).toFixed(2)}%`);
  }

  if (ph > 0 && height > 0) {
    const nodeCy = y + height / 2;
    const parentCy = ph / 2;
    cy = Math.abs(nodeCy - parentCy) < 5;
    st.push(`height: ${((height / ph) * 100).toFixed(2)}%`);
  }

  if (pw > 0 && width > 0) {
    if (cx) st.push("left: 50%");
    else st.push(`left: ${((x / pw) * 100).toFixed(2)}%`);
  }

  if (ph > 0 && height > 0) {
    if (cy) st.push("top: 50%");
    else st.push(`top: ${((y / ph) * 100).toFixed(2)}%`);
  }

  if (cx && cy) st.push("transform: translate(-50%, -50%)");
  else if (cx) st.push("transform: translateX(-50%)");
  else if (cy) st.push("transform: translateY(-50%)");

  return st;
}

/** Absolute placement using px (Figma child x/y are parent-relative). Used for Auto Layout frames inside manual-layout parents. */
function absoluteFlexFramePxCss(node: FigoNode): string[] {
  const { x, y, width, height } = node.box;
  return [
    "position: absolute",
    `left: ${x}px`,
    `top: ${y}px`,
    `width: ${width}px`,
    `height: ${height}px`,
  ];
}

type EmitCtx = {
  isRoot: boolean;
  indent: number;
  parentBox: Box | null;
  parentIsFlex: boolean;
  parentFlexAxis: Axis | null;
};

export function emitHtmlCss(root: FigoNode): string {
  return emitNode(root, {
    isRoot: true,
    indent: 0,
    parentBox: null,
    parentIsFlex: false,
    parentFlexAxis: null,
  });
}

function emitNode(node: FigoNode, ctx: EmitCtx): string {
  const spaces = "  ".repeat(ctx.indent);
  const cls = sanitizeClassName(node.name || "node");
  const styles: string[] = [];

  pushPaint(styles, node.paint);
  pushTypography(styles, node);

  if (ctx.isRoot) {
    styles.push("position: relative");
    styles.push(`width: ${node.box.width}px`, `height: ${node.box.height}px`);
    if (isFlexLayout(node.layout)) {
      styles.push(...flexContainerCss(node.layout));
    }
  } else if (ctx.parentIsFlex && ctx.parentFlexAxis) {
    styles.push(...flexItemCss(node, ctx.parentFlexAxis));
    if (isFlexLayout(node.layout)) {
      styles.push(...flexContainerCss(node.layout));
      styles.push(`width: ${node.box.width}px`, `height: ${node.box.height}px`, "min-width: 0");
    }
  } else if (ctx.parentBox) {
    if (isFlexLayout(node.layout)) {
      styles.push(...absoluteFlexFramePxCss(node));
      styles.push(...flexContainerCss(node.layout));
    } else {
      styles.push(...absoluteChildCss(node, ctx.parentBox));
    }
  }

  const styleAttr = styles.length ? ` style="${styles.join("; ")}"` : "";
  const textBody = node.text?.content ? escapeHtml(node.text.content) : "";

  const childCtx: EmitCtx = {
    isRoot: false,
    indent: ctx.indent + 1,
    parentBox: node.box,
    parentIsFlex: isFlexLayout(node.layout),
    parentFlexAxis: isFlexLayout(node.layout) ? node.layout.axis : null,
  };

  const childBlocks = (node.children ?? []).map((c) => emitNode(c, childCtx));

  if (childBlocks.length > 0) {
    const lines: string[] = [];
    if (textBody) lines.push(`${spaces}  ${textBody}`);
    lines.push(...childBlocks);
    return `${spaces}<div class="${cls}"${styleAttr}>\n${lines.join("\n")}\n${spaces}</div>`;
  }

  return `${spaces}<div class="${cls}"${styleAttr}>${textBody}</div>`;
}
