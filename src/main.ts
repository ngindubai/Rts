import { Application, Container } from 'pixi.js';
import { Simulation } from './sim/simulation';
import { Season } from './sim/calendar';
import { GAME_SPEEDS, TICK_MS, DEFAULT_MAP_SIZE, SUPPORTED_MAP_SIZES } from './data/config';
import { DEFAULT_TEMPLATE, MAP_TEMPLATES } from './data/mapTemplates';
import { Camera } from './render/camera';
import { OVERLAY_MODES, TerrainRenderer } from './render/terrainRenderer';
import { EntityRenderer } from './render/entityRenderer';
import { CoverageRenderer, COVERAGE_MODES } from './render/coverageRenderer';
import { CastleRenderer } from './render/castleRenderer';
import { TopBar } from './ui/topbar';
import { BuildMenu } from './ui/buildMenu';
import { SelectionPanel } from './ui/selectionPanel';
import { Panels } from './ui/panels';
import { TradePanel } from './ui/tradePanel';
import { TauntBar } from './ui/tauntBar';
import { ArmyPanel } from './ui/armyPanel';
import { UnitRenderer } from './render/unitRenderer';
import { InputController } from './ui/inputController';
import { tileToScreen } from './render/iso';
import { startDemo } from './demo';
import { BEHAVIOURS, Behaviour, DIFFICULTIES, Difficulty, PERSONALITIES } from './data/aiData';

async function boot(): Promise<void> {
  // Quick URL parameters for testing until the skirmish setup screen
  // lands in M9: ?seed=...&template=...&size=...&demo=1
  const params = new URLSearchParams(window.location.search);
  const seed = params.get('seed') ?? 'crownhold';
  const templateId = params.get('template') && MAP_TEMPLATES[params.get('template')!] ? params.get('template')! : DEFAULT_TEMPLATE;
  const sizeParam = Number(params.get('size'));
  const mapSize = (SUPPORTED_MAP_SIZES as readonly number[]).includes(sizeParam) ? sizeParam : DEFAULT_MAP_SIZE;

  const sim = new Simulation({ seed, templateId, mapSize, startSeason: Season.Spring });
  sim.spawnPlayerLord();

  // Rival lords, until the skirmish setup screen lands in M9:
  // ?lords=jackal:hard:aggressive,marshal  (difficulty and behaviour
  // are optional and default to normal and balanced).
  const lordsParam = params.get('lords');
  if (lordsParam) {
    const setups = lordsParam
      .split(',')
      .map((entry) => entry.split(':'))
      .filter((parts) => PERSONALITIES[parts[0]] !== undefined)
      .map((parts) => ({
        personalityId: parts[0],
        difficulty: (DIFFICULTIES[parts[1] as Difficulty] ? parts[1] : 'normal') as Difficulty,
        behaviour: (BEHAVIOURS[parts[2] as Behaviour] ? parts[2] : 'balanced') as Behaviour,
      }));
    if (setups.length > 0) sim.setupLords(setups);
  }

  const demoDriver = params.get('demo') === '1' ? startDemo(sim) : null;

  const app = new Application();
  await app.init({
    resizeTo: window,
    background: 0x1b1f24,
    antialias: false,
    preference: 'webgl',
  });
  document.getElementById('game')!.appendChild(app.canvas);

  const worldLayer = new Container();
  app.stage.addChild(worldLayer);

  const terrain = new TerrainRenderer(sim.world);
  worldLayer.addChild(terrain.container);

  const castle = new CastleRenderer(sim);
  worldLayer.addChild(castle.container);

  const entities = new EntityRenderer(sim);
  worldLayer.addChild(entities.container);

  const units = new UnitRenderer(sim);
  worldLayer.addChild(units.graphics);

  const coverage = new CoverageRenderer(sim);
  worldLayer.addChild(coverage.graphics);

  const camera = new Camera(worldLayer, app.canvas);
  const startScreen = tileToScreen(sim.startX, sim.startY);
  camera.centreOn(startScreen.x, startScreen.y);

  const input = new InputController(sim, camera, app.canvas);
  worldLayer.addChild(input.preview);

  const panels = new Panels(sim);
  const tradePanel = new TradePanel(sim);
  const tauntBar = new TauntBar(sim);
  const armyPanel = new ArmyPanel(sim, input);
  const closeOthers = () => {
    tradePanel.open = false;
    armyPanel.open = false;
    panels.approvalOpen = false;
    panels.devOpen = false;
  };
  const topBar = new TopBar(
    sim,
    () => {
      const was = panels.approvalOpen;
      closeOthers();
      panels.approvalOpen = !was;
    },
    () => {
      const was = panels.devOpen;
      closeOthers();
      panels.devOpen = !was;
    },
    () => {
      const was = tradePanel.open;
      closeOthers();
      tradePanel.open = !was;
    },
    () => {
      const was = armyPanel.open;
      closeOthers();
      armyPanel.open = !was;
    },
  );
  const buildMenu = new BuildMenu(input);
  const selectionPanel = new SelectionPanel(sim, input);
  selectionPanel.armySummary = () => armyPanel.selectionSummary();
  const selBoxEl = document.getElementById('selbox')!;

  let speedIndex = 1;
  let pausedIndex = 1; // speed to restore when unpausing

  window.addEventListener('keydown', (e) => {
    if (e.key === ' ') {
      if (speedIndex === 0) {
        speedIndex = pausedIndex;
      } else {
        pausedIndex = speedIndex;
        speedIndex = 0;
      }
      e.preventDefault();
    } else if (e.key === '1') {
      speedIndex = 1;
    } else if (e.key === '2') {
      speedIndex = 2;
    } else if (e.key === '3') {
      speedIndex = 3;
    } else if (e.key === 'o' || e.key === 'O') {
      const next = (OVERLAY_MODES.indexOf(terrain.overlay) + 1) % OVERLAY_MODES.length;
      terrain.overlay = OVERLAY_MODES[next];
    } else if (e.key === 'c' || e.key === 'C') {
      const next = (COVERAGE_MODES.indexOf(coverage.mode) + 1) % COVERAGE_MODES.length;
      coverage.mode = COVERAGE_MODES[next];
    }
  });

  // Populate the top bar before the first frame renders.
  topBar.update(sim, sim.calendar, GAME_SPEEDS[speedIndex], terrain.overlay);

  // Fixed-timestep sim loop with capped catch-up so a background tab
  // does not spiral when refocused.
  let accumulator = 0;
  const MAX_CATCH_UP_MS = 250;

  app.ticker.add((ticker) => {
    const speed = GAME_SPEEDS[speedIndex];
    accumulator = Math.min(accumulator + ticker.deltaMS * speed, MAX_CATCH_UP_MS * Math.max(1, speed));
    while (accumulator >= TICK_MS) {
      sim.step();
      accumulator -= TICK_MS;
    }
    demoDriver?.();

    camera.update(ticker.deltaMS / 1000);

    const halfW = window.innerWidth / 2 / camera.zoom;
    const halfH = window.innerHeight / 2 / camera.zoom;
    // Drain the sim's dirty-tile list once and share it with every
    // renderer that draws from tile layers.
    const changed = sim.world.changedTiles;
    castle.markTiles(changed);
    terrain.update(sim.calendar.season, changed, camera.x - halfW, camera.y - halfH, camera.x + halfW, camera.y + halfH);
    changed.length = 0;
    castle.update();

    const alpha = speed === 0 ? 1 : Math.min(1, accumulator / TICK_MS);
    entities.update(alpha);
    units.update(alpha, input.selectedUnits);
    coverage.update();

    const box = input.selectionBox;
    if (box) {
      selBoxEl.style.display = 'block';
      selBoxEl.style.left = `${box.x}px`;
      selBoxEl.style.top = `${box.y}px`;
      selBoxEl.style.width = `${box.w}px`;
      selBoxEl.style.height = `${box.h}px`;
    } else {
      selBoxEl.style.display = 'none';
    }
    input.updatePreview();

    topBar.update(sim, sim.calendar, GAME_SPEEDS[speedIndex], terrain.overlay);
    selectionPanel.update();
    panels.update();
    tradePanel.update();
    tauntBar.update();
    armyPanel.update();
    buildMenu.update();
  });
}

boot();
