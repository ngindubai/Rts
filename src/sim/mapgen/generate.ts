import { Rng } from '../rng';
import { World } from '../world';
import { Deposit, Terrain } from '../terrain';
import { fbm } from './noise';
import { MAP_TEMPLATES, MapTemplateDef } from '../../data/mapTemplates';
import { MAPGEN_MAX_ATTEMPTS } from '../../data/config';
import { DEPOSIT_TILE_AMOUNT } from '../../data/economyData';
import { TERRAIN_DATA } from '../../data/terrainData';

export interface MapGenResult {
  world: World;
  /** Suggested player start, centre of the best buildable area. */
  startX: number;
  startY: number;
  /** How many attempts the fair-start validation took. */
  attempts: number;
}

interface Fields {
  elevation: Float32Array;
  moisture: Float32Array;
  forest: Float32Array;
}

/**
 * Generates a world for a template and seed, retrying with derived
 * seeds until the fair-start validation passes. After the retry budget
 * is spent, missing resources are force-placed near the start so a
 * playable map is always returned.
 */
export function generateMap(seed: number | string, templateId: string, size: number): MapGenResult {
  const template = MAP_TEMPLATES[templateId];
  if (!template) throw new Error(`Unknown map template: ${templateId}`);
  const baseRng = new Rng(seed);

  let world = new World(size, size);
  let start = { x: size >> 1, y: size >> 1 };
  let attempts = 0;
  for (attempts = 1; attempts <= MAPGEN_MAX_ATTEMPTS; attempts++) {
    const rng = baseRng.child(`mapgen-${templateId}-${attempts}`);
    world = new World(size, size);
    buildTerrain(world, template, rng);
    start = findStartLocation(world);
    if (validate(world, start.x, start.y)) {
      world.computeTerrainComponents();
      return { world, startX: start.x, startY: start.y, attempts };
    }
  }

  // Retry budget spent: keep the last map and force-place what is missing.
  forcePlaceMissing(world, start.x, start.y, baseRng.child('force-place'));
  world.computeTerrainComponents();
  return { world, startX: start.x, startY: start.y, attempts: MAPGEN_MAX_ATTEMPTS };
}

function buildTerrain(world: World, t: MapTemplateDef, rng: Rng): void {
  const { width: w, height: h } = world;
  const fields = buildFields(world, t, rng);
  classifyBase(world, t, fields);
  carveWater(world, t, rng);
  spreadMarsh(world, t, fields);
  plantForest(world, t, fields);
  placeBerries(world, rng);
  placeHuntingGrounds(world, rng);
  placeDeposits(world, t, rng);
  computeFertility(world, t, fields);

  // Keep a one-tile land border so pathing never falls off the map edge.
  for (let x = 0; x < w; x++) {
    hardenBorderTile(world, x, 0);
    hardenBorderTile(world, x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    hardenBorderTile(world, 0, y);
    hardenBorderTile(world, w - 1, y);
  }
}

function hardenBorderTile(world: World, x: number, y: number): void {
  const i = world.idx(x, y);
  const terr = world.terrain[i] as Terrain;
  if (terr === Terrain.Water || terr === Terrain.Rock) {
    world.terrain[i] = Terrain.DryEarth;
    world.trees[i] = 0;
  }
}

function buildFields(world: World, t: MapTemplateDef, rng: Rng): Fields {
  const { width: w, height: h } = world;
  const n = w * h;
  const elevation = new Float32Array(n);
  const moisture = new Float32Array(n);
  const forest = new Float32Array(n);
  const seedE = rng.int(0x7fffffff);
  const seedM = rng.int(0x7fffffff);
  const seedF = rng.int(0x7fffffff);
  const passY = h * rng.float(0.35, 0.65);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      let e = fbm(x, y, seedE, 64, 4);
      if (t.ridges) {
        // Twin ridges north and south of a winding pass.
        const wobble = (fbm(x, 0, seedE + 7, 48, 2) - 0.5) * h * 0.22;
        const d = Math.abs(y - (passY + wobble));
        const ridge = Math.max(0, 1 - d / (h * 0.34));
        e += ridge * ridge * 0.5;
        const passHalf = h * 0.09;
        if (d < passHalf) e -= (1 - d / passHalf) * 0.45;
      }
      elevation[i] = e;
      moisture[i] = fbm(x, y, seedM, 48, 4);
      forest[i] = fbm(x, y, seedF, 26, 4);
    }
  }
  return { elevation, moisture, forest };
}

function classifyBase(world: World, t: MapTemplateDef, f: Fields): void {
  const n = world.width * world.height;
  for (let i = 0; i < n; i++) {
    if (f.elevation[i] > t.rockThreshold) {
      world.terrain[i] = Terrain.Rock;
    } else if (f.moisture[i] < t.drynessThreshold) {
      world.terrain[i] = Terrain.DryEarth;
    } else if (f.moisture[i] > 0.62) {
      world.terrain[i] = Terrain.Meadow;
    } else {
      world.terrain[i] = Terrain.Grass;
    }
  }
}

function carveWater(world: World, t: MapTemplateDef, rng: Rng): void {
  const { width: w, height: h } = world;
  switch (t.water) {
    case 'river':
      carveRiver(world, rng, 2 + rng.int(2), t.fordSpacing);
      break;
    case 'stream':
      carveRiver(world, rng, 1, t.fordSpacing);
      break;
    case 'pond': {
      const ponds = 2;
      for (let p = 0; p < ponds; p++) {
        const cx = w * rng.float(0.25, 0.75);
        const cy = h * rng.float(0.25, 0.75);
        const rx = rng.float(5, 9);
        const ry = rng.float(4, 7);
        fillEllipse(world, cx, cy, rx, ry, Terrain.Water);
      }
      break;
    }
    case 'edge': {
      // Water band along the eastern edge, depth varying with noise.
      const seed = rng.int(0x7fffffff);
      for (let y = 0; y < h; y++) {
        const depth = 6 + Math.floor(fbm(0, y, seed, 24, 3) * 14);
        for (let x = w - depth; x < w; x++) {
          world.terrain[world.idx(x, y)] = Terrain.Water;
        }
      }
      break;
    }
  }
}

function carveRiver(world: World, rng: Rng, halfWidth: number, fordSpacing: number): void {
  const { width: w, height: h } = world;
  const seed = rng.int(0x7fffffff);
  const baseY = h * rng.float(0.35, 0.65);
  const amp = h * 0.18;
  let distSinceFord = fordSpacing > 0 ? rng.int(fordSpacing) : 0;
  for (let x = 0; x < w; x++) {
    const cy = Math.round(baseY + (fbm(x, 0, seed, 60, 3) - 0.5) * 2 * amp);
    const isFord = fordSpacing > 0 && distSinceFord >= fordSpacing;
    for (let dy = -halfWidth; dy <= halfWidth; dy++) {
      const y = cy + dy;
      if (!world.inBounds(x, y)) continue;
      world.terrain[world.idx(x, y)] = isFord ? Terrain.Ford : Terrain.Water;
    }
    if (isFord) {
      // Fords are two tiles wide along the flow.
      if (distSinceFord >= fordSpacing + 1) distSinceFord = 0;
      else distSinceFord++;
    } else {
      distSinceFord++;
    }
  }
}

function fillEllipse(world: World, cx: number, cy: number, rx: number, ry: number, terr: Terrain): void {
  for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
    for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
      if (!world.inBounds(x, y)) continue;
      const dx = (x - cx) / rx;
      const dy = (y - cy) / ry;
      if (dx * dx + dy * dy <= 1) world.terrain[world.idx(x, y)] = terr;
    }
  }
}

function spreadMarsh(world: World, t: MapTemplateDef, f: Fields): void {
  if (t.marshReach <= 0) return;
  const dist = distanceToWater(world, t.marshReach);
  const n = world.width * world.height;
  for (let i = 0; i < n; i++) {
    const terr = world.terrain[i] as Terrain;
    if (terr === Terrain.Water || terr === Terrain.Ford || terr === Terrain.Rock) continue;
    if (dist[i] <= t.marshReach && f.moisture[i] > 0.45) {
      world.terrain[i] = Terrain.Marsh;
    }
  }
}

/** Breadth-first distance (in tiles, 4-way) from any water tile, capped. */
function distanceToWater(world: World, cap: number): Uint16Array {
  const { width: w, height: h } = world;
  const dist = new Uint16Array(w * h).fill(0xffff);
  const queue: number[] = [];
  for (let i = 0; i < w * h; i++) {
    if (world.terrain[i] === Terrain.Water || world.terrain[i] === Terrain.Ford) {
      dist[i] = 0;
      queue.push(i);
    }
  }
  let head = 0;
  while (head < queue.length) {
    const i = queue[head++];
    const d = dist[i];
    if (d >= cap) continue;
    const x = i % w;
    const y = (i / w) | 0;
    const neighbours = [
      x > 0 ? i - 1 : -1,
      x < w - 1 ? i + 1 : -1,
      y > 0 ? i - w : -1,
      y < h - 1 ? i + w : -1,
    ];
    for (const j of neighbours) {
      if (j >= 0 && dist[j] > d + 1) {
        dist[j] = d + 1;
        queue.push(j);
      }
    }
  }
  return dist;
}

function plantForest(world: World, t: MapTemplateDef, f: Fields): void {
  const { width: w, height: h } = world;
  const cx = w / 2;
  const cy = h / 2;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const terr = world.terrain[i] as Terrain;
      if (terr !== Terrain.Grass && terr !== Terrain.Meadow && terr !== Terrain.DryEarth) continue;
      if (t.clearingRadius > 0) {
        const dx = x - cx;
        const dy = y - cy;
        if (dx * dx + dy * dy < t.clearingRadius * t.clearingRadius) continue;
      }
      if (f.forest[i] > t.forestThreshold) {
        world.terrain[i] = Terrain.Forest;
        // Denser noise means a denser stand.
        world.trees[i] = 60 + Math.min(40, Math.floor((f.forest[i] - t.forestThreshold) * 400));
      }
    }
  }
}

function placeBerries(world: World, rng: Rng): void {
  placeClusters(world, rng, 4 + rng.int(3), 4, 7, (terr) => terr === Terrain.Grass || terr === Terrain.Meadow, (i) => {
    world.terrain[i] = Terrain.BerryThicket;
  }, (x, y) => nearTerrain(world, x, y, 4, Terrain.Forest));
}

function placeHuntingGrounds(world: World, rng: Rng): void {
  placeClusters(world, rng, 2 + rng.int(2), 8, 14, (terr) => terr === Terrain.Forest, (i) => {
    world.terrain[i] = Terrain.HuntingGround;
    world.trees[i] = 0;
  });
}

function placeDeposits(world: World, t: MapTemplateDef, rng: Rng): void {
  const scale = (world.width * world.height) / (200 * 200);
  const counts: Array<[Deposit, number]> = [
    [Deposit.Stone, Math.max(2, Math.round(t.stoneClusters * scale))],
    [Deposit.Iron, Math.max(2, Math.round(t.ironClusters * scale))],
    [Deposit.Gold, Math.max(1, Math.round(t.goldClusters * scale))],
  ];
  for (const [deposit, count] of counts) {
    placeClusters(
      world,
      rng,
      count,
      5,
      10,
      (terr) => terr === Terrain.Grass || terr === Terrain.Meadow || terr === Terrain.DryEarth,
      (i) => {
        world.terrain[i] = Terrain.DryEarth;
        world.deposit[i] = deposit;
        world.depositAmount[i] = DEPOSIT_TILE_AMOUNT;
        world.trees[i] = 0;
      },
      // Prefer sites near rock so mining districts cluster naturally.
      deposit === Deposit.Stone ? undefined : (x, y) => nearTerrain(world, x, y, 8, Terrain.Rock),
    );
  }
}

/**
 * Drops `count` roughly blob-shaped clusters. Each cluster picks a
 * random qualifying centre (biased by `prefer` when given, falling back
 * to any qualifying tile) and paints a random walk around it.
 */
function placeClusters(
  world: World,
  rng: Rng,
  count: number,
  minTiles: number,
  maxTiles: number,
  qualifies: (terr: Terrain) => boolean,
  paint: (idx: number) => void,
  prefer?: (x: number, y: number) => boolean,
): void {
  const { width: w, height: h } = world;
  for (let c = 0; c < count; c++) {
    let cx = -1;
    let cy = -1;
    for (let tries = 0; tries < 200; tries++) {
      const x = rng.range(2, w - 3);
      const y = rng.range(2, h - 3);
      if (!qualifies(world.terrainAt(x, y))) continue;
      if (prefer && tries < 120 && !prefer(x, y)) continue;
      cx = x;
      cy = y;
      break;
    }
    if (cx < 0) continue;
    const target = rng.range(minTiles, maxTiles);
    let x = cx;
    let y = cy;
    let painted = 0;
    for (let step = 0; step < target * 4 && painted < target; step++) {
      if (world.inBounds(x, y) && qualifies(world.terrainAt(x, y))) {
        paint(world.idx(x, y));
        painted++;
      }
      x += rng.range(-1, 1);
      y += rng.range(-1, 1);
      x = Math.max(1, Math.min(w - 2, x));
      y = Math.max(1, Math.min(h - 2, y));
    }
  }
}

function nearTerrain(world: World, x: number, y: number, radius: number, terr: Terrain): boolean {
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const nx = x + dx;
      const ny = y + dy;
      if (world.inBounds(nx, ny) && world.terrainAt(nx, ny) === terr) return true;
    }
  }
  return false;
}

function computeFertility(world: World, t: MapTemplateDef, f: Fields): void {
  const { width: w, height: h } = world;
  const riverDist = distanceToWater(world, 12);
  const seeds = [11, 23, 37];
  const layers = [world.fertilityGrain, world.fertilityVegetable, world.fertilityFlax];
  // How strongly each crop cares about moisture (flax loves damp ground).
  const moistureWeight = [0.25, 0.3, 0.45];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const terr = world.terrain[i] as Terrain;
      const barren = terr === Terrain.Water || terr === Terrain.Rock || terr === Terrain.Ford;
      const riverBoost = riverDist[i] <= 12 ? 0.22 * (1 - riverDist[i] / 12) : 0;
      for (let c = 0; c < 3; c++) {
        if (barren) {
          layers[c][i] = 0;
          continue;
        }
        const noise = fbm(x, y, seeds[c] * 7919, 70, 3);
        let v = noise * (1 - moistureWeight[c]) + f.moisture[i] * moistureWeight[c];
        v += riverBoost + t.fertilityBias;
        if (terr === Terrain.Marsh) v *= 0.5;
        if (terr === Terrain.DryEarth) v *= 0.75;
        layers[c][i] = Math.max(0, Math.min(1, v));
      }
    }
  }
}

/**
 * Finds the centre of the most buildable, fertile 17x17 window.
 * Central windows are strongly preferred so starts do not hug the map
 * edge whenever open land happens to lie there.
 */
function findStartLocation(world: World): { x: number; y: number } {
  const { width: w, height: h } = world;
  const half = 8;
  const maxDist = Math.hypot(w / 2, h / 2);
  let bestScore = -1;
  let best = { x: w >> 1, y: h >> 1 };
  for (let cy = half + 2; cy < h - half - 2; cy += 4) {
    for (let cx = half + 2; cx < w - half - 2; cx += 4) {
      let score = 0;
      for (let y = cy - half; y <= cy + half; y += 2) {
        for (let x = cx - half; x <= cx + half; x += 2) {
          if (world.isBuildable(x, y)) {
            score += 1 + world.fertilityGrain[world.idx(x, y)];
          }
        }
      }
      const centrality = 1 - (0.55 * Math.hypot(cx - w / 2, cy - h / 2)) / maxDist;
      score *= centrality;
      if (score > bestScore) {
        bestScore = score;
        best = { x: cx, y: cy };
      }
    }
  }
  return best;
}

interface Validation {
  ok: boolean;
  reachStone: boolean;
  reachIron: boolean;
  reachGold: boolean;
  reachWater: boolean;
  reachForest: boolean;
  fertileZone: boolean;
  buildableFraction: number;
}

function validate(world: World, startX: number, startY: number): boolean {
  return inspect(world, startX, startY).ok;
}

/** Fair-start inspection, exported for tests. */
export function inspect(world: World, startX: number, startY: number): Validation {
  const { width: w, height: h } = world;
  const area = w * h;
  const visited = floodWalkable(world, startX, startY);

  let buildable = 0;
  let reachStone = false;
  let reachIron = false;
  let reachGold = false;
  let reachWater = false;
  let reachForest = false;
  for (let i = 0; i < area; i++) {
    if (world.isBuildable(i % w, (i / w) | 0)) buildable++;
    if (!visited[i]) continue;
    const terr = world.terrain[i] as Terrain;
    const dep = world.deposit[i] as Deposit;
    if (dep === Deposit.Stone) reachStone = true;
    else if (dep === Deposit.Iron) reachIron = true;
    else if (dep === Deposit.Gold) reachGold = true;
    if (terr === Terrain.Forest) reachForest = true;
    if (!reachWater) {
      const x = i % w;
      const y = (i / w) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = x + dx;
        const ny = y + dy;
        if (world.inBounds(nx, ny)) {
          const nt = world.terrainAt(nx, ny);
          if (nt === Terrain.Water || nt === Terrain.Ford) {
            reachWater = true;
            break;
          }
        }
      }
    }
  }

  const buildableFraction = buildable / area;
  const fertileZone = hasFertileZone(world);
  const ok =
    buildableFraction >= 0.22 &&
    reachStone &&
    reachIron &&
    reachGold &&
    reachWater &&
    reachForest &&
    fertileZone;
  return { ok, reachStone, reachIron, reachGold, reachWater, reachForest, fertileZone, buildableFraction };
}

/** True when some 9x9 window averages at least 0.55 grain fertility. */
function hasFertileZone(world: World): boolean {
  const { width: w, height: h } = world;
  const half = 4;
  for (let cy = half; cy < h - half; cy += 3) {
    for (let cx = half; cx < w - half; cx += 3) {
      let sum = 0;
      let count = 0;
      for (let y = cy - half; y <= cy + half; y++) {
        for (let x = cx - half; x <= cx + half; x++) {
          sum += world.fertilityGrain[world.idx(x, y)];
          count++;
        }
      }
      if (sum / count >= 0.55) return true;
    }
  }
  return false;
}

function floodWalkable(world: World, sx: number, sy: number): Uint8Array {
  const { width: w, height: h } = world;
  const visited = new Uint8Array(w * h);
  // Start from the nearest walkable tile to the requested start.
  let startIdx = -1;
  outer: for (let r = 0; r < Math.max(w, h); r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const x = sx + dx;
        const y = sy + dy;
        if (world.inBounds(x, y) && world.isWalkable(x, y)) {
          startIdx = world.idx(x, y);
          break outer;
        }
      }
    }
  }
  if (startIdx < 0) return visited;
  const queue = [startIdx];
  visited[startIdx] = 1;
  let head = 0;
  while (head < queue.length) {
    const i = queue[head++];
    const x = i % w;
    const y = (i / w) | 0;
    const neighbours = [
      x > 0 ? i - 1 : -1,
      x < w - 1 ? i + 1 : -1,
      y > 0 ? i - w : -1,
      y < h - 1 ? i + w : -1,
    ];
    for (const j of neighbours) {
      if (j >= 0 && !visited[j] && TERRAIN_DATA[world.terrain[j] as Terrain].walkable) {
        visited[j] = 1;
        queue.push(j);
      }
    }
  }
  return visited;
}

/** Guarantees minimum resources after the retry budget is exhausted. */
function forcePlaceMissing(world: World, startX: number, startY: number, rng: Rng): void {
  const result = inspect(world, startX, startY);
  const missing: Deposit[] = [];
  if (!result.reachStone) missing.push(Deposit.Stone);
  if (!result.reachIron) missing.push(Deposit.Iron);
  if (!result.reachGold) missing.push(Deposit.Gold);
  for (const deposit of missing) {
    // A small cluster on buildable land within easy reach of the start.
    for (let tries = 0; tries < 400; tries++) {
      const angle = rng.float(0, Math.PI * 2);
      const dist = rng.float(12, 28);
      const x = Math.round(startX + Math.cos(angle) * dist);
      const y = Math.round(startY + Math.sin(angle) * dist);
      if (!world.inBounds(x, y) || !world.isBuildable(x, y)) continue;
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 3; dx++) {
          if (!world.inBounds(x + dx, y + dy)) continue;
          const i = world.idx(x + dx, y + dy);
          world.terrain[i] = Terrain.DryEarth;
          world.deposit[i] = deposit;
          world.depositAmount[i] = DEPOSIT_TILE_AMOUNT;
          world.trees[i] = 0;
        }
      }
      break;
    }
  }
}
