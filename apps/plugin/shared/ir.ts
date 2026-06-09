/**
 * Figo intermediate representation — serialized from Figma plugin APIs.
 */

export type Axis = 'horizontal' | 'vertical';

export type SizingIntent = 'fixed' | 'hug' | 'fill';

/** Normalized primary-axis distribution (Figma primaryAxisAlignItems). */
export type AlignMain =
  | 'start'
  | 'center'
  | 'end'
  | 'space-between'
  | 'space-around'
  | 'space-evenly';

/** Normalized counter-axis alignment (Figma counterAxisAlignItems). */
export type AlignCross =
  | 'start'
  | 'center'
  | 'end'
  | 'stretch'
  | 'baseline';

export type FlexLayout = {
  kind: 'flex';
  axis: Axis;
  padding: { top: number; right: number; bottom: number; left: number };
  gap: number;
  wrap: boolean;
  main: AlignMain;
  cross: AlignCross;
};

export type AbsoluteLayout = {
  kind: 'absolute';
};

export type Box = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type TextStyle = {
  fontFamily?: string;
  fontWeight?: number;
  fontSize?: number;
  fontStyle?: 'normal' | 'italic';
  lineHeight?: string;
  letterSpacing?: string;
  textAlign?: 'left' | 'center' | 'right' | 'justify';
  /** Figma textAutoResize — informs emitter overflow/wrap hints */
  autoResize?: 'none' | 'width_height' | 'height' | 'truncate';
};

export type FigoNode = {
  id: string;
  name: string;
  /** Heuristic role (button, container, …) — distinct from Figma node.type */
  role: string;
  /** Raw Figma SceneNode type */
  figmaType: string;
  box: Box;
  layout: FlexLayout | AbsoluteLayout;
  /** Per-axis sizing intent when node participates as Auto Layout child */
  sizing?: { h: SizingIntent; v: SizingIntent };
  grow?: number;
  alignSelf?: AlignCross;
  constraints?: { h: string; v: string };
  paint?: {
    background?: string;
    opacity?: number;
    borderRadius?: number;
  };
  text?: { content: string; style?: TextStyle };
  svg?: string;
  comments?: unknown[];
  children?: FigoNode[];
};

export function isFlexLayout(
  l: FlexLayout | AbsoluteLayout,
): l is FlexLayout {
  return l.kind === 'flex';
}
