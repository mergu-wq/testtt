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

The live first-person overlay uses the purpose-authored FPS-Arms-3D asset, not a cropped full-body avatar. Its complete two-arm mesh has 85 skeletal joints, separate upper-arm, forearm, hand and finger chains, an authored FPS camera, and PBR base-colour, normal and metallic-roughness maps. The AK and magazine meshes are stripped before Three.js loads the GLTF; only the arms mesh and its rig are rendered.

The source revision is pinned to `Ayush-Mohanty/FPS-Arms-3D@c80a452e680c5a27c9e936176eb17e446869529a`. The underlying Sketchfab asset is “FPS AK-74m animations” by Cransh, with hands credited to DJMaesen, under CC BY 4.0. The packaging project includes an MIT notice; both notices and attribution ship in `public/cincon-arms/` and are retained in `licenses/`. The existing CMU strike clips and 85-joint arm/finger rig drive the boxing controller.

The Rocketbox full-body GLB and procedural arms remain opt-in experiments (`?viewmodel=fullbody` and `?arms=procedural`); neither is the default game viewmodel. Chromium checks the loaded arms mesh, bilateral pixel coverage, guard geometry, six strike/recovery clips and the on-screen panel bounds. The opponent's face and torso must remain unobstructed.
