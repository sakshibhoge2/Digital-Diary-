export const PAGE_WIDTH = 600;
export const PAGE_HEIGHT = 800;
export const drawingTools = ['fountain', 'ballpoint', 'pencil', 'highlighter'] as const;
export type DrawingTool = typeof drawingTools[number];
export type ActiveTool = DrawingTool | 'eraser';
// Coordinates and pressure are in logical paper units, independent of screen pixels.
export type DrawingPoint = [number, number, number];
export type PageAnchor = {
  position: number; pageOffset: number; page: number; x: number; y: number; kind?: 'page' | 'text'; detached?: boolean;
};
export type DrawingStroke = {
  id: string; anchor: PageAnchor; tool: DrawingTool; color: string; width: number; opacity: number;
  seed: number; points: DrawingPoint[];
  textRange?: { end: number; offset: number };
};
export type DrawingDocument = { version: 1; strokes: DrawingStroke[] };
export type Brush = { tool: ActiveTool; color: string; width: number; opacity: number; eraser: 'partial' | 'stroke'; stylusOnly: boolean };
export type ProjectedStroke = { stroke: DrawingStroke; page: number; dx: number; dy: number; sourceId?: string };
export const inkPalette = [
  ['Midnight Blue', '#182B52'], ['Royal Blue', '#244A9B'], ['Ink Black', '#202020'],
  ['Burgundy', '#832D3B'], ['Forest Green', '#304D36'], ['Vintage Brown', '#653C25'],
  ['Lavender', '#8064A2'], ['Dusty Rose', '#C48291'],
] as const;
export const markerPalette = [
  ['Pastel yellow', '#F4DA69'], ['Soft pink', '#EBA0B7'], ['Mint green', '#88CFA6'],
  ['Lavender', '#B5A0E1'], ['Sky blue', '#86C8E8'], ['Peach', '#F2AC82'],
] as const;
export const defaultBrush: Brush = { tool: 'fountain', color: '#182B52', width: 3, opacity: 1, eraser: 'partial', stylusOnly: false };
