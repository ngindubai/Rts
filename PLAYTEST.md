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
