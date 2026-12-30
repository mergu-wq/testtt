# Native-source skinned first-person boxing viewmodel

The model is built directly from the original C++ geometry in [SamG-Coder/nobody-native](https://github.com/SamG-Coder/nobody-native). This route does not use fal, Meshy, Rocketbox, Sketchfab or any generated/third-party human model.

## Geometry source

- `native/body/arms.cpp`: continuous anatomical arm, palm, thumb and four-finger cages, with sculpted tendon relief, nail beds and spectral skin vertex colours.
- `native/body/shirt.cpp`: tailored shirt, shoulder yoke, sleeves, underarm seams and cloth relaxation.
- `native/body/assembly.cpp`: body-frame conventions and native assembly reference.

The C++ exporter calls the upstream shirt and arm functions directly. It does not substitute cylinders or recreate the anatomical mesh in JavaScript.

## Export and rig

1. CI compiles the upstream C++20 project with Node 24+, CMake, Vulkan shader tools and SPIR-V validation.
2. The upstream code exports one shirt mesh and two anatomical arm/hand meshes in its native `.nobody` interchange format.
3. `ci/native-to-glb.mjs` converts the exact source positions, normals, UVs, vertex colours and triangle indices into glTF 2.0. The connected shirt mesh is split into left/right sleeve panels; torso polygons are excluded from the first-person overlay.
4. Each arm is independently skinned. Both sides have shoulder, upper arm, elbow, forearm, wrist and palm chains plus separate thumb, index, middle, ring and little-finger chains. Each side currently contains 26 bones, including 19 individual finger joints.
5. `ci/validate-native-glb.mjs` checks the raw GLB and every vertex's four skin weights before optimization.
6. `ci/optimize-native-glb.mjs` welds/deduplicates, applies meshoptimizer simplification (42% target with a 0.002 error bound), and applies high-quality `EXT_meshopt_compression`.
7. `ci/validate-optimized-native-glb.mjs` checks the optimized GLB's four skinned meshes, two armatures, 26 joints per side, all finger chains, source vertex colours, triangle budget and 15 MiB delivery budget.
8. The optimized `model.glb` is downloaded into the browser build, copied to the same-origin `public/cincon-viewmodel/model.glb`, and loaded with Three.js GLTFLoader + MeshoptDecoder.

## Material notes

The upstream arm meshes carry spectral skin colour as vertex colours and geometric normals. The GLB intentionally does not pretend to contain image-based base-colour, normal or roughness maps. The T-shirt's left and right sleeve panels are each skinned to the matching armature so the cloth follows shoulder and upper-arm movement. The torso is excluded from the transparent first-person overlay.

## Runtime and acceptance

The native-source GLB is the default candidate in this feature branch. Use `?viewmodel=legacy` to force the older FPS-Arms fallback. If native GLB loading or rig validation fails, the loader logs the stage and falls back rather than claiming success. The procedural test rig remains available with `?arms=procedural`.

The model is not considered visually accepted until Chromium verifies:
- two natural arms in the lower corners, with no torso or face obstruction;
- both short sleeves attached to their corresponding arms;
- 26-joint skeletons and 19 independent finger joints on each side;
- visible guard, left/right punch, open-hand and recovery motion;
- non-zero hand/arm pixels on both screen sides at desktop and mobile aspect ratios.

## License and attribution

The anatomical mesh and shirt are taken from the MIT-licensed upstream Nobody Native repository. Keep its license and notices with any redistributed build.
