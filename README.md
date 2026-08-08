# Crownhold

A single-player medieval real-time strategy game fusing free-form castle warfare with deep settlement simulation. Draw burgage plots along your roads, rotate your fields through the seasons, keep your families fed and warm, then raise walls and armies when the rival lords come calling.

Built with TypeScript, Vite and PixiJS v8. The simulation is deterministic, fixed-timestep (20 ticks per second) and runs headless in Node for testing.

## Getting started

```bash
npm install
npm run dev      # start the dev server, open the printed URL in Chrome or Edge
npm test         # run the headless simulation tests
npm run build    # type-check and produce a production build
```

URL parameters for quick testing until the skirmish setup screen lands: `?seed=myseed&template=riverValley&size=200`. Templates: `riverValley`, `forestClearing`, `highlandPass`, `marshFringe`. Sizes: 160, 200, 240.

## Controls (current)

| Input | Action |
| --- | --- |
| Arrow keys / mouse at screen edge | Scroll the camera |
| Middle mouse drag | Pan the camera |
| Mouse wheel | Zoom (three steps) |
| Left click | Select a building or villager; confirm placement |
| Left drag | Paint roads; drag out a burgage plot |
| Right click / Escape | Cancel placement mode; clear selection |
| Space | Pause / resume |
| 1, 2, 3 | Game speed 1x, 2x, 5x |
| Q, W, E, R, T | Build menu categories (Ground, Food, Industry, Town, Castle) |
| Left drag on soldiers | Box-select your troops |
| Right click (troops selected) | Move, or attack the unit under the cursor |
| A then right click | Attack-move |
| P then right click | Patrol between here and there |
| S | Halt the selected troops |
| Z | Cycle stance (aggressive, defensive, stand ground) |
| Ctrl+1..9 / Alt+1..9 | Assign / recall a control group |
| O | Cycle fertility overlays (grain, vegetable, flax) |
| C | Cycle coverage overlays (market, well, faith, tavern) |

The build menu sits bottom centre with five categories: **Ground** (roads, cobbles, burgage plots, fields, storage), **Food** (farmhouse, mill, bakery, forager, fisher, hunter, pigsty, dairy, pasture, hitching post), **Industry** (woodcutter, quarry, mines, pitch rig, sawpit, splitting block, kiln, tannery, weaver, tailor, cobbler, malthouse, brewery), **Town** (tavern, well, chapel, church, market square, trading post) and **Castle** (walls, stairs, gates, crenellations, moats, traps, towers, gatehouses, braziers).

The **Host** panel also runs the siege works: engineers, laddermen and tunnellers, and the five engines (battering ram, catapult, trebuchet, siege tower, portable mantlet) built at a siege workshop for purse gold and planks. There are five ways through a wall: rams at the gate, stone-throwers at the wall face, tunnellers underneath, ladders and siege towers over the top, and assassins prising a gatehouse open. The defender answers with crenellations, boiling oil rendered from pitch at the smelter, and pitch ditches lit from a brazier.

Click **Host** in the top bar for recruitment: the barracks trains regulars for purse gold plus armoury equipment, the mercenary post hires sellswords for gold and an ongoing wage, and the levy musters villagers straight out of the workforce.

Production and processing buildings need a family assigned from their panel. Click the approval figure for the settlement breakdown and tax sliders, the settlement name for the development tree, and the ledgers for the trade route manager. Add `&demo=1` to the URL for a scripted village with a castle.

## Project layout

| Path | Contents |
| --- | --- |
| `src/sim` | Pure simulation logic; no rendering imports, runs headless |
| `src/render` | PixiJS renderer: camera, terrain, palettes |
| `src/ui` | DOM-based panels and the top bar |
| `src/data` | All tunable values: stats, costs, palettes, map templates |
| `src/ai` | AI lords (from milestone M8) |
| `tools` | Build-time tooling: sprite pipeline, balance harness |
| `tests` | Vitest suites, including the determinism replay test |

## Rival lords

Six AI lords contest the region, each an original character with their own town, castle, army and manner: the Jackal (early arson and cheap swarms), the Hermit (layered walls and crossbows), the Marshal (textbook combined arms), the Merchant (a wealthy town and a bought army), the Falconer (horse archers and raids), and the Butcher (heavy industry, rams and trebuchets). Each has a difficulty (Easy to Very Hard, which scales decision speed, micro quality and a visible income handicap) and a behaviour (Defensive, Balanced, Aggressive).

Until the skirmish setup screen lands, add rivals with a URL parameter:

```
?seed=war&lords=jackal:hard:aggressive,marshal,hermit:normal:defensive
```

Difficulty and behaviour are optional. A lord is eliminated when their Lord unit dies, and the last lord standing wins.

## Design documents

- `DECISIONS.md` records design and technical decisions with rationale.
- `PLAYTEST.md` records findings from milestone playtests.
- `BALANCE.md` is generated by the balance harness: `npx vite-node tools/balance/run.ts [seeds]`. Re-run it after any change to unit or combat data and commit the regenerated file alongside. `tools/balance/claims.ts` gives fast feedback on just the counter-web claims while tuning.
