# Cincon photorealistic first-person viewmodel v2

This folder defines the replacement asset contract. It does not replace or silently modify the currently working arms overlay.

## Why v2 is a separate asset

The current `cincon-arms` asset is extracted from the Sketchfab model "FPS AK-74m animations". Its only character mesh is an arm/hand mesh authored around a weapon-holding pose; its source material atlas is military fabric/glove artwork. Removing the rifle meshes does not turn that asset into bare human skin or add a short-sleeve shirt torso. V2 must use a purpose-made human asset.

## Authoring route

1. Preferred generation route: Meshy 7.5 in full mode with PBR, A-pose, humanoid rigging and individual finger rigging enabled. This endpoint can return a textured `rigged_character_glb` in one request. Generate a complete adult human, not a detached pair of arms. Keep both arms separated from the torso and fingers naturally spaced. Use a plain short-sleeve cotton T-shirt and exposed natural skin from sleeve hem to fingertips.
2. Remesh to approximately 50k triangles (acceptable 20k–120k) with 2K PBR maps. Prefer separate skin and shirt material slots. If the generator merges the surfaces into one material, keep a working roughness map and verify the skin/fabric distinction visually before acceptance. Geometry must preserve individual fingers and the thumb web.
3. Request humanoid rigging and individual finger joints in the same Meshy 7.5 job. Automated humanoid riggers are more reliable with a complete figure than with a detached pair of arms. Then create a viewmodel export retaining the upper chest/shoulder/arms/hands and all required joints. Remove head/legs from visible geometry, not the armature hierarchy needed for deformation. If finger rigging is missing, do not accept the asset; use a separate rigging/Blender repair stage. Keep the chest and shoulder geometry continuous with both sleeves.
4. In Blender, inspect both sides and the underside. Correct shoulder/elbow/wrist weights, finger hinges, normals, sleeve openings and any cloth intersections. Set the export rest pose to a neutral A-pose; the runtime builds the boxer guard from that pose.
5. Export GLB 2.0 with embedded textures, skin weights, normals and tangents. Prefer separate skin/fabric materials; if the generator uses one material, its roughness map must visibly distinguish skin from cotton. Compress textures to KTX2 where practical and geometry with Meshopt. Keep the finished asset under 15 MB; aim lower where visual quality permits.
6. Place the final file at `addon/viewmodel/assets/model.glb` in this repository. `ci/apply-addon.mjs` copies it into `upstream/public/cincon-viewmodel/model.glb`; the runtime URL is `/cincon-viewmodel/model.glb`.

## Required anatomy and rig

The exported asset must contain one or more `SkinnedMesh` objects and a humanoid skin with at least 35 joints. It must expose independently controllable left/right upper-arm, forearm and hand joints, plus finger joints for both hands. The rig aliases supported by `rig.ts` include Mixamo-style names and common Blender names.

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

## Runtime integration plan

The current overlay remains the fallback while v2 is pending. Once a GLB passes `ci/validate-viewmodel-asset.mjs`, integrate `rig.ts` behind a feature switch, calibrate the view-space transform against the game camera, then transfer the boxer-guard IK and punch clips to the new rig. Do not switch the default asset until:
- both arms and the shirt are visibly framed on desktop and mobile;
- both fists hold a natural guard without reach fallbacks;
- jab/cross animate the correct side and return smoothly;
- hit callback timing remains within the existing 80 ms test tolerance;
- no new page errors or material loading failures occur.

## Current status

`pending_asset_generation`. A previous Hunyuan generation attempt was blocked before submission by the connected fal account's existing balance limit. The selected Meshy 7.5 one-step rigged-GLB request is prepared but has not been submitted. No new asset has been generated and no production asset has been committed.

## Guardrails

- The v2 module is copied into the temporary source tree for TypeScript checking, but it is not imported into the live game yet.
- The current military FPS arms asset stays as a temporary fallback; do not rename it or report it as photorealistic skin/shirt.
- The v2 GLB is staged only when `addon/viewmodel/assets/model.glb` exists locally in the repository.
