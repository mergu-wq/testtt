# Experimental full-body viewmodel (not the live default)

This folder contains the experimental Rocketbox full-body model loader and a procedural alternative. They are intentionally not used by the default game: cropping a complete humanoid down to shoulder/arm triangles produced broken shoulders, crossed arms and floating sleeve fragments. The live viewmodel uses the separate authored FPS arms mesh documented in the root README and bundled under `public/cincon-arms/`.

## Code-generated anatomy (current no-asset path)

`procedural.ts` creates the forearms, upper arms, bare hands, separate finger joints, fingernails, tendon relief, charcoal cotton sleeves and procedural skin/fabric PBR textures entirely in TypeScript/Three.js. The same boxer IK and motion-capture controller drives the generated bones. This is a first procedural pass intended for browser review and iterative anatomy refinement; it is not described as finished photorealism until its rendered appearance is inspected.

## Why v2 is a separate asset

The current `cincon-arms` asset is extracted from the Sketchfab model "FPS AK-74m animations". Its only character mesh is an arm/hand mesh authored around a weapon-holding pose; its source material atlas is military fabric/glove artwork. Removing the rifle meshes does not turn that asset into bare human skin or add a short-sleeve shirt torso. V2 must use a purpose-made human asset.

## Authoring route

1. Preferred generation route: Meshy 7.5 in full mode with PBR, A-pose, humanoid rigging and individual finger rigging enabled. This endpoint can return a textured `rigged_character_glb` in one request. Generate a complete adult human, not a detached pair of arms. Keep both arms separated from the torso and fingers naturally spaced. Use a plain short-sleeve cotton T-shirt and exposed natural skin from sleeve hem to fingertips.
2. Remesh to approximately 50k triangles (acceptable 18k–120k) with 2K PBR maps. Prefer separate skin and shirt material slots. If the generator merges the surfaces into one material, keep a working roughness map and verify the skin/fabric distinction visually before acceptance. Geometry must preserve individual fingers and the thumb web.
3. Request humanoid rigging and individual finger joints in the same Meshy 7.5 job. Automated humanoid riggers are more reliable with a complete figure than with a detached pair of arms. Keep the complete body and full armature in the generated file. The V2 runtime filters rendered triangles by skin weights and keeps only the left/right shoulder caps, upper arms, forearms, hands and fingers. Spine/chest/neck/head/legs are removed from the transparent overlay; the full skeleton remains intact for deformation. Use standard Mixamo names and valid skin weights. The crop has a regression test in CI. If finger rigging is missing or the filtered mesh has no chest/arm triangles, do not accept the asset; repair it in Blender.
4. In Blender, inspect both sides and the underside. Correct shoulder/elbow/wrist weights, finger hinges, normals, sleeve openings and any cloth intersections. Set the export rest pose to a neutral A-pose; the runtime builds the boxer guard from that pose.
5. Export GLB 2.0 with embedded textures, skin weights, normals and tangents. Prefer separate skin/fabric materials; if the generator uses one material, its roughness map must visibly distinguish skin from cotton. Compress textures to KTX2 where practical and geometry with Meshopt. Keep the finished asset under 15 MB; aim lower where visual quality permits.
6. Place the final file at `addon/viewmodel/assets/model.glb` in this repository. `ci/apply-addon.mjs` copies it into `upstream/public/cincon-viewmodel/model.glb`; the runtime URL is `/cincon-viewmodel/model.glb`.

## Required anatomy and rig

The exported asset must contain one or more `SkinnedMesh` objects and a humanoid skin with at least 35 joints. It must expose independently controllable left/right upper-arm, forearm and hand joints, plus at least 10 identifiable finger joints per hand. Include a named spine/chest joint so the runtime can crop the first-person body. The rig aliases supported by `rig.ts` include Mixamo-style names and common Blender names.

The viewmodel must visibly contain:
- partial upper chest and both shoulders;
- two short-sleeve T-shirt sleeves with a real cloth hem;
- natural human skin from both sleeve hems through the wrists and hands;
- five separately modeled fingers and a thumb on each hand;
- no weapon, glove, watch, jewelry or other prop.

## Material contract

- Prefer separate skin and fabric materials, named with `skin`/`flesh` and `shirt`/`cloth`/`fabric` tokens so the runtime can apply appropriate roughness. A single material is acceptable only if its roughness map distinguishes skin and cloth and visual review confirms the result.
- At least one base-colour map is required. A normal map and PBR roughness information are required; maps should preserve both the skin pores and the fabric weave.
- Skin: natural, non-orange/non-plastic skin tones; subtle pores and realistic roughness variation. Avoid exaggerated waxy subsurface scattering.
- Shirt: matte cotton, fine weave, natural folds and a visible sleeve hem. Do not bake camouflage or a photographic image into the colour map.
- Preserve sRGB for base colour and linear colour space for normal/roughness/metallic maps.

## Generation recipe

- Endpoint: `meshy/v7.5/text-to-3d`.
- Mode: `full`; output format: GLB only.
- Pose: A-pose; rigging and finger rigging enabled; Mixamo skeleton template.
- PBR: enabled, 2K textures, triangle topology, remesh target 50,000 polygons.
- Do not request the model's generic walk/run animations for gameplay; the project will author the boxer guard, jab and cross after the rig is inspected.
- The exact saved prompt and request settings are in `generation-prompt.txt` and `generation-request.json`.

## Runtime integration and acceptance

The runtime integration is now implemented. When `/cincon-viewmodel/model.glb` is present, `eller.ts` loads the GLB through `rig.ts`, crops rendered geometry from skin weights, maps the Mixamo arm/forearm/hand/finger joints into the existing boxer-guard IK and CMU punch controller, and preserves the legacy model as a fallback if the V2 load fails. The model must still pass `ci/validate-viewmodel-asset.mjs` and visual review. Do not accept the new default asset until:
- both arms and the shirt are visibly framed on desktop and mobile;
- both fists hold a natural guard without reach fallbacks;
- jab/cross animate the correct side and return smoothly;
- hit callback timing remains within the existing 80 ms test tolerance;
- no new page errors or material loading failures occur.

## Current status

`licensed_rigged_character_staged`. The V2 loader, Mixamo-to-boxing rig adapter and arm-only crop are now paired with a pinned, build-time-staged model from Avatar Studio / Microsoft Rocketbox under the MIT licence. The source GLB is 14,054,220 bytes, has 19,063 triangles, an 80-joint skin, 15 named finger joints per hand, 21 texture images and PBR base-colour, normal and metallic-roughness maps. The runtime selects `Top_tee` + `Skin_tee`, hides the other clothing variants, tints the short-sleeve shirt charcoal and crops the model to the first-person upper body. This is a realistic textured rigged game character, not a custom photogrammetry scan or a newly generated unique human. Required attribution is in `assets/THIRD_PARTY_NOTICES.md`.

## Guardrails

- The V2 runtime is activated only when the GLB is actually staged at the same-origin runtime URL. Its rendered geometry is strictly arm/shoulder-only: cropped shirt sleeve caps may be visible, but no shirt torso, chest, neck or head may cover the opponent. Otherwise the code-generated arm anatomy is used; the legacy imported overlay is a final fallback only if the procedural builder fails.
- The current military FPS arms asset stays as a temporary fallback; do not rename it or report it as photorealistic skin/shirt.
- The pinned GLB is downloaded and integrity-checked during the build from `assets/model-source.json`, then bundled under `public/cincon-viewmodel/model.glb` so runtime requests stay same-origin. A local `assets/model.glb` can override it.
