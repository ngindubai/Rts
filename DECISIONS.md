# Design and technical decisions

Working log of choices the design bible leaves open, with rationale. Newest entries at the bottom of each milestone section.

## M0

- **Title.** Keeping the working title Crownhold. It is short, evocative of both the castle and the two ledgers, and free of any existing game trademark we are aware of.
- **Stack confirmed.** TypeScript + Vite + PixiJS v8 as specified. No reason found to deviate: Pixi v8's Graphics API is fast enough for chunked tile rendering and the sim stays headless-testable.
- **RNG.** mulberry32 core seeded via an xmur3 string hash. Integer-only maths, so identical output in every browser and in Node. Subsystems take derived child RNGs (`rng.child('name')`) so adding a new consumer never shifts another system's random stream.
- **State hash.** FNV-1a 32-bit over the raw bytes of every sim array plus tick and RNG state. Cheap, order-sensitive, good enough to catch any divergence in the replay test.
- **Calendar is derived, not stored.** Season, day and year are pure functions of the tick counter, so they can never drift from the sim and need no save-game handling.
- **Calendar granularity.** 24 display days per 8-minute season (one day per 20 real seconds). Purely presentational pacing for the top bar and later for event timing.
- **UI in DOM, world in canvas.** Panels, top bar and menus are HTML/CSS overlaying the Pixi canvas. Text-heavy town panels (jobs, approval breakdowns, trade rules) are far faster to build and easier to make pleasant in DOM than in canvas UI.
- **Terrain rendering.** The map draws into 32x32-tile chunked Pixi Graphics, redrawn only when the season or an overlay changes, with per-chunk view culling. 200x200 maps redraw all chunks in well under a frame budget at season boundaries.
- **Per-tile brightness jitter.** Each tile gets a deterministic ±4% brightness variation from an integer hash so plains do not read as flat colour. Stateless, so it never affects the sim.
- **Overlay key.** One key (O) cycles none / grain / vegetable / flax fertility overlays. Function keys are hijacked by browsers; a single cycle key keeps the M0 binding surface small. Revisit when the keybind screen lands (M9).
- **Fertility model.** Three Float32 layers, 0 to 1 per tile. Generated from low-frequency noise blended with moisture (flax weights moisture hardest), boosted near rivers, halved on marsh, zeroed on water and rock.
- **Deposits are a separate layer.** Stone, iron and gold live in a Uint8 layer over walkable land (drawn as dry earth), rather than being impassable terrain. Miners in M1 need to stand next to them; keeping them walkable land simplifies pathing and building adjacency.
- **Fair starts by retry.** Map generation validates buildable fraction, a reachable stone, iron and gold deposit, reachable water and forest, and at least one strong fertility zone, retrying with derived seeds up to 8 times. If all retries fail (not observed in testing) minimum deposits are force-placed near the start so the game never launches on a broken map.
- **Map border hardening.** The outermost ring of tiles is forced to land so pathing and camera edge cases never deal with water or rock at the world edge.
- **Command-log replays.** All player input reaches the sim as tick-stamped commands; the determinism test replays a scripted log through two sims (and through uneven step chunks) and compares state hashes. Two debug commands exist now so the plumbing is exercised before real orders arrive in M1.

## M1

- **Entity storage.** Insertion-ordered `Map<id, entity>` stores for people, households, buildings and plots rather than a hand-rolled ECS. JavaScript Map iteration order is specified (insertion order), so simulation iteration stays deterministic, and M1-scale entity counts (hundreds) need no struct-of-arrays yet. Revisit if the M6 profiler says otherwise.
- **Fixed step order.** Each tick runs: commands, immigration, production-worker upkeep, job assignment (every 10 ticks), then people. The order is part of the determinism contract and is documented in `Simulation.step`.
- **Start state.** The game opens with a pre-built stockpile near the start location holding 20 timber and 10 stone, and five homeless families of general labourers. This mirrors the settler-camp opening of the genre and gives the construction loop materials from minute one.
- **Worker model.** An assigned family staffs one building; the first family member visibly runs the production loop (felling, mining, quarrying), while the rest stay in the general labour pool for construction and hauling. One-worker-per-building keeps M1 legible; multi-member staffing can come with plot levels.
- **Production is worker-driven.** Goods appear only when the worker completes a visible work cycle (walk to tree, chop, carry back; or work the quarry face), never from a hidden building timer. Buffers cap at 5 units and pause production until haulers clear them.
- **Hauling reservations.** Job assignment claims reservations immediately (inbound goods on sites, reserved stock in storage, reserved-out units in buffers) so two haulers never chase the same unit. Reservations are released on any abort path.
- **Cobbled roads pay stone instantly.** Cobbling deducts stone from storage at command time rather than spawning per-tile haul trips. Per-tile construction jobs would drown the M1 job system in micro-trips; the visible-logistics version returns with the M5 construction UX pass. Dirt roads are free, instant, and also form naturally where purposeful foot traffic crosses a tile 60 times.
- **Plots claim families, families build later.** A placed plot is immediately claimed by the first homeless family; the house (2 timber) is built by general labour and the family moves in on completion. Immigration arrives every 45 seconds while an unclaimed plot exists, as a provisional stand-in for M3's approval-driven growth.
- **Cleared stands become grass.** A forest tile chopped to zero trees converts to grass. Regrowth at forest edges is deferred; logged as future work so forests are effectively finite in M1.
- **Deposits are finite.** Stone, iron and gold deposit tiles hold 200 units each and vanish when exhausted; pitch marshes are inexhaustible. The deep-mining development node (M10 tree) will extend deposit life.
- **Pathfinding.** Plain grid A* with octile movement, corner-cut prevention and road-discounted costs. No hierarchical clustering yet; 200x200 with M1 unit counts profiles comfortably. The people system re-paths on arrival mismatch and aborts tasks cleanly when targets vanish.
- **Demo mode.** `?demo=1` runs a scripted opening (streets, plots, camp, quarry, staffing) through ordinary commands, used by the headless playtest harness and useful for eyeballing systems quickly.

## M2

- **Grain needs threshing, other crops do not.** Wheat, rye and barley harvest as sheaf goods that farm families thresh into grain at the farmhouse over winter (a processing recipe). Vegetables and flax go straight to storage. This keeps the "grain is threshed over winter" beat without tripling the goods list for every crop.
- **Generic processing buildings.** Mill, bakery, pigsty and the farmhouse threshing floor share one recipe-driven model: general labour keeps an input larder stocked from storage, the assigned worker consumes inputs and fills an output buffer, and haulers clear the buffer. M3's cloth, ale and charcoal chains will reuse it unchanged.
- **Field lifecycle is season-gated, work is worker-driven.** Seasons flip the phase (spring ploughing and sowing, summer growth, autumn ripeness, winter stubble); people and oxen contribute effort ticks. A field ploughed but not sown by summer loses the year; a field where sowing began still grows (lenient, provisional). Unharvested crops are lost to the first frost.
- **Rotation restores at the year turn.** Harvest drains the crop's fertility layer immediately; fallow years restore all three layers and any cropped year lightly restores the two unused layers, applied when the rotation advances each spring.
- **Whole family farms.** A farmhouse family sends every member to the fields (farming needs hands), while other workplaces keep the one-visible-worker model. The harvest crunch toggle (shown in autumn) lets general labour join ripe fields.
- **Oxen are autonomous.** A hitching post stables one ox that dispatches itself to any field being ploughed and works at three times hand speed, stacking with human effort. Heavy log hauling by oxen is deferred to the ox-cart work later.
- **Backyard trickle is abstracted.** Extensions produce directly into the granary on a timer while the family is housed; the physical trip returns with market stalls in M3. Orchards crop only in autumn, gardens rest in winter.
- **Food eating is continuous and toothless (for now).** 0.1 units per person per calendar day drawn from granaries; deficits log nothing worse than an empty larder until approval lands in M3. Production statistics (`producedTotals`) exist so tests and the victory screen measure output rather than net stock.

## M3

- **Markets are squares with abstract stalls.** A market square building holds a larder that general labour stocks from storage; households within its radius eat from it with real variety, and take firewood, clothes and shoes from it. The spec's storage-family-run stalls are folded into this: assignment of stall-keeper families is deferred to the market porters development node and the M9 life pass. Without market coverage, households eat bare granary rations at variety 1.
- **Yarn folded into the weaver.** The wool chain runs wool to cloth in one building rather than modelling yarn as a separate good; flax to linen likewise. One fewer haul per garment keeps the chain legible.
- **Cold-start protection.** Below-50 approval drives emigration as specified, but no family leaves during the first season and the settlement never drops below three families. Without this, the homeless low-variety opening emptied the village before a granary could be raised. Hard times stall the town instead of deleting it.
- **Cold kills only in winter.** Fuel-less homes accrue cold days year round (approval suffers), but deaths only occur in winter once the cold streak passes ten days, one member per four further days.
- **Chapel and church cost mined gold.** The design bible prices faith buildings in lord's gold; the purse arrives with M4's ledgers, so until then they cost gold as a stored good (5 and 10 units). Re-tune when the ledgers land.
- **Plot upgrades are instant-cost, timed-work.** Upgrade materials are deducted from storage at the order and the house transforms after a fixed work timer, without a visible construction crew. Acceptable at this stage; the M5 construction UX pass revisits it.
- **Deep mining as alternate-cycle sparing.** The node halves deposit depletion by skipping the decrement on every second production cycle, which is deterministic and needs no fractional bookkeeping.
- **Tavern serves itself.** Taverns need no staff: supply hauls stock the larder and coverage households drink automatically. Staffed service could return with the artisan system.
- **Approval and coverage UI.** The top bar approval figure opens a settlement breakdown panel; the settlement level label opens the development tree; C cycles coverage overlays (market, well, faith, tavern) as translucent range discs.

## M4

- **Gold mines pay the purse, not the stockpile.** Mined gold credits the lord's purse coin for coin instead of existing as a haulable good, matching the design bible's ledger income list. The Gold good remains defined but out of circulation; chapels and churches now cost purse gold (75 and 150) plus stone, as originally specced.
- **Taxes and tithe accrue continuously.** Level 2 plots pay the treasury daily by the tax slider (level 3 pays double); every household pays the tithe slider into the purse. Both sliders sit in the approval panel beside the penalties they inflict, so the trade-off reads in one place.
- **One caravan per good, few caravans total.** Each established route runs at most one caravan at a time, with two concurrent caravans overall (three with the extra routes development). This keeps the road readable and makes each robbery hurt.
- **Robbery takes everything.** A bandit reaching a laden caravan takes the entire cargo: export goods vanish before payment, import coin is already spent. Partial robbery added nothing but bookkeeping.
- **Raids cannot be fought yet.** Bandit camps raid storage and caravans from M4, but razing them and fighting raiders arrives with soldiers in M6/M7. Until then walls (M5) and placement are the defence, exactly the pressure the design wants bandits to teach. Fear from raids decays like grief.
- **Import money is committed at departure.** An import caravan pays the fair up front; if the caravan cannot path it refunds, if robbed the coin is gone.

## M5

- **Walls are a tile layer, towers are buildings.** Wall pieces (palisade, stone, high stone, stairs, wooden gate) live in per-tile arrays painted by drag, while towers and gatehouses are buildings with footprints and hit points. Tile walls make free-form circuits cheap to draw and to path around; footprint buildings give towers a place to mount engines and crews in M6 and M7.
- **Castle works pay instantly and rise at once.** Defensive buildings deduct materials from storage at the order and stand complete, rather than queueing haulage and construction. Under siege, waiting on a hauler to finish a gatehouse would be miserable; the design bible calls castle building "the star of war", which argues for snappy.
- **Two walkability views.** `isWalkable` is the friendly view (gates pass while unbarred); `isWalkableHostile` bars every wall and gate. Pathfinding takes a `hostile` flag, so one A* serves villagers, carts, raiders and later armies. Barring a gate shuts out friend and foe alike.
- **Wall tops are deferred to M6.** Wall pieces record `hasTop` and stairs exist, but the second walkable layer only matters once units can garrison; building it now would be untested scaffolding. The data is in place for M6 to consume.
- **Moats are dug by general labour.** Designating moat tiles creates dig jobs in the ordinary job queue at construction priority. Tiles pass through a `BeingDug` state so two labourers never claim the same ditch. Filling moats in is an attacker's job, arriving with sieges in M7.
- **Killing pits fire immediately, pitch ditches wait.** Pits are hidden, single-use, and already claim any raider who steps on one. Pitch ditches place and render but need a brazier's flame, which needs archers, so their ignition lands in M7 with the rest of fire.
- **Build menu categories.** The flat button list outgrew the screen at twenty-five entries and would have hit forty with the castle kit, so the menu now has five tabs (Ground, Food, Industry, Town, Castle) on Q W E R T, with a live cost readout for drag-painted works.
- **Depth-sorted buildings.** Tall towers made the unsorted building layer show its seams, so building sprites now z-sort by their footprint's far corner.

## M6

- **One combat system, two walkability views.** Soldiers reuse the M5 hostile/friendly pathing split, so an attacker is barred by walls and gates while the defender's own troops pass freely. No separate military pathfinder.
- **Damage variance is a design feature, not noise.** Every blow varies by 20 per cent either way. Without it identical armies resolve in lockstep, every balance matchup reads 0 or 100 per cent, and the win-rate matrix measures nothing. The spread also stops battles feeling mechanical.
- **Routing is temporary, not death.** A unit at zero courage flees home and rallies after a cooldown with partial courage restored. The balance harness counts routed units as alive, because they are: the design explicitly wants routed armies to be ridden down or allowed to flee.
- **Morale checks break before they recover.** The rout check runs ahead of courage regeneration, so a man whose nerve has gone runs before he catches his breath. The other order matters: it silently makes routing impossible.
- **Militia sweep families in passes.** Mustering takes one able body per household per pass and sweeps again for a fuller levy, never taking the last soul in a house. A single pass capped the levy at one per family, which made full mobilisation impossible and the trade-off invisible.
- **Gold-equivalent costing for balance.** The harness values a unit at its purse gold plus its equipment priced at trade rates plus three minutes of mercenary wages, so "equal cost" armies represent equal investment rather than equal gold.
- **The balance harness needed methodology fixes before the data was worth tuning.** Three in order: routed units counted as casualties (fixed), the arena was too small for bows to matter (widened to a 15-tile engagement gap on a 100-tile field), and every run was identical (per-run jitter on budget, starting gap and formation offset). Only after those did tuning move the numbers meaningfully.
- **Ranged troops hold, melee advances.** In the harness a ranged army stands its ground and shoots while melee closes, which is what a player would do; when both sides shoot, both advance. Anything else measures the harness's move orders rather than the units.
- **The armour table was retuned.** Pierce versus metal moved from 0.35 to 0.5 and slash from 0.55 to 0.5, because at the original values bows and crossbows could not meaningfully threaten armour and the counter web could not hold. Anti-cavalry multipliers came down hard (spears 2.0 to 1.37, pikes 2.5 to 1.22) because equal-cost spear hordes annihilated knights.
- **Gold mines pay the purse; the armoury is a third storage kind.** Arms and armour route to armouries, food to granaries, everything else to stockpiles, so recruitment draws from a real, haulable stock rather than an abstract pool.
- **Castle-style instant payment for soldiers.** Recruitment takes gold and equipment at the order and delivers the soldier after a training timer, matching the castle kit's snappiness. Mercenary wages are then drawn continuously from the purse; unpaid sellswords lose heart.
