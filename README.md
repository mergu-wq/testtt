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


## First-person arms verification (feature/photorealistic-viewmodel-v2)

The Pages workflow builds the game from the selected pushed branch and publishes the generated `dist/` directory. Do not switch Pages to "Deploy from a branch" or publish the repository root.

The feature branch browser test now checks actual transparent-canvas pixel coverage on both halves of the viewport, not just that a canvas exists. On commit `becd656db2b345de5d0ba557572a4db7eb96cf90`, Chromium confirmed 642 non-transparent arm pixels (338 left / 304 right), 50,642 vertices, 91,288 triangles, 36 rig joints, and all 6 strike animations. The first-person arms renderer was visible while the face engine was still in its `aciliyor` startup phase.

A realistic, PBR-textured humanoid GLB is now included in the build at `public/cincon-viewmodel/model.glb`. It is sourced from the Carlos casual character in Avatar Studio / Microsoft Rocketbox (MIT licence), with an 80-joint rig, 15 finger joints per hand, 21 texture images, skin and fabric PBR maps, and 19,063 triangles. The runtime selects the short-sleeve T-shirt variant, tints its sleeve fabric charcoal and crops away the entire torso/chest and retains only the player's two arm/hand meshes plus the arm-weighted short-sleeve shoulder caps. The overlay is lowered so shoulder cut ends do not sit beside the opponent's cheeks. This is a detailed rigged game character, not a custom photogrammetry scan or a newly generated unique human; its source and licence are recorded in `addon/viewmodel/assets/THIRD_PARTY_NOTICES.md`. The GLB is downloaded from a pinned source revision during the build and served by our own site; procedural arms remain the fallback if model loading or validation fails. The opponent's face/body must remain fully unobstructed by the player's viewmodel.
