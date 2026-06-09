// This plugin runs in the Figma environment and communicates with the UI
import type {
  AbsoluteLayout,
  AlignCross,
  AlignMain,
  Axis,
  Box,
  FigoNode,
  FlexLayout,
  SizingIntent,
  TextStyle,
} from "../shared/ir";

figma.showUI(__html__, { width: 400, height: 600, themeColors: true });

figma.on("selectionchange", () => {
  sendSelectionToUI();
});

sendSelectionToUI();

async function sendSelectionToUI() {
  const selection = figma.currentPage.selection;

  if (selection.length === 0) {
    figma.ui.postMessage({
      type: "selection",
      data: null,
    });
    return;
  }

  const selectionData = await Promise.all(
    selection.map(async (node) => {
      const nodeData = serializeSceneNode(node, false);

      if ("exportAsync" in node) {
        try {
          console.log(`Exporting SVG for node: ${node.name} (${node.type})`);
          const svgData = await node.exportAsync({
            format: "SVG",
            svgOutlineText: true,
            svgIdAttribute: false,
            svgSimplifyStroke: true,
            contentsOnly: true,
          });

          const svgString = String.fromCharCode.apply(null, svgData as unknown as number[]);
          nodeData.svg = svgString;
          console.log(`SVG exported successfully. Length: ${svgString.length} characters`);
        } catch (error) {
          console.error(`Failed to export SVG for node ${node.name}:`, error);
        }
      } else {
        console.log(`Node ${node.name} (${node.type}) does not support exportAsync`);
      }

      return nodeData;
    }),
  );

  const nodeIds = selectionData.map((n) => n.id);
  const allComments = await fetchComments(figma.fileKey || "", nodeIds);

  selectionData.forEach((node: FigoNode) => {
    node.comments = allComments.filter(
      (comment: { client_meta?: { node_id?: string } }) =>
        comment.client_meta?.node_id === node.id,
    );
  });

  figma.ui.postMessage({
    type: "selection",
    data: selectionData,
    fileKey: figma.fileKey,
  });
}

function extractColor(fills: readonly Paint[] | PluginAPI["mixed"]): string | undefined {
  if (fills === figma.mixed || !Array.isArray(fills) || fills.length === 0) {
    return undefined;
  }

  const solidFill = fills.find((fill) => fill.type === "SOLID" && fill.visible !== false);
  if (solidFill && solidFill.type === "SOLID") {
    const { r, g, b } = solidFill.color;
    const a = solidFill.opacity ?? 1;
    if (a === 1) {
      return `#${Math.round(r * 255)
        .toString(16)
        .padStart(2, "0")}${Math.round(g * 255)
        .toString(16)
        .padStart(2, "0")}${Math.round(b * 255).toString(16).padStart(2, "0")}`;
    }
    return `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, ${a})`;
  }
  return undefined;
}

function inferRole(node: SceneNode): string {
  const name = node.name.toLowerCase();

  if (name.includes("button") || name.includes("btn")) return "button";
  if (name.includes("input") || name.includes("textfield")) return "input";
  if (name.includes("map")) return "map";
  if (name.includes("sheet") || name.includes("modal")) return "sheet";
  if (name.includes("pin") || name.includes("marker")) return "pin";
  if (node.type === "FRAME" || node.type === "GROUP") return "container";

  return node.type.toLowerCase();
}

function readBox(node: SceneNode): Box {
  if ("width" in node && "height" in node && "x" in node && "y" in node) {
    return {
      x: Math.round(node.x),
      y: Math.round(node.y),
      width: Math.round(node.width),
      height: Math.round(node.height),
    };
  }
  return { x: 0, y: 0, width: 0, height: 0 };
}

function extractCornerRadius(node: SceneNode): number | undefined {
  if (!("cornerRadius" in node)) return undefined;
  const cr = node.cornerRadius;
  if (typeof cr === "number" && !Number.isNaN(cr)) {
    return Math.round(cr);
  }
  return undefined;
}

function extractPaint(node: SceneNode): FigoNode["paint"] | undefined {
  const paint: NonNullable<FigoNode["paint"]> = {};
  if ("fills" in node) {
    const bg = extractColor(node.fills);
    if (bg) paint.background = bg;
  }
  if ("opacity" in node && typeof node.opacity === "number") {
    paint.opacity = node.opacity;
  }
  const br = extractCornerRadius(node);
  if (br !== undefined) paint.borderRadius = br;

  return Object.keys(paint).length ? paint : undefined;
}

function mapPrimaryAlign(raw: string): AlignMain {
  switch (raw) {
    case "MIN":
      return "start";
    case "CENTER":
      return "center";
    case "MAX":
      return "end";
    case "SPACE_BETWEEN":
      return "space-between";
    case "SPACE_AROUND":
      return "space-around";
    case "SPACE_EVENLY":
      return "space-evenly";
    default:
      return "start";
  }
}

function mapCrossAlign(raw: string): AlignCross {
  switch (raw) {
    case "MIN":
      return "start";
    case "CENTER":
      return "center";
    case "MAX":
      return "end";
    case "BASELINE":
      return "baseline";
    case "STRETCH":
      return "stretch";
    default:
      return "start";
  }
}

function mapSizing(raw: unknown): SizingIntent | undefined {
  if (raw === "FIXED") return "fixed";
  if (raw === "HUG") return "hug";
  if (raw === "FILL") return "fill";
  return undefined;
}

function tryReadFlexLayout(node: SceneNode): FlexLayout | null {
  if (!("layoutMode" in node)) return null;
  const frame = node as FrameNode;
  if (frame.layoutMode === "NONE") return null;

  const axis: Axis = frame.layoutMode === "HORIZONTAL" ? "horizontal" : "vertical";

  return {
    kind: "flex",
    axis,
    padding: {
      top: Math.round(frame.paddingTop),
      right: Math.round(frame.paddingRight),
      bottom: Math.round(frame.paddingBottom),
      left: Math.round(frame.paddingLeft),
    },
    gap: Math.round(frame.itemSpacing),
    wrap: frame.layoutWrap === "WRAP",
    main: mapPrimaryAlign(String(frame.primaryAxisAlignItems)),
    cross: mapCrossAlign(String(frame.counterAxisAlignItems)),
  };
}

function mapTextAlign(raw: string): TextStyle["textAlign"] {
  switch (raw) {
    case "LEFT":
      return "left";
    case "RIGHT":
      return "right";
    case "CENTER":
      return "center";
    case "JUSTIFIED":
      return "justify";
    default:
      return "left";
  }
}

function mapAutoResize(raw: string): TextStyle["autoResize"] {
  switch (raw) {
    case "NONE":
      return "none";
    case "WIDTH_AND_HEIGHT":
      return "width_height";
    case "HEIGHT":
      return "height";
    case "TRUNCATE":
      return "truncate";
    default:
      return "none";
  }
}

function extractTextStyle(text: TextNode): TextStyle | undefined {
  const style: TextStyle = {};

  if (text.fontName !== figma.mixed) {
    style.fontFamily = text.fontName.family;
    const fs = text.fontName.style.toLowerCase();
    style.fontStyle = fs.includes("italic") ? "italic" : "normal";
    if (!style.fontWeight) {
      if (fs.includes("bold") || fs.includes("black")) style.fontWeight = 700;
      else if (fs.includes("medium")) style.fontWeight = 500;
      else if (fs.includes("light")) style.fontWeight = 300;
    }
  }

  if (typeof text.fontWeight === "number" && text.fontWeight !== figma.mixed) {
    style.fontWeight = text.fontWeight;
  }

  if (typeof text.fontSize === "number" && text.fontSize !== figma.mixed) {
    style.fontSize = text.fontSize;
  }

  if (text.lineHeight !== figma.mixed) {
    const lh = text.lineHeight;
    if (lh.unit === "AUTO") {
      /* omit — CSS normal */
    } else if (lh.unit === "PIXELS") {
      style.lineHeight = `${lh.value}px`;
    } else if (lh.unit === "PERCENT") {
      style.lineHeight = `${lh.value}%`;
    }
  }

  if (text.letterSpacing !== figma.mixed) {
    const ls = text.letterSpacing;
    if (ls.unit === "PIXELS") {
      style.letterSpacing = `${ls.value}px`;
    } else if (ls.unit === "PERCENT") {
      style.letterSpacing = `${ls.value}%`;
    }
  }

  if (text.textAlignHorizontal !== figma.mixed) {
    style.textAlign = mapTextAlign(String(text.textAlignHorizontal));
  }

  if (text.textAutoResize !== figma.mixed) {
    style.autoResize = mapAutoResize(String(text.textAutoResize));
  }

  return Object.keys(style).length ? style : undefined;
}

function cleanupNode(node: FigoNode): FigoNode {
  if (node.paint && Object.keys(node.paint).length === 0) delete node.paint;
  if (node.comments?.length === 0) delete node.comments;
  return node;
}

/** Serialize a scene subtree into Figo IR. */
function serializeSceneNode(node: SceneNode, parentIsAutoLayoutFrame: boolean): FigoNode {
  const flexLayout = tryReadFlexLayout(node);
  const layout: FlexLayout | AbsoluteLayout = flexLayout ?? { kind: "absolute" };

  const element: FigoNode = {
    id: node.id,
    name: node.name,
    role: inferRole(node),
    figmaType: node.type,
    box: readBox(node),
    layout,
    paint: extractPaint(node),
  };

  if ("constraints" in node) {
    element.constraints = {
      h: String(node.constraints.horizontal),
      v: String(node.constraints.vertical),
    };
  }

  if (parentIsAutoLayoutFrame && "layoutSizingHorizontal" in node) {
    const n = node as LayoutMixin & SceneNode;
    const h = mapSizing(n.layoutSizingHorizontal as unknown as string);
    const v = mapSizing(n.layoutSizingVertical as unknown as string);
    if (h && v) element.sizing = { h, v };
  }

  if (parentIsAutoLayoutFrame && "layoutGrow" in node) {
    const g = (node as LayoutMixin & { layoutGrow?: number }).layoutGrow;
    if (typeof g === "number") element.grow = g;
  }

  if (parentIsAutoLayoutFrame && "layoutAlign" in node) {
    const la = String((node as { layoutAlign?: string }).layoutAlign);
    if (la !== "INHERIT") element.alignSelf = mapCrossAlign(la);
  }

  if (node.type === "TEXT") {
    const t = node as TextNode;
    element.text = {
      content: t.characters,
      style: extractTextStyle(t),
    };
  }

  if ("children" in node && node.children.length > 0) {
    const flexParent = flexLayout !== null;
    element.children = node.children.map((c) => serializeSceneNode(c, flexParent));
  }

  return cleanupNode(element);
}

async function fetchComments(fileKey: string, nodeIds: string[]): Promise<any[]> {
  const accessToken = await figma.clientStorage.getAsync("figmaAccessToken");

  if (!accessToken) {
    console.log("No access token available, skipping comments fetch");
    return [];
  }

  try {
    const response = await fetch(`https://api.figma.com/v1/files/${fileKey}/comments`, {
      headers: {
        "X-Figma-Token": accessToken,
      },
    });

    if (!response.ok) {
      console.error("Failed to fetch comments:", response.statusText);
      return [];
    }

    const data = await response.json();
    return data.comments || [];
  } catch (err) {
    console.error("Error fetching comments:", err);
    return [];
  }
}

figma.ui.onmessage = async (msg) => {
  if (msg.type === "close") {
    figma.closePlugin();
  }

  if (msg.type === "saveToken") {
    await figma.clientStorage.setAsync("figmaAccessToken", msg.token);
    figma.ui.postMessage({ type: "tokenSaved" });
  }

  if (msg.type === "getToken") {
    const token = await figma.clientStorage.getAsync("figmaAccessToken");
    figma.ui.postMessage({ type: "token", token: token || "" });
  }

  if (msg.type === "clearToken") {
    await figma.clientStorage.deleteAsync("figmaAccessToken");
    figma.ui.postMessage({ type: "tokenCleared" });
  }
};
