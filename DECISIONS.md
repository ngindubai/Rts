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
