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
