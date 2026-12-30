# Cimbomlu Döv / Cincon CI workspace

This repository is a private test workspace. It does not modify the upstream Nobody repository.

On every push to main or a `fix/**` branch (and on manual dispatch), GitHub Actions:
1. Checks out the public EddizEge/nobody source into a temporary runner.
2. Applies the Cincon overlay from addon/oyun.ts.
3. Runs npm ci, npm run typecheck, and npm run build.
4. Opens the built site in Chromium, loads the arms-only overlay, and checks the six game controls.
5. Triggers all six motion actions and verifies that the armature pose actually changes over rendered frames; a changed button/debug label alone is not counted as an animation pass.
6. Uses the CMU source's strike-contact timestamps to verify that the face-impact callback fires at the authored contact point (within 80 ms). The in-game face reaction is triggered at that contact point, not at the beginning of the arm motion.
7. Waits a bounded time for Nobody's face renderer. If it reaches the interactive `isik` phase, the test presses all six real UI controls and checks that each hit reaches Nobody. If it does not, the report explicitly marks face integration as skipped rather than claiming it passed.
8. Uploads the dist build, browser-test report, and (when Chromium can capture it) a screenshot as an Actions artifact.

The browser report separates arms-only motion verification from full face/worker integration. WebGPU availability is reported separately because hosted virtual machines may not expose the same GPU backend as a desktop browser.


## First-person boxing arms

The live viewmodel uses a code-generated anatomical two-arm rig: natural medium skin, visible wrists and hands with five independently rigged fingers and thumbs, and separate red/yellow cotton short sleeves. It does not use the old FPS-Arms gun-holding asset in the default game. That third-party model is available only for comparison with `?arms=fps`.

The procedural model is a fallback to a paid generated asset, not a claim of photogrammetric realism. It uses Three.js geometry with PBR colour, normal and roughness maps, separate left/right arm chains, independent finger joints, and the same boxing IK/CMU animation controller. The game closes the fingers into fists at rest and during punch/recovery.

The optional Rocketbox full-body crop remains available at `?viewmodel=fullbody`. The browser tests check the live arms mesh, skin/fabric material maps, bilateral pixel coverage, guard geometry, six strike/recovery clips, and action-panel bounds. The opponent's face and torso must remain unobstructed.
