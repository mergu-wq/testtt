import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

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
  crop: { keptTriangles: number; removedTriangles: number };
  dispose(): void;
}

export interface LoadCinconViewModelOptions {
  url?: string;
  signal?: AbortSignal;
  /** Optional parent in the transparent first-person overlay scene. */
  parent?: THREE.Object3D;
}

const defaultModelUrl = (): string => typeof window !== 'undefined'
  ? new URL('cincon-viewmodel/model.glb', window.location.href).href
  : '/cincon-viewmodel/model.glb';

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
    ? /^(?:left|lefthand).*(?:thumb|index|middle|ring|little)\d+$/i
    : /^(?:right|righthand).*(?:thumb|index|middle|ring|little)\d+$/i;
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

// The first-person overlay must never render the character's chest, neck or head.
// Only shoulder caps, upper arms, forearms, hands and their individual digits survive.
const KEEP_FIRST_PERSON_ARMS = /^(?:left|right)(?:shoulder|arm|elbow|forearm|wrist|hand(?:thumb|index|middle|ring|pinky|little|finger)?\d*)$/i;
const DROP_BODY = /(?:head|neck|hips|spine|chest|upleg|thigh|leg|foot|toe|shoe|hair|eye|teeth)/i;

function attributeComponent(attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, vertex: number, component: number): number {
  switch (component) {
    case 0: return attribute.getX(vertex);
    case 1: return attribute.getY(vertex);
    case 2: return attribute.getZ(vertex);
    case 3: return attribute.getW(vertex);
    default: return 0;
  }
}

/**
 * Keep only triangles influenced by the left/right shoulder and arm chains.
 * The opponent remains the background target; no player torso is rendered in
 * this transparent overlay. The original skin skeleton and weights remain intact.
 */
export function cropCinconViewModelToArms(root: THREE.Object3D): { keptTriangles: number; removedTriangles: number } {
  let keptTriangles = 0;
  let removedTriangles = 0;
  let processedMeshes = 0;

  root.traverse((object) => {
    const mesh = object as THREE.SkinnedMesh;
    if (!mesh.isMesh) return;

    if (!mesh.visible) return;
    if (!mesh.isSkinnedMesh || !mesh.skeleton) {
      if (DROP_BODY.test(mesh.name)) mesh.visible = false;
      return;
    }

    const source = mesh.geometry;
    const positions = source.getAttribute('position');
    const joints = source.getAttribute('skinIndex');
    const weights = source.getAttribute('skinWeight');
    if (!positions || !joints || !weights || joints.itemSize < 4 || weights.itemSize < 4) {
      mesh.visible = false;
      return;
    }

    const allowedJoint = mesh.skeleton.bones.map((bone) => {
      const name = compactName(bone.name);
      return KEEP_FIRST_PERSON_ARMS.test(name) && !DROP_BODY.test(name);
    });
    if (!allowedJoint.some(Boolean)) {
      mesh.visible = false;
      return;
    }

    const vertexKeep = new Float32Array(positions.count);
    for (let vertex = 0; vertex < positions.count; vertex++) {
      let influence = 0;
      for (let slot = 0; slot < 4; slot++) {
        const jointIndex = Math.round(attributeComponent(joints, vertex, slot));
        const weight = Math.max(0, attributeComponent(weights, vertex, slot));
        if (allowedJoint[jointIndex]) influence += weight;
      }
      vertexKeep[vertex] = influence;
    }

    const sourceIndex = source.index;
    const indexCount = sourceIndex?.count ?? positions.count;
    const sourceGroups = source.groups.length ? source.groups : [{ start: 0, count: indexCount, materialIndex: 0 }];
    const byMaterial = new Map<number, number[]>();
    const getIndex = (at: number): number => sourceIndex ? sourceIndex.getX(at) : at;
    const materialFor = (at: number): number => sourceGroups.find((group) => at >= group.start && at < group.start + group.count)?.materialIndex ?? 0;

    for (let at = 0; at + 2 < indexCount; at += 3) {
      const a = getIndex(at), b = getIndex(at + 1), c = getIndex(at + 2);
      const sa = vertexKeep[a] ?? 0, sb = vertexKeep[b] ?? 0, sc = vertexKeep[c] ?? 0;
      const mean = (sa + sb + sc) / 3;
      if (Math.min(sa, sb, sc) < 0.12 || mean < 0.48) {
        removedTriangles++;
        continue;
      }
      const materialIndex = materialFor(at);
      const bucket = byMaterial.get(materialIndex) ?? [];
      bucket.push(a, b, c);
      byMaterial.set(materialIndex, bucket);
      keptTriangles++;
    }

    const retained = [...byMaterial.entries()];
    if (!retained.length) {
      mesh.visible = false;
      return;
    }

    const geometry = source.clone();
    geometry.setIndex(retained.flatMap(([, indices]) => indices));
    geometry.clearGroups();
    if (source.groups.length || (Array.isArray(mesh.material) && mesh.material.length > 1)) {
      let start = 0;
      for (const [materialIndex, indices] of retained) {
        geometry.addGroup(start, indices.length, materialIndex);
        start += indices.length;
      }
    }

    const bounds = new THREE.Box3();
    const used = new Set(retained.flatMap(([, indices]) => indices));
    for (const vertex of used) bounds.expandByPoint(new THREE.Vector3(
      positions.getX(vertex), positions.getY(vertex), positions.getZ(vertex)
    ));
    geometry.boundingBox = bounds;
    geometry.boundingSphere = new THREE.Sphere();
    bounds.getBoundingSphere(geometry.boundingSphere);
    mesh.geometry = geometry;
    mesh.frustumCulled = false;
    processedMeshes++;
  });

  if (!processedMeshes || !keptTriangles) {
    throw new Error('First-person arm crop found no shoulder/arm/hand triangles. Check Mixamo bone names and skin weights.');
  }
  return { keptTriangles, removedTriangles };
}

function configurePbr(root: THREE.Object3D): { meshCount: number; triangleCount: number } {
  let meshCount = 0;
  let triangleCount = 0;
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (!mesh.visible) return;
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


/**
 * Use the supplied short-sleeve tee variant as the player's first-person clothing.
 * The GLB contains optional outfit variants; only this tee and its skin mesh
 * should be visible in the cropped first-person scene.
 */
function applyFirstPersonTeeOutfit(root: THREE.Object3D): void {
  const visibility = new Map<string, boolean>([
    ['Body', false],
    ['Hair', false],
    ['Outfit_original', false],
    ['Skin_original', false],
    ['Outfit_formal', false],
    ['Skin_formal', false],
    ['Skin_shirt', false],
    ['Top_shirt', false],
    ['Top_tee', true],
    ['Skin_tee', true],
    ['Trousers', false],
    ['Shoes', false]
  ]);

  root.traverse((object) => {
    const visible = visibility.get(object.name);
    if (visible !== undefined) object.visible = visible;
    if (object.name !== 'Top_tee' || !(object as THREE.Mesh).isMesh) return;

    const mesh = object as THREE.Mesh;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const raw of materials) {
      const material = raw as THREE.MeshStandardMaterial;
      material.color.set('#29272b');
      material.roughness = Math.max(material.roughness || 0.82, 0.82);
      material.metalness = 0;
      material.needsUpdate = true;
    }
  });
}

export async function loadCinconViewModelV2(
  options: LoadCinconViewModelOptions = {}
): Promise<CinconViewModelV2> {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const url = options.url ?? defaultModelUrl();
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
  if (jointCount < 26) throw new Error('Native viewmodel rig is too small: expected 26 joints per arm, found ' + jointCount + '.');

  const materials: THREE.MeshStandardMaterial[] = [];
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (const item of (Array.isArray(mesh.material) ? mesh.material : [mesh.material])) {
      materials.push(item as THREE.MeshStandardMaterial);
    }
  });
  // Nobody Native supplies high-density sculpted geometry, spectral vertex
  // colours and per-vertex roughness/specular values rather than image maps.
  // The native GLB therefore intentionally uses vertex colours and standard
  // glTF normals; requiring Rocketbox texture maps here would reject valid data.
  let hasVertexColours = false;
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (mesh.isMesh && mesh.geometry.getAttribute('color')) hasVertexColours = true;
  });
  if (!materials.length || !hasVertexColours) {
    throw new Error('Native viewmodel is missing its source vertex-colour skin data.');
  }

  applyFirstPersonTeeOutfit(root);
  const crop = cropCinconViewModelToArms(root);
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
    crop,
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
