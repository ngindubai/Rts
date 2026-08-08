import { Graphics } from 'pixi.js';
import { Simulation } from '../sim/simulation';
import { Camera } from '../render/camera';
import { screenToTile, tileToScreen } from '../render/iso';
import { BuildingType, BUILDING_DATA } from '../data/buildingData';
import { RoadKind } from '../sim/world';
import { Building, Field, Person, Plot } from '../sim/entities';

export type UiMode =
  | { kind: 'select' }
  | { kind: 'placeBuilding'; building: BuildingType }
  | { kind: 'road'; road: RoadKind }
  | { kind: 'plot' }
  | { kind: 'field' };

export type Selection =
  | { kind: 'building'; id: number }
  | { kind: 'person'; id: number }
  | { kind: 'field'; id: number }
  | { kind: 'plot'; id: number }
  | null;

/**
 * Owns pointer interaction with the world: placement modes, drag
 * painting for roads and plots, selection, and the ghost preview.
 */
export class InputController {
  mode: UiMode = { kind: 'select' };
  selection: Selection = null;
  readonly preview = new Graphics();

  private dragStart: { x: number; y: number } | null = null;
  private roadTiles: Array<{ x: number; y: number }> = [];
  private roadSeen = new Set<number>();
  private lastRoadTile: { x: number; y: number } | null = null;
  private hoverTile: { x: number; y: number } | null = null;

  onModeChange: (() => void) | null = null;
  onSelectionChange: (() => void) | null = null;

  constructor(
    private readonly sim: Simulation,
    private readonly camera: Camera,
    private readonly canvas: HTMLCanvasElement,
  ) {
    this.bind();
  }

  setMode(mode: UiMode): void {
    this.mode = mode;
    this.dragStart = null;
    this.roadTiles = [];
    this.roadSeen.clear();
    this.lastRoadTile = null;
    if (mode.kind !== 'select') this.setSelection(null);
    this.onModeChange?.();
  }

  setSelection(sel: Selection): void {
    this.selection = sel;
    this.onSelectionChange?.();
  }

  private tileAtScreen(sx: number, sy: number): { x: number; y: number } {
    const world = this.camera.screenToWorld(sx, sy);
    const frac = screenToTile(world.x, world.y);
    return { x: Math.round(frac.x), y: Math.round(frac.y) };
  }

  private bind(): void {
    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.button === 0) this.onLeftDown(e);
      else if (e.button === 2) this.onRightClick(e);
    });
    window.addEventListener('pointermove', (e) => {
      this.hoverTile = this.tileAtScreen(e.clientX, e.clientY);
      if (this.dragStart && (this.mode.kind === 'road') && this.hoverTile) {
        this.extendRoad(this.hoverTile);
      }
    });
    window.addEventListener('pointerup', (e) => {
      if (e.button === 0) this.onLeftUp();
    });
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.setMode({ kind: 'select' });
    });
  }

  private onLeftDown(e: PointerEvent): void {
    const tile = this.tileAtScreen(e.clientX, e.clientY);
    switch (this.mode.kind) {
      case 'select': {
        this.selectAt(tile);
        break;
      }
      case 'placeBuilding': {
        const def = BUILDING_DATA[this.mode.building];
        const x = tile.x - (def.w >> 1);
        const y = tile.y - (def.h >> 1);
        if (this.sim.canPlaceBuilding(this.mode.building, x, y)) {
          this.sim.issue({ type: 'placeBuilding', building: this.mode.building, x, y });
        }
        break;
      }
      case 'road': {
        this.dragStart = tile;
        this.roadTiles = [];
        this.roadSeen.clear();
        this.lastRoadTile = null;
        this.extendRoad(tile);
        break;
      }
      case 'plot':
      case 'field': {
        this.dragStart = tile;
        break;
      }
    }
  }

  private onLeftUp(): void {
    if (this.mode.kind === 'road' && this.roadTiles.length > 0) {
      this.sim.issue({ type: 'paintRoad', kind: this.mode.road, tiles: this.roadTiles });
      this.roadTiles = [];
      this.roadSeen.clear();
      this.lastRoadTile = null;
      this.dragStart = null;
    } else if (this.mode.kind === 'plot' && this.dragStart && this.hoverTile) {
      const rect = normalise(this.dragStart, this.hoverTile);
      if (this.sim.canPlacePlot(rect.x, rect.y, rect.w, rect.h)) {
        this.sim.issue({ type: 'placePlot', ...rect });
      }
      this.dragStart = null;
    } else if (this.mode.kind === 'field' && this.dragStart && this.hoverTile) {
      const rect = normalise(this.dragStart, this.hoverTile);
      if (this.sim.canPlaceField(rect.x, rect.y, rect.w, rect.h)) {
        this.sim.issue({ type: 'placeField', ...rect });
      }
      this.dragStart = null;
    } else {
      this.dragStart = null;
    }
  }

  private onRightClick(_e: MouseEvent): void {
    if (this.mode.kind !== 'select') {
      this.setMode({ kind: 'select' });
    } else {
      this.setSelection(null);
    }
  }

  private selectAt(tile: { x: number; y: number }): void {
    // People first (they are small); then buildings under the cursor.
    let bestPerson: Person | null = null;
    let bestDist = 1.2;
    for (const p of this.sim.people.values()) {
      const d = Math.hypot(p.x - tile.x, p.y - tile.y);
      if (d < bestDist) {
        bestDist = d;
        bestPerson = p;
      }
    }
    if (bestPerson) {
      this.setSelection({ kind: 'person', id: bestPerson.id });
      return;
    }
    const b = this.sim.buildingAt(tile.x, tile.y);
    if (b) {
      // Houses select their whole plot for the extension panel.
      if (b.plotId !== null) {
        this.setSelection({ kind: 'plot', id: b.plotId });
      } else {
        this.setSelection({ kind: 'building', id: b.id });
      }
      return;
    }
    if (this.sim.world.inBounds(tile.x, tile.y)) {
      const idx = this.sim.world.idx(tile.x, tile.y);
      const fieldId = this.sim.world.fieldReserved[idx];
      if (fieldId !== 0) {
        this.setSelection({ kind: 'field', id: fieldId - 1 });
        return;
      }
      const plotId = this.sim.world.plotReserved[idx];
      if (plotId !== 0) {
        this.setSelection({ kind: 'plot', id: plotId - 1 });
        return;
      }
    }
    this.setSelection(null);
  }

  private extendRoad(tile: { x: number; y: number }): void {
    const from = this.lastRoadTile ?? tile;
    // Bresenham keeps drag painting continuous.
    let x = from.x;
    let y = from.y;
    const dx = Math.abs(tile.x - x);
    const dy = Math.abs(tile.y - y);
    const sx = x < tile.x ? 1 : -1;
    const sy = y < tile.y ? 1 : -1;
    let err = dx - dy;
    for (;;) {
      const key = y * this.sim.world.width + x;
      if (!this.roadSeen.has(key)) {
        this.roadSeen.add(key);
        this.roadTiles.push({ x, y });
      }
      if (x === tile.x && y === tile.y) break;
      const e2 = 2 * err;
      if (e2 > -dy) {
        err -= dy;
        x += sx;
      }
      if (e2 < dx) {
        err += dx;
        y += sy;
      }
    }
    this.lastRoadTile = tile;
  }

  /** Redraws the ghost preview; call once per frame. */
  updatePreview(): void {
    const g = this.preview;
    g.clear();
    if (!this.hoverTile) return;
    switch (this.mode.kind) {
      case 'placeBuilding': {
        const def = BUILDING_DATA[this.mode.building];
        const x = this.hoverTile.x - (def.w >> 1);
        const y = this.hoverTile.y - (def.h >> 1);
        const ok = this.sim.canPlaceBuilding(this.mode.building, x, y);
        drawRect(g, x, y, def.w, def.h, ok);
        break;
      }
      case 'road': {
        for (const t of this.roadTiles) {
          drawRect(g, t.x, t.y, 1, 1, this.sim.canPaintRoad(t.x, t.y));
        }
        if (!this.dragStart) drawRect(g, this.hoverTile.x, this.hoverTile.y, 1, 1, this.sim.canPaintRoad(this.hoverTile.x, this.hoverTile.y));
        break;
      }
      case 'plot': {
        if (this.dragStart) {
          const rect = normalise(this.dragStart, this.hoverTile);
          drawRect(g, rect.x, rect.y, rect.w, rect.h, this.sim.canPlacePlot(rect.x, rect.y, rect.w, rect.h));
        } else {
          drawRect(g, this.hoverTile.x, this.hoverTile.y, 2, 3, false);
        }
        break;
      }
      case 'field': {
        if (this.dragStart) {
          const rect = normalise(this.dragStart, this.hoverTile);
          drawRect(g, rect.x, rect.y, rect.w, rect.h, this.sim.canPlaceField(rect.x, rect.y, rect.w, rect.h));
        } else {
          drawRect(g, this.hoverTile.x, this.hoverTile.y, 3, 3, this.sim.canPlaceField(this.hoverTile.x, this.hoverTile.y, 3, 3));
        }
        break;
      }
      case 'select': {
        const sel = this.selection;
        if (sel?.kind === 'building') {
          const b = this.sim.buildings.get(sel.id);
          if (b) outlineRect(g, b.x, b.y, b.w, b.h);
        } else if (sel?.kind === 'field') {
          const f = this.sim.fields.get(sel.id);
          if (f) outlineRect(g, f.x, f.y, f.w, f.h);
        } else if (sel?.kind === 'plot') {
          const p = this.sim.plots.get(sel.id);
          if (p) outlineRect(g, p.x, p.y, p.w, p.h);
        }
        break;
      }
    }
  }

  selectedBuilding(): Building | null {
    return this.selection?.kind === 'building' ? (this.sim.buildings.get(this.selection.id) ?? null) : null;
  }

  selectedPerson(): Person | null {
    return this.selection?.kind === 'person' ? (this.sim.people.get(this.selection.id) ?? null) : null;
  }

  selectedField(): Field | null {
    return this.selection?.kind === 'field' ? (this.sim.fields.get(this.selection.id) ?? null) : null;
  }

  selectedPlot(): Plot | null {
    return this.selection?.kind === 'plot' ? (this.sim.plots.get(this.selection.id) ?? null) : null;
  }
}

function normalise(a: { x: number; y: number }, b: { x: number; y: number }): { x: number; y: number; w: number; h: number } {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.abs(a.x - b.x) + 1, h: Math.abs(a.y - b.y) + 1 };
}

function drawRect(g: Graphics, x: number, y: number, w: number, h: number, ok: boolean): void {
  const corners = [
    tileToScreen(x - 0.5, y - 0.5),
    tileToScreen(x + w - 0.5, y - 0.5),
    tileToScreen(x + w - 0.5, y + h - 0.5),
    tileToScreen(x - 0.5, y + h - 0.5),
  ];
  g.moveTo(corners[0].x, corners[0].y)
    .lineTo(corners[1].x, corners[1].y)
    .lineTo(corners[2].x, corners[2].y)
    .lineTo(corners[3].x, corners[3].y)
    .closePath()
    .fill({ color: ok ? 0x66cc66 : 0xcc5555, alpha: 0.35 })
    .stroke({ color: ok ? 0x2f9e44 : 0xa03030, width: 2, alpha: 0.9 });
}

function outlineRect(g: Graphics, x: number, y: number, w: number, h: number): void {
  const corners = [
    tileToScreen(x - 0.5, y - 0.5),
    tileToScreen(x + w - 0.5, y - 0.5),
    tileToScreen(x + w - 0.5, y + h - 0.5),
    tileToScreen(x - 0.5, y + h - 0.5),
  ];
  g.moveTo(corners[0].x, corners[0].y)
    .lineTo(corners[1].x, corners[1].y)
    .lineTo(corners[2].x, corners[2].y)
    .lineTo(corners[3].x, corners[3].y)
    .closePath()
    .stroke({ color: 0xf2e3bd, width: 2, alpha: 0.9 });
}
