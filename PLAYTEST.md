# Playtest log

Findings from the post-milestone playtests, worst three fixed before each milestone commit.

## M0

Playtested via the headless browser harness (`tools/playtest/smoke.mjs`): all four templates loaded with seed `smoke`, overlays cycled, speeds and pause exercised, screenshots reviewed, console watched.

Findings, worst first:

1. **Start locations hugged the map edge.** The best-window search had no centrality bias, so an early-scanned edge window won near-ties on every template (all starts landed on the first scanned row). Fixed: window scores are now weighted by distance from the map centre, and all four templates start in the interior.
2. **Top bar was empty until the first ticker frame.** On a slow first load the page showed a blank calendar. Fixed: the top bar is populated synchronously at boot.
3. **Favicon request 404ed on every load.** Cosmetic console noise. Fixed with an inline SVG data-URI icon.

Noted for later, not fixed now:

- The grain fertility overlay reads as near-uniform green on fertile templates; the gradient should stretch to the map's actual fertility range so differences stay visible. Revisit when fields land in M2.
- Headless software rendering (SwiftShader) samples around 10fps at 1600x900; fine on real GPUs, but worth re-measuring on hardware once units exist. The 800-unit budget test belongs to M6+.
- Berry thicket and hunting ground markers are placeholder shapes until the sprite pipeline (M9 art pass).

## M1

Playtested via the demo scenario (`?demo=1`) in the headless harness: streets and plots laid, camp and quarry raised and staffed, run at 5x for around 100 sim seconds, screenshots reviewed. Also verified: three of five families housed themselves, both production families produced into storage via haulers, and traffic wore visible dirt paths along the walked routes.

Findings, worst first:

1. **Roads drew as disconnected dashes.** Each road tile rendered as a shrunken diamond, so streets read as stepping stones. Fixed: full-tile road fill with brightness jitter; cobbles get stud detailing.
2. **The stockpile read as a black slab.** A flat dark roof told the player nothing. Fixed: open platform with corner posts and visible stacks per stored good, so stock levels read at a glance.
3. **Demo staffing guessed building ids.** The scripted scenario hard-coded ids that shifted whenever a placement was rejected. Fixed: the demo driver observes completed buildings and issues assignment commands with real ids.

Noted for later, not fixed now:

- People overlap on busy tiles; local avoidance is queued behind combat movement work (M6).
- Production buildings idle silently when their deposit or tree supply runs out; needs an advisor toast once those land in M9, and a worker-idle icon sooner.
- The lone production worker walks a long way when camps sit far from the village; ox carts and market porters (M2, M3) will absorb most of this.

## M2

Playtested via the extended demo (`?demo=1`: farm district with farmhouse, granary, hitching post and two fields) plus the headless farming suite covering the full year cycle, threshing, fertility drain and restoration, the bread chain, ox ploughing speed and backyard trickle.

Findings, worst first:

1. **Processing buffers locked up after five hauls.** Buffer pickups from processing buildings decremented the wrong reservation counter, leaking `reservedOut` until the mill and bakery jammed with full buffers. Caught by the bread-chain test; fixed by keying the reservation path on the storage kind.
2. **Demo fields never appeared.** Field spots were validated at tick 0 but issued at tick 16, by which time roads, plots and buildings had claimed the ground and validation rejected them. Fixed: the demo driver places fields after the village footprint settles.
3. **Tests asserting on net stock were flaky by design.** The village eats food as fast as trickle sources produce it, so "stock grew" assertions failed while the sim behaved correctly. Fixed by adding cumulative production statistics and asserting on those.

Noted for later, not fixed now:

- Field work shows no walking between tiles; workers stand at one spot while progress fills. Acceptable at placeholder art level; revisit in the M9 life pass.
- With no consequence for hunger yet, an empty granary reads as a broken system rather than a crisis. M3's approval wiring fixes the read.
- The lone starting stockpile means early cobbling and every haul cross the map centre; a second stockpile placement is a natural early player move worth teaching in the tutorial.

## M3

Playtested via the demo (market, well and splitting block added) and the needs suite (coverage and approval, winter cold deaths, cloth and ale chains, upgrades granted and refused, settlement levels, dev unlocks, emigration).

Findings, worst first:

1. **The emigration system emptied young villages.** With all starting families homeless and unfed, approval opened in the twenties and families left before any economy could form; even the test suite's farms lost their workers. Fixed with a first-season grace period and a three-family floor, logged as a deliberate design decision.
2. **The build menu overflowed the screen.** Twenty-five buttons in one row ran off both edges at 1600px. Fixed with a wrapping, centred menu; proper category tabs are queued for the M5 construction UX pass.
3. **The top bar wrapped badly once approval, settlement and rations joined it.** Fixed with flexible wrapping and tighter spacing.

Noted for later, not fixed now:

- Approval opens harsh (high twenties) before any services exist, which reads as failure. The tutorial should frame the first-year climb; consider a small "new settlement hope" bonus that decays over year one.
- Market larder targets are static; a bigger town will want targets scaling with population.
- Coverage discs draw over buildings; acceptable, but the art pass should draw them under entities.

## M4

Playtested via the demo (trading post added, timber export route opened by the driver) and the trade suite (taxes, tithe, gold to purse, export and import caravans, route costs, bandit raids, purse-priced chapels).

Findings, worst first:

1. **A test measured stock before granting it.** The bandit test read the baseline before the debug goods landed, so it "passed" on noise and then failed once the timing shifted. Fixed by sampling after the command executes; a reminder that every assertion should bracket its own cause.
2. **Trade panel rebuilds while typing.** The rule inputs redraw when any sim value in the panel changes; currently tolerable because rules only re-render on rule changes, but drift updates can still snatch focus. Queued for the M9 UI polish pass with a proper focused-element guard.
3. **Bandits path straight through the village.** Without walls or fear of villagers they stroll to the stockpile. Correct for now (M5 walls and M6 militia are the counters), but the raid needs a minimap alert and an advisor toast when those systems land.

Noted for later, not fixed now:

- Caravans vanish at the map edge rather than at a defined fair road; map templates could mark an exit point for flavour.
- Fear and grief stack invisibly for the player; the approval panel shows them but a raid banner would sell the moment.

## M5

Playtested via the demo, which now raises a crenellated stone circuit with a gatehouse on the main street, corner towers, a moat stretch and a killing pit, plus the castle suite (wall costs, crenellation rules, gate passage both ways, an airtight ring, moat digging, pit kills, refusal without materials).

Findings, worst first:

1. **Towers rendered as flat slabs.** Castle buildings inherited the house height formula, so a round tower stood no taller than a bakery and the circuit read as a fence around sheds. Fixed with per-type tower heights (34 to 64 pixels), battlements around the top and arrow slits down the faces.
2. **Tall buildings drew through each other.** The unsorted building layer let a tower behind a house paint over it. Fixed by depth-sorting building sprites on their footprint's far corner.
3. **The build menu could not hold the castle kit.** Fixed with category tabs (Q W E R T) and a live cost readout for drag-painted works.

Noted for later, not fixed now:

- Demo tower placements silently fail when ground is unsuitable, so the scripted castle sometimes shows two towers instead of three. Player-facing placement shows a red ghost, so this is a demo-script gap, not a UX one.
- Wall segments do not yet join into corner pieces; each tile draws its own block. Fine at this fidelity, worth a connectivity-aware sprite set in the M9 art pass.
- Nothing can breach a wall yet, so a full circuit makes the village invulnerable to bandits. Correct for M5; sieges arrive in M7.

## M6

Playtested via the demo (armoury, barracks and ten recruited soldiers behind the castle circuit) plus the combat suite (15 tests) and the balance harness (13x13 matrix, 40 seeds per cell).

Findings, worst first:

1. **The balance harness measured nothing until its methodology was fixed.** Every cell read 0 or 100 per cent. Three causes, all real: routed units were counted as casualties so a morale wobble read as annihilation; the arena was too small for bows to get more than two volleys; and with no per-run variation a modest edge always compounded into total victory. Fixed all three, then tuned the roster over eight passes until all seven counter-web claims sat in the 65 to 80 per cent band.
2. **Morale could never trigger a rout.** Courage recovery ran before the rout check, so a unit at zero was lifted back above it in the same tick and never broke. Caught by the morale test; fixed by checking the break first.
3. **Full mobilisation was impossible.** The levy took at most one member per household in a single pass, so calling the whole levy of a five-family village raised five men and barely dented output. Fixed with repeated sweeps, which makes the militia trade-off measurable (and tested).

Noted for later, not fixed now:

- 99 of 156 matchups still fall outside the 20 to 80 per cent band. Many are structural: horse archers and fire throwers are kiting and area-denial specialists that a stand-and-fight arena cannot represent, and slaves and slingers are meant to lose head-on. Narrowing this needs harness modes for harassment and economy raiding, which belongs with the AI work in M8.
- The demo's scripted driver runs once per frame rather than per tick, so its timings differ between the browser and headless runs; troops appear later in-browser. Harmless for a playtest script, but the tutorial scenario in M9 should be tick-scheduled.
- Units have no local avoidance and stack on the same tile in melee. It reads acceptably at this zoom but wants flow-field or boids separation before the 800-unit performance target.
- Wall tops are not yet a second walkable layer, so archers must be placed on wall tiles by other means. That lands with the siege work in M7.

## M7

Playtested via the demo (siege workshop, smelter and a catapult and ram raised alongside the garrison) plus the siege suite: twenty tests covering engine construction and refusal, trebuchet and ram behaviour, all five ways through a wall, fire, pitch, oil, and the three reference castles from both a cost-appropriate and an under-resourced assault.

Findings, worst first:

1. **Every siege engine was useless because its crew was shot dead.** Crews stood where they were raised while the engine rolled off alone, so four engineers died inside twenty seconds and the engine froze. Three linked fixes: crews now push and shelter behind their engine, the `cover` stat that had been declared but never read now reduces incoming arrow fire, and engineers were toughened from 40 hit points to 90 with leather.
2. **Attackers deadlocked one tile short of their target.** Reach was measured centre to centre while pathing aimed at a fixed corner, so a unit would arrive, find itself out of range, re-path to the same tile, and stand there forever. Now distance is measured to the nearest edge of the footprint and pathing picks the nearest free adjacent tile.
3. **Siege engines could not be destroyed at all.** Nothing in the game could damage them, which quietly broke the design's "cavalry beats siege" counter. Units can now target engines, with siege and fire doing real damage and blades doing little.

Noted for later, not fixed now:

- The assault scenarios drive the attackers with a scripted commander in `tools/balance/castles.ts`. That logic (standoff placement, widening a breach, fighting through rather than past a garrison) is exactly what the AI lords need in M8, and should move into the AI rather than staying in the test harness.
- Ladders and siege towers open a way up but nothing yet knocks a ladder down; defenders should be able to push them off the wall.
- Oil pours automatically whenever an enemy comes within reach of a crewed gatehouse. That reads well but gives the player no timing decision; a manual pour order would be better once the siege UI gets a proper pass in M9.
- A trebuchet, being immobile once planted, can breach a wall and then have nothing left it can reach. That is correct behaviour, but the player needs a clear "this engine has no target" indicator; the renderer currently only flags a missing crew.

## M8

Playtested against three rival lords in the browser (`?lords=jackal:hard:aggressive,marshal,hermit:normal:defensive`) and through the AI suite: twenty tests covering all six personalities building towns, castles and armies, difficulty and behaviour effects, countering, engine hunting, wall repair, elimination and victory.

Findings, worst first:

1. **Lords sat on full purses and empty fields.** Three separate faults each stalled a lord permanently: a build order that blocked on the next item rather than the next affordable one, a rebuild phase that never recruited, and a breach detector that counted wall tiles crossing water or the lord's own hall as damage to be repaired for ever. Each was caught by watching hosts stay at zero while gold climbed into the hundreds.
2. **A lord whose region held no rock never built a quarry.** Homes are chosen for open ground, and industry was only ever sited at its planned town offset, so a stone-poor lord had no stone industry for the entire game and could never wall or arm itself. Resource buildings now search widely from home, and every lord gets a small traded baseline.
3. **The fortify rule was inverted.** A high fortify bias made a lord stop walling sooner rather than later, so the Hermit, the designated extreme turtle, ended up with a thinner circuit than the Jackal. The rule now reads as intended: bias sets how far ahead of its town a lord lets its walls run.

Noted for later, not fixed now:

- A lord with no rival left goes back to developing, which is right, but it keeps recruiting indefinitely and its host grows without limit. A field-size cap tied to its food would read better and cost less.
- The taunt bar only shows lines for fourteen seconds, so at five times speed a greeting is gone before a player looks up. Milestone M9's advisor work should give taunts a portrait and a longer dwell.
- AI lords do not yet lay burgage plots or fields, so their towns have no visible farmland. Their food comes from the farmhouse alone. Worth adding for the look of the thing, since the design promises a world honest to watch and raid.
- The scripted commander that drives the siege scenarios in `tools/balance/castles.ts` is still better at assaulting a castle than the lords are; folding its standoff placement and breach-widening into the AI is the obvious next step.

### M8 stress test: failed first, fixes in flight

The eight-lord stress test the design bible asks for did not pass on its first full run. Recorded here in full, because the milestone's own acceptance criterion is the honest measure of whether the AI works:

| Map | Winner | Sim minutes | Lords left | Deaths | Wall clock |
| --- | --- | --- | --- | --- | --- |
| River Valley | none | not resolved | 3 | 885 | 5376s |
| Forest Clearing | faction 4 | 29.9 | 1 | 418 | 158s |
| Highland Pass | none | not resolved | 7 | 133 | 10924s |
| Marshland Fringe | none | not resolved | 3 | 946 | 341s |

Two distinct failures behind those numbers:

1. **Highland Pass barely had a war**, and took three hours of wall clock to not have it. One lord was marooned across the ridges, and every attempt to march on it burned a full twenty-thousand-node path search that could never succeed. Repeated across hundreds of units, that waste is what made the run twenty times slower than the others while producing almost no fighting.
2. **River Valley and Marshland stalemated at three lords**, with heavy casualties on both. The lords fought hard and could not finish, for the reason the M7 siege tests had already established: a walled castle cannot be cracked without a way through, and most personalities never build a siege workshop, so a walled rival was simply immune.

Fixes made in response:

- Terrain regions are labelled once at map generation, and a path search between two different regions is refused instantly rather than exhausting its budget proving the impossible.
- Lords are placed on one landmass. A lord who can neither reach anyone nor be reached can never lose, so a shared region with the player's start is now required.
- Every lord can force a way in: a lord facing a wall without a siege train buys tunnellers and laddermen, which are cheap and need no building, rather than milling about outside a circuit it cannot breach.
- Sieges aim at the enemy Lord once a way in is genuinely open, since nothing else ends a war.

Re-verification of the two worst templates against the fixed code was still running when this was written. The report is regenerated with `npx vite-node tools/balance/runStress.ts`, which writes `AISTRESS.md`; that file is deliberately not committed until a run passes, so a stale failing report can never be mistaken for a passing one.
