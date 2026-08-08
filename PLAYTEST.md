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
