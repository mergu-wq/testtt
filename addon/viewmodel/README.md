# Native-source skinned first-person boxing viewmodel

This model is built from the original C++ geometry in [SamG-Coder/nobody-native](https://github.com/SamG-Coder/nobody-native). No fal, Meshy, Rocketbox, Sketchfab or third-party human model is used.

## Geometry source

- `native/body/arms.cpp`: continuous anatomical arm, palm, thumb and four-finger cages, with sculpted tendon relief, nail beds and spectral skin vertex colours.
- `native/body/shirt.cpp`: tailored shirt, shoulder yoke, sleeves, underarm seams and cloth relaxation.
- `native/body/assembly.cpp`: body-frame conventions and native assembly reference.

The C++ exporter calls the upstream shirt and arm functions directly. It does not substitute cylinders or recreate the anatomical mesh in JavaScript.

## Export and rig

1. CI compiles the upstream C++20 project with Node 24+, CMake, Vulkan shader tools and SPIR-V validation.
2. The upstream code exports one shirt mesh and two anatomical arm/hand meshes in its native `.nobody` interchange format.
3. `ci/native-to-glb.mjs` converts those exact vertex positions, normals, UVs, vertex colours and triangle indices into a binary glTF 2.0 file.
4. Each arm is independently skinned. Each side has a shoulder, upper arm, elbow, forearm, wrist and palm chain plus separate thumb, index, middle, ring and little-finger chains. The current armature has 26 joints per side.
5. `ci/validate-native-glb.mjs` checks GLB structure, both skins, all five finger chains per side and normalized vertex weights.
6. The resulting `model.glb` is uploaded as a GitHub Actions artifact.

The rig is authored as a native-source fit to the measured geometry. The upstream C++ source supplies the anatomical mesh; it does not itself contain a ready-made skeleton. Skin weights are generated from the source mesh positions and measured joint paths.

## Material notes

The upstream arm meshes carry spectral skin colour as vertex colours and geometric normals. The native GLB therefore does not pretend to contain image-based base-colour, normal or roughness maps. The shirt is split into left and right sleeve panels, and each sleeve is skinned to the corresponding armature so the cloth follows shoulder and upper-arm motion. The torso is excluded from the first-person overlay. Its materials use the source vertex colours. The current exporter preserves source vertex colours, normals and UVs; per-vertex roughness/specular values are not yet represented as separate glTF attributes.

## Runtime status

The native GLB conversion, two armatures, independently weighted finger chains and skinned sleeve panels are implemented in CI. Do not claim the model is active in the live game until the generated artifact has been consumed by the browser build, loaded by Three.js, and passed a visual test. Do not claim the finger deformations are visually accepted until the browser animation test has exercised them.

## Acceptance criteria

- Both arms attach at the short sleeves without floating fragments, black shoulder caps or seams through the skin.
- Each hand has five distinct digits and a thumb with independent joint chains.
- Left and right arms can be posed independently.
- The first-person crop never covers the opponent's face.
- Guard, jab, cross, hook and open-hand actions return smoothly to a stable guard pose.
- Desktop and mobile Chromium screenshots are visually inspected before production activation.
