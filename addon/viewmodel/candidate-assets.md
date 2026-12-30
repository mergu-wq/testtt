# Candidate source assets (not bundled)

These are research candidates only. Nothing in this list is currently copied into the game or asserted as a visually approved asset. Download and inspect the exact file, then check its licence and armature before use.

## 1. HuskySkullz — FPS Arms (best-matched candidate)

- Source: https://sketchfab.com/3d-models/fps-arms-c23ecebd0bb947059dc2448c8d3148e9
- Creator: HuskySkullz / ethan sr10.
- Source page reports 56.8k triangles and 28.6k vertices.
- Source page describes it as FPS arms and tags it shirt, rig, arms, hands, realistic, clothed, rigged.
- Source page lists it as free under Creative Commons Attribution (CC BY). Attribution is mandatory; retain creator credit and the source URL in `ATTRIBUTION.md`.
- Polyzon index lists GLB/glTF as formats, while the Sketchfab text says FBX and Blend. Verify the actual downloadable formats at the source before integration.
- Not yet downloaded or inspected here. Material layout, PBR maps, finger-bone hierarchy, pose quality, and current download availability remain unverified.

## 2. Grab3D — Man Base Mesh (full-body fallback)

- Source: https://grab3d.com/models/characters/man-base-character/
- Source page describes a 1.80 m full human in a symmetrical A-pose, wearing a heather T-shirt and charcoal shorts.
- Source page offers a rigged GLB (reported 11 MB) and lists CC0 1.0; no attribution is required under that licence.
- Source page reports 262,348 triangles for high-detail and 131,173 for light; 4K PBR maps for high-detail and 1K for light.
- This is a full-body base, not a purpose-made first-person arm viewmodel. It would need visible head/leg geometry removed, upper chest/shoulders retained, a web-appropriate retopology/decimation pass, and a new boxing guard pose.
- Individual finger joints have not been verified.

## 3. Fab — Man Arms / Short Shirt Sleeve / FPS / Rigged

- Source: https://www.fab.com/listings/de788f77-5edf-44ee-bb21-4b6a551e7a04?lang=tr
- Source listing reports 8,596 triangles and 2048×2048 colour/normal/specular textures, with rigged/animated FBX and converted GLB/glTF formats.
- The listing contains realism/photorealistic tags, but its low polygon count means close-up realism must be judged from the actual model and textures.
- Licence/pricing selection on Fab has not been inspected or confirmed. Do not bundle, redistribute or use in the game until the chosen licence explicitly permits it.

## Selection rule

Prefer the first candidate only after the downloaded file passes the same v2 asset gate and a visual inspection of both hands, both sleeve hems, skin and textile maps, and full rig. Otherwise use the full-body CC0 fallback or continue with a purpose-generated model. Never equate catalogue tags with verified visual quality.
