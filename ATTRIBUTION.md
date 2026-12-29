# Cinconlu Döv — third-party asset attribution

## First-person arms and hands

- **Asset:** “FPS AK-74m animations” — the arms mesh and its skin texture only. The AK-74M and magazine meshes are stripped before loading; no weapon is included in Cinconlu Döv.
- **Original creator:** Cransh (Sketchfab).
- **Source model:** https://sketchfab.com/3d-models/fps-ak-74m-animations-94be8385c402474cacd39bc096c6ca14
- **Source repository:** https://github.com/Ayush-Mohanty/FPS-Arms-3D
- **Asset license:** [Creative Commons Attribution 4.0 International (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/).
- **Changes:** weapon meshes/materials removed; the remaining arms mesh is used as a first-person hand/forearm overlay, with CMU motion-capture rotations retargeted to its armature.
- **Repository code:** Ayush Mohanty's repository is MIT-licensed; this does not replace the CC BY 4.0 license attached to the embedded Sketchfab model.

## Punch and strike motion

- **Motion source:** CMU Graphics Lab Motion Capture Database, https://mocap.cs.cmu.edu/
- **Conversion reference:** https://github.com/jordolang/battle-arena-3d/tree/main/source/tools/mocap
- **Use:** selected jab, cross, power, front-kick and roundhouse clips; the compact quaternion samples are retargeted to the first-person armature.
- **Dataset terms:** the referenced source project describes the CMU data as free for research and commercial use.

## Runtime renderer

- **Three.js:** https://github.com/mrdoob/three.js — MIT License, version 0.180.0.

## Reviewed but not included

- `emmalieker/anatomical-hand-model`: its CC BY-NC 4.0 license excludes commercial use, so it is not bundled.
- `J-Beardmore/FreeMotionPack1`: CC0, but the pack contains gestures rather than the punch/kick clips required here.
- The Fab “First Person Combat Fists” and “Hand to Hand set” listings are Unreal Engine assets; their advertised downloads are not native to this custom WebGPU runtime, so they are not copied into the site.
- `aungpyaenyein-21/boxing`: MIT code, but its README says its character/animation FBX files are Mixamo assets governed by Adobe's terms; those FBX files are not redistributed here.
