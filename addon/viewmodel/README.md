# Native-source first-person boxing viewmodel

The target viewmodel is being built directly from the C++ geometry in [SamG-Coder/nobody-native](https://github.com/SamG-Coder/nobody-native). No fal, Meshy, Rocketbox, Sketchfab or generated character is used for the native model.

## Source of truth

- `native/body/arms.cpp`: connected anatomical arm, palm, thumb and four-finger cages; skin relief, tendon structure, nail beds and spectral skin colour.
- `native/body/shirt.cpp`: fitted shirt pattern, shoulder yoke, sleeves, sewn underarm seams, cuff hems and cloth relaxation.
- `native/body/assembly.cpp`: the upstream assembly path and age/body-frame transform.

The exporter invokes the upstream C++ functions directly. It does not approximate the arm meshes with cylinders or recreate the anatomy in TypeScript.

## Pipeline and current stage

1. Compile the upstream C++20 project in CI using Node 24+, CMake and Vulkan shader tools.
2. Call the upstream shirt pattern and sleeve completion functions, then call `addArms` for both continuous arm/hand cages.
3. Validate the exported native `.nobody` geometry and preserve it as a CI artifact.
4. Convert the native meshes to glTF 2.0, preserving source vertex positions, normals, UVs, vertex colours and the separate shirt/skin materials.
5. Add a real armature and per-vertex skin weights for shoulders, upper arms, elbows, forearms, wrists, hands and each finger segment. The upstream source supplies the anatomical geometry, not a ready-made skeletal rig.
6. Add native-source model tests and browser screenshots. Only then stage the GLB at `public/cincon-viewmodel/model.glb` and enable it in the live game.

**Current status:** stage 3 is implemented in CI. The native exporter currently emits exactly three meshes: one tailored shirt and two source-generated anatomical arm/hand meshes. The native mesh is not yet a GLB, is not yet rigged, and is not yet activated in the game. Do not describe it as complete until the conversion, rigging and visual acceptance tests pass.

## Acceptance criteria

- Both arms attach naturally at the shirt sleeves; no floating sleeve fragments, black shoulder caps or visible seams through the skin.
- Hands have five distinct fingers and thumbs with anatomically coherent knuckles and nails.
- The first-person crop contains only the intended sleeve/arm/hand geometry and never covers the opponent's face.
- A rig drives left and right arms independently; each finger has its own joint chain.
- Guard, jab, cross, hook and open-hand actions return smoothly to the guard pose.
- GLB output is loaded in Chromium and visually inspected at desktop and mobile aspect ratios before activation.
