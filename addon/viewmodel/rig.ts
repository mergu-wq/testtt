import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';

export type CinconRigSide = 'left' | 'right';
export type CinconRigSegment = 'upperArm' | 'forearm' | 'hand';

export interface CinconHumanoidRig {
  left: Record<CinconRigSegment, THREE.Bone>;
  right: Record<CinconRigSegment, THREE.Bone>;
  leftFingerJoints: THREE.Bone[];
  rightFingerJoints: THREE.Bone[];
}

export interface CinconViewModelV2 {
  gltf: GLTF;
  root: THREE.Group;
  rig: CinconHumanoidRig;
  meshCount: number;
  triangleCount: number;
  dispose(): void;
}

export interface LoadCinconViewModelOptions {
  url?: string;
  signal?: AbortSignal;
  /** Optional parent in the transparent first-person overlay scene. */
  parent?: THREE.Object3D;
}

const DEFAULT_URL = new URL('/cincon-viewmodel/model.glb', window.location.href).href;

const BONE_ALIASES: Record<CinconRigSide, Record<CinconRigSegment, string[]>> = {
  left: {
    upperArm: ['LeftArm', 'mixamorigLeftArm', 'upper_arm.L', 'UpperArm_L', 'Arm_L'],
    forearm: ['LeftForeArm', 'LeftLowerArm', 'mixamorigLeftForeArm', 'forearm.L', 'Forearm_L'],
    hand: ['LeftHand', 'mixamorigLeftHand', 'hand.L', 'Hand_L']
  },
  right: {
    upperArm: ['RightArm', 'mixamorigRightArm', 'upper_arm.R', 'UpperArm_R', 'Arm_R'],
    forearm: ['RightForeArm', 'RightLowerArm', 'mixamorigRightForeArm', 'forearm.R', 'Forearm_R'],
    hand: ['RightHand', 'mixamorigRightHand', 'hand.R', 'Hand_R']
  }
};

function compactName(name: string): string {
  return name.toLowerCase().replace(/mixamorig/g, '').replace(/[^a-z0-9]/g, '');
}

function allBones(root: THREE.Object3D): THREE.Bone[] {
  const bones = new Set<THREE.Bone>();
  root.traverse((object) => {
    if ((object as THREE.Bone).isBone) bones.add(object as THREE.Bone);
    const skeleton = (object as THREE.SkinnedMesh).skeleton;
    for (const bone of skeleton?.bones ?? []) bones.add(bone);
  });
  return [...bones];
}

function resolveBone(bones: THREE.Bone[], aliases: string[]): THREE.Bone {
  const accepted = new Set(aliases.map(compactName));
  const found = bones.find((bone) => accepted.has(compactName(bone.name)));
  if (!found) throw new Error('Viewmodel rig is missing required joint: ' + aliases.join(' / '));
  return found;
}

function resolveRig(root: THREE.Object3D): CinconHumanoidRig {
  const bones = allBones(root);
  const side = (value: CinconRigSide): Record<CinconRigSegment, THREE.Bone> => ({
    upperArm: resolveBone(bones, BONE_ALIASES[value].upperArm),
    forearm: resolveBone(bones, BONE_ALIASES[value].forearm),
    hand: resolveBone(bones, BONE_ALIASES[value].hand)
  });
  const fingerPattern = (side: CinconRigSide): RegExp => side === 'left'
    ? /(lefthand|handl).*(thumb|index|middle|ring|pinky|little|finger)|(thumb|index|middle|ring|pinky|little|finger).*(left|handl|l$)/i
    : /(righthand|handr).*(thumb|index|middle|ring|pinky|little|finger)|(thumb|index|middle|ring|pinky|little|finger).*(right|handr|r$)/i;
  const names = (bone: THREE.Bone): string => compactName(bone.name);
  const leftHand = side('left').hand;
  const rightHand = side('right').hand;
  const leftFingerJoints = bones.filter((bone) => fingerPattern('left').test(names(bone)));
  const rightFingerJoints = bones.filter((bone) => fingerPattern('right').test(names(bone)));
  if (leftFingerJoints.length < 10 || rightFingerJoints.length < 10) {
    throw new Error('Viewmodel rig needs at least 10 identifiable finger joints per hand; found ' +
      leftFingerJoints.length + ' left and ' + rightFingerJoints.length + ' right.');
  }
  return { left: { ...side('left'), hand: leftHand }, right: { ...side('right'), hand: rightHand }, leftFingerJoints, rightFingerJoints };
}

function configurePbr(root: THREE.Object3D): { meshCount: number; triangleCount: number } {
  let meshCount = 0;
  let triangleCount = 0;
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    meshCount++;
    const position = mesh.geometry.getAttribute('position');
    if (position) triangleCount += mesh.geometry.index
      ? mesh.geometry.index.count / 3
      : position.count / 3;
    mesh.frustumCulled = false;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const item of materials) {
      const material = item as THREE.MeshStandardMaterial;
      if (material.map) material.map.colorSpace = THREE.SRGBColorSpace;
      if (material.normalMap) material.normalMap.colorSpace = THREE.NoColorSpace;
      if (material.roughnessMap) material.roughnessMap.colorSpace = THREE.NoColorSpace;
      if (material.metalnessMap) material.metalnessMap.colorSpace = THREE.NoColorSpace;

      const materialName = material.name.toLowerCase();
      material.metalness = 0;
      if (/(skin|flesh|body)/i.test(materialName)) {
        material.roughness = Math.max(material.roughness, 0.52);
      } else if (/(shirt|cloth|fabric|cotton)/i.test(materialName)) {
        material.roughness = Math.max(material.roughness, 0.82);
      }
      material.needsUpdate = true;
    }
  });
  if (!meshCount) throw new Error('Viewmodel GLB contains no visible meshes.');
  return { meshCount, triangleCount };
}

export async function loadCinconViewModelV2(
  options: LoadCinconViewModelOptions = {}
): Promise<CinconViewModelV2> {
  const loader = new GLTFLoader();
  const url = options.url ?? DEFAULT_URL;
  let gltf: GLTF;
  try {
    gltf = await loader.loadAsync(url);
  } catch (error) {
    console.error('[CINCON_VIEWMODEL_V2_LOAD]', url, error);
    throw error;
  }
  if (options.signal?.aborted) throw new DOMException('Viewmodel load aborted.', 'AbortError');

  const root = gltf.scene;
  const skinnedMeshes: THREE.SkinnedMesh[] = [];
  root.traverse((object) => {
    const mesh = object as THREE.SkinnedMesh;
    if (mesh.isSkinnedMesh) skinnedMeshes.push(mesh);
  });
  if (!skinnedMeshes.length) throw new Error('Viewmodel GLB must contain a skinned human mesh.');
  const jointCount = Math.max(0, ...skinnedMeshes.map((mesh) => mesh.skeleton?.bones.length ?? 0));
  if (jointCount < 35) throw new Error('Viewmodel rig is too small: expected at least 35 joints, found ' + jointCount + '.');

  const materials: THREE.MeshStandardMaterial[] = [];
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (const item of (Array.isArray(mesh.material) ? mesh.material : [mesh.material])) {
      materials.push(item as THREE.MeshStandardMaterial);
    }
  });
  if (!materials.length || !materials.some((material) => Boolean(material.map))) {
    throw new Error('Viewmodel needs at least one textured PBR material with a base-colour map.');
  }
  if (!materials.some((material) => Boolean(material.normalMap))) {
    throw new Error('Viewmodel is missing a tangent-space normal map.');
  }
  if (!materials.some((material) => Boolean(material.roughnessMap))) {
    throw new Error('Viewmodel is missing PBR roughness information.');
  }

  const rig = resolveRig(root);
  const quality = configurePbr(root);
  if (options.parent) options.parent.add(root);

  const ownedTextures = new Set<THREE.Texture>();
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (const material of (Array.isArray(mesh.material) ? mesh.material : [mesh.material])) {
      const value = material as THREE.MeshStandardMaterial;
      for (const texture of [value.map, value.normalMap, value.roughnessMap, value.metalnessMap, value.aoMap, value.emissiveMap]) {
        if (texture) ownedTextures.add(texture);
      }
    }
  });

  let disposed = false;
  return {
    gltf,
    root,
    rig,
    meshCount: quality.meshCount,
    triangleCount: quality.triangleCount,
    dispose(): void {
      if (disposed) return;
      disposed = true;
      root.removeFromParent();
      root.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.geometry.dispose();
        for (const material of (Array.isArray(mesh.material) ? mesh.material : [mesh.material])) material.dispose();
      });
      for (const texture of ownedTextures) texture.dispose();
    }
  };
}
