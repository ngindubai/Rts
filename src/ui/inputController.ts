import { Graphics } from 'pixi.js';
import { Simulation } from '../sim/simulation';
import { Camera } from '../render/camera';
import { screenToTile, tileToScreen } from '../render/iso';
import { BuildingType, BUILDING_DATA } from '../data/buildingData';
import { RoadKind } from '../sim/world';
import { Building, Field, Person, Plot, Stance } from '../sim/entities';
import {
  CRENELLATION_COST,
  MoatState,
  PIT_COST_TIMBER,
  PITCH_DITCH_COST_PITCH,
  TrapKind,
  WALL_DATA,
  WallKind,
} from '../data/castleData';
import { Good } from '../data/goodsData';

export type UiMode =
  | { kind: 'select' }
  | { kind: 'placeBuilding'; building: BuildingType }
  | { kind: 'road'; road: RoadKind }
  | { kind: 'plot' }
  | { kind: 'field' }
  | { kind: 'wall'; wall: WallKind }
  | { kind: 'crenellate' }
  | { kind: 'demolishWall' }
  | { kind: 'moat' }
  | { kind: 'trap'; trap: TrapKind };

/** Modes painted by dragging a continuous line of tiles. */
function isPaintMode(mode: UiMode): boolean {
  return (
    mode.kind === 'road' ||
    mode.kind === 'wall' ||
    mode.kind === 'crenellate' ||
    mode.kind === 'demolishWall' ||
    mode.kind === 'moat' ||
    mode.kind === 'trap'
  );
}

export type Selection =
  | { kind: 'building'; id: number }
  | { kind: 'person'; id: number }
  | { kind: 'field'; id: number }
  | { kind: 'plot'; id: number }
  | { kind: 'units' }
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

  /** Selected soldier ids; the box-select and control groups feed this. */
  readonly selectedUnits = new Set<number>();
  private boxStartScreen: { x: number; y: number } | null = null;
  private boxNowScreen: { x: number; y: number } | null = null;
  /** Screen-space selection box for the overlay to draw. */
  selectionBox: { x: number; y: number; w: number; h: number } | null = null;
  private shiftHeld = false;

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
      if (this.dragStart && isPaintMode(this.mode) && this.hoverTile) {
        this.extendRoad(this.hoverTile);
      }
      if (this.boxStartScreen) {
        this.boxNowScreen = { x: e.clientX, y: e.clientY };
        const a = this.boxStartScreen;
        const b = this.boxNowScreen;
        this.selectionBox = {
          x: Math.min(a.x, b.x),
          y: Math.min(a.y, b.y),
          w: Math.abs(a.x - b.x),
          h: Math.abs(a.y - b.y),
        };
      }
    });
    window.addEventListener('pointerup', (e) => {
      if (e.button === 0) this.onLeftUp();
    });
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.setMode({ kind: 'select' });
      if (e.key === 'Shift') this.shiftHeld = true;
      // Control groups: ctrl+digit assigns, digit alone recalls.
      const digit = Number(e.key);
      if (Number.isInteger(digit) && digit >= 1 && digit <= 9) {
        if (e.ctrlKey || e.metaKey) {
          this.sim.issue({ type: 'setControlGroup', unitIds: [...this.selectedUnits], group: digit });
          e.preventDefault();
        } else if (e.altKey) {
          this.recallGroup(digit);
        }
      }
      if (e.key === 'a' || e.key === 'A') this.pendingAttackMove = true;
      if (e.key === 's' || e.key === 'S') {
        this.sim.issue({ type: 'orderStop', unitIds: [...this.selectedUnits] });
      }
      if (e.key === 'p' || e.key === 'P') this.pendingPatrol = true;
      if (e.key === 'z' || e.key === 'Z') this.cycleStance();
    });
    window.addEventListener('keyup', (e) => {
      if (e.key === 'Shift') this.shiftHeld = false;
    });
  }

  private pendingAttackMove = false;
  private pendingPatrol = false;

  private recallGroup(group: number): void {
    this.selectedUnits.clear();
    for (const unit of this.sim.units.values()) {
      if (unit.faction === 0 && unit.group === group) this.selectedUnits.add(unit.id);
    }
    if (this.selectedUnits.size > 0) this.setSelection({ kind: 'units' });
  }

  private cycleStance(): void {
    if (this.selectedUnits.size === 0) return;
    const first = this.sim.units.get([...this.selectedUnits][0]);
    const order: Stance[] = ['aggressive', 'defensive', 'standGround'];
    const next = order[(order.indexOf(first?.stance ?? 'aggressive') + 1) % order.length];
    this.sim.issue({ type: 'setStance', unitIds: [...this.selectedUnits], stance: next });
  }

  private onLeftDown(e: PointerEvent): void {
    const tile = this.tileAtScreen(e.clientX, e.clientY);
    switch (this.mode.kind) {
      case 'select': {
        // Begin a drag box; a click without drag falls through to a
        // single pick on release.
        this.boxStartScreen = { x: e.clientX, y: e.clientY };
        this.boxNowScreen = { x: e.clientX, y: e.clientY };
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
      case 'road':
      case 'wall':
      case 'crenellate':
      case 'demolishWall':
      case 'moat':
      case 'trap': {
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
    if (isPaintMode(this.mode) && this.roadTiles.length > 0) {
      const tiles = this.roadTiles;
      switch (this.mode.kind) {
        case 'road':
          this.sim.issue({ type: 'paintRoad', kind: this.mode.road, tiles });
          break;
        case 'wall':
          this.sim.issue({ type: 'buildWalls', kind: this.mode.wall, tiles });
          break;
        case 'crenellate':
          this.sim.issue({ type: 'crenellate', tiles });
          break;
        case 'demolishWall':
          this.sim.issue({ type: 'demolishWalls', tiles });
          break;
        case 'moat':
          this.sim.issue({ type: 'designateMoat', tiles });
          break;
        case 'trap':
          this.sim.issue({ type: 'placeTrap', kind: this.mode.trap, tiles });
          break;
      }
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
    } else if (this.boxStartScreen && this.boxNowScreen) {
      const dragged = Math.hypot(this.boxNowScreen.x - this.boxStartScreen.x, this.boxNowScreen.y - this.boxStartScreen.y);
      if (dragged > 6) this.boxSelect();
      else this.selectAt(this.tileAtScreen(this.boxNowScreen.x, this.boxNowScreen.y));
      this.boxStartScreen = null;
      this.boxNowScreen = null;
      this.selectionBox = null;
    } else {
      this.dragStart = null;
    }
  }

  /** Selects every friendly soldier inside the drag box. */
  private boxSelect(): void {
    const box = this.selectionBox;
    if (!box) return;
    if (!this.shiftHeld) this.selectedUnits.clear();
    const topLeft = this.tileAtScreenExact(box.x, box.y);
    const bottomRight = this.tileAtScreenExact(box.x + box.w, box.y + box.h);
    const topRight = this.tileAtScreenExact(box.x + box.w, box.y);
    const bottomLeft = this.tileAtScreenExact(box.x, box.y + box.h);
    const minX = Math.min(topLeft.x, bottomRight.x, topRight.x, bottomLeft.x);
    const maxX = Math.max(topLeft.x, bottomRight.x, topRight.x, bottomLeft.x);
    const minY = Math.min(topLeft.y, bottomRight.y, topRight.y, bottomLeft.y);
    const maxY = Math.max(topLeft.y, bottomRight.y, topRight.y, bottomLeft.y);
    for (const unit of this.sim.units.values()) {
      if (unit.faction !== 0) continue;
      if (unit.x >= minX && unit.x <= maxX && unit.y >= minY && unit.y <= maxY) this.selectedUnits.add(unit.id);
    }
    this.setSelection(this.selectedUnits.size > 0 ? { kind: 'units' } : null);
  }

  private tileAtScreenExact(sx: number, sy: number): { x: number; y: number } {
    const world = this.camera.screenToWorld(sx, sy);
    return screenToTile(world.x, world.y);
  }

  private onRightClick(e: MouseEvent): void {
    if (this.mode.kind !== 'select') {
      this.setMode({ kind: 'select' });
      return;
    }
    // With soldiers selected, right click issues the context order.
    if (this.selectedUnits.size > 0) {
      const tile = this.tileAtScreen(e.clientX, e.clientY);
      const ids = [...this.selectedUnits];
      const enemy = this.enemyAt(tile);
      if (enemy) {
        this.sim.issue({ type: 'orderAttack', unitIds: ids, targetId: enemy.id });
      } else if (this.pendingPatrol) {
        this.sim.issue({ type: 'orderPatrol', unitIds: ids, x: tile.x, y: tile.y });
        this.pendingPatrol = false;
      } else {
        this.sim.issue({ type: 'orderMove', unitIds: ids, x: tile.x, y: tile.y, attackMove: this.pendingAttackMove });
        this.pendingAttackMove = false;
      }
      return;
    }
    this.setSelection(null);
  }

  private enemyAt(tile: { x: number; y: number }): { id: number } | null {
    let best: { id: number } | null = null;
    let bestDist = 1.4;
    for (const unit of this.sim.units.values()) {
      if (unit.faction === 0) continue;
      const d = Math.hypot(unit.x - tile.x, unit.y - tile.y);
      if (d < bestDist) {
        bestDist = d;
        best = unit;
      }
    }
    return best;
  }

  private selectAt(tile: { x: number; y: number }): void {
    // Soldiers take priority; a click on one selects just that soldier.
    let bestUnit: { id: number } | null = null;
    let bestUnitDist = 1.2;
    for (const unit of this.sim.units.values()) {
      if (unit.faction !== 0) continue;
      const d = Math.hypot(unit.x - tile.x, unit.y - tile.y);
      if (d < bestUnitDist) {
        bestUnitDist = d;
        bestUnit = unit;
      }
    }
    if (bestUnit) {
      if (!this.shiftHeld) this.selectedUnits.clear();
      this.selectedUnits.add(bestUnit.id);
      this.setSelection({ kind: 'units' });
      return;
    }
    this.selectedUnits.clear();

    // Villagers next (they are small); then buildings under the cursor.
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
      case 'road':
      case 'wall':
      case 'crenellate':
      case 'demolishWall':
      case 'moat':
      case 'trap': {
        const ok = (x: number, y: number) => this.paintValid(x, y);
        for (const t of this.roadTiles) drawRect(g, t.x, t.y, 1, 1, ok(t.x, t.y));
        if (!this.dragStart) drawRect(g, this.hoverTile.x, this.hoverTile.y, 1, 1, ok(this.hoverTile.x, this.hoverTile.y));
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

  /** Whether the current paint mode may act on a tile. */
  private paintValid(x: number, y: number): boolean {
    if (!this.sim.world.inBounds(x, y)) return false;
    const i = this.sim.world.idx(x, y);
    switch (this.mode.kind) {
      case 'road':
        return this.sim.canPaintRoad(x, y);
      case 'wall':
        return this.sim.canBuildWallAt(x, y, this.mode.wall);
      case 'crenellate': {
        const wall = this.sim.world.walls[i];
        return (wall === WallKind.Stone || wall === WallKind.HighStone) && this.sim.world.crenellated[i] === 0;
      }
      case 'demolishWall':
        return this.sim.world.walls[i] !== WallKind.None;
      case 'moat':
        return this.sim.world.moat[i] === MoatState.None && this.sim.world.isBuildable(x, y);
      case 'trap':
        return (
          this.sim.world.traps[i] === TrapKind.None &&
          this.sim.world.walls[i] === WallKind.None &&
          this.sim.world.occupancy[i] === 0 &&
          this.sim.world.isWalkable(x, y)
        );
      default:
        return false;
    }
  }

  /** Live cost readout for the current paint drag, or null. */
  paintCost(): { qty: number; label: string } | null {
    const mode = this.mode;
    const count = this.roadTiles.filter((t) => this.paintValid(t.x, t.y)).length;
    if (count === 0) return null;
    switch (mode.kind) {
      case 'road':
        return mode.road === RoadKind.Cobbled ? { qty: count, label: 'stone' } : { qty: 0, label: 'free' };
      case 'wall': {
        const def = WALL_DATA[mode.wall];
        if (!def) return null;
        return { qty: count * def.cost.qty, label: def.cost.good === Good.Timber ? 'timber' : 'stone' };
      }
      case 'crenellate':
        return { qty: count * CRENELLATION_COST, label: 'stone' };
      case 'trap':
        return mode.trap === TrapKind.KillingPit
          ? { qty: count * PIT_COST_TIMBER, label: 'timber' }
          : { qty: count * PITCH_DITCH_COST_PITCH, label: 'pitch' };
      case 'moat':
        return { qty: count, label: 'tiles to dig' };
      default:
        return null;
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
