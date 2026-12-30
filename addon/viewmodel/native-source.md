# Native Nobody viewmodel integration

This pipeline compiles the upstream C++ project itself and calls its production body functions directly:
- `native/body/shirt.cpp` through `shirtSurface` and `completeShirt`;
- `native/body/arms.cpp` through `addArms`.

It intentionally does not use fal, Meshy, Rocketbox, Sketchfab or another generated/third-party model.

## Current stage

The exporter produces the upstream native `.nobody` mesh format containing exactly three meshes: the tailored shirt and the two anatomically detailed arm/hand meshes. CI validates the signature, mesh/material ordering, finite vertex data, and geometry size.

This is a source-geometry extraction stage, **not yet the final GLB**. The upstream arm cages are continuous static meshes in their authored relaxed pose; the source does not provide a GLB skin or an armature. A separate conversion stage must create a glTF skin, map the native anatomy to shoulder/elbow/wrist/hand/finger joints, and visually validate the resulting deformation before runtime activation. Do not label this stage rigged or game-ready.

## Run locally

With the upstream repository checked out at `upstream/`, Node 24+, CMake 3.25+, a C++20 compiler, Vulkan development files and `glslc` installed:

```sh
node ci/build-native-viewmodel.mjs upstream
node ci/validate-native-viewmodel.mjs upstream/out/CinconViewModel.nobody
```

The CI job checks out `SamG-Coder/nobody-native` at `main` at build time. The source revision is printed in the workflow log and should be pinned before production release.
