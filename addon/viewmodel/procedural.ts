import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CinconHumanoidRig } from './rig.js';

export interface ProceduralBoxingArms {
  root: THREE.Group;
  rig: CinconHumanoidRig;
  dispose(): void;
}

type RingProfile = { t: number; rx: number; rz: number; ox?: number; oz?: number };

function hash(x: number, y: number, seed: number): number {
  let n = Math.imul(x ^ seed, 0x45d9f3b);
  n = Math.imul(n ^ (n >>> 16) ^ y, 0x45d9f3b);
  n ^= n >>> 16;
  return (n >>> 0) / 4294967295;
}

function makeTextureSet(seed: number, fabric: boolean, customBase?: [number, number, number]): {
  color: THREE.DataTexture;
  normal: THREE.DataTexture;
  roughness: THREE.DataTexture;
} {
  const size = 512;
  const pixels = size * size;
  const color = new Uint8Array(pixels * 4);
  const normal = new Uint8Array(pixels * 4);
  const roughness = new Uint8Array(pixels * 4);
  const height = new Float32Array(pixels);
  const base = customBase ?? (fabric ? [35, 37, 41] : [190, 143, 119]);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const fine = hash(x, y, seed);
      const broad = hash(x >> 3, y >> 3, seed ^ 0x51f2);
      const weave = fabric ? ((x % 4 === 0 ? 1 : 0) + (y % 4 === 0 ? 1 : 0)) : 0;
      const pore = !fabric && fine > 0.997 ? 1 : 0;
      const grain = (fine - 0.5) * (fabric ? 6 : 2.2) + (broad - 0.5) * (fabric ? 5 : 3.2);
      const shade = grain - pore * 16 + weave * 1.8;
      const wave = fabric ? Math.sin((x + seed) * 0.32) * 1.4 : Math.sin((x * 0.18 + y * 0.11)) * 1.5;
      color[i * 4] = Math.max(0, Math.min(255, base[0] + shade + wave));
      color[i * 4 + 1] = Math.max(0, Math.min(255, base[1] + shade + wave * 0.8));
      color[i * 4 + 2] = Math.max(0, Math.min(255, base[2] + shade + wave * 0.55));
      color[i * 4 + 3] = 255;
      height[i] = (fine - 0.5) * (fabric ? 0.018 : 0.0022) - pore * 0.004 + weave * 0.0015;
      const r = fabric ? 218 + (fine - 0.5) * 18 : 170 + (fine - 0.5) * 28 - pore * 6;
      roughness[i * 4] = Math.max(0, Math.min(255, r));
      roughness[i * 4 + 1] = roughness[i * 4];
      roughness[i * 4 + 2] = roughness[i * 4];
      roughness[i * 4 + 3] = 255;
    }
  }

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const left = height[y * size + (x + size - 1) % size];
      const right = height[y * size + (x + 1) % size];
      const up = height[((y + size - 1) % size) * size + x];
      const down = height[((y + 1) % size) * size + x];
      const dx = (right - left) * (fabric ? 180 : 135);
      const dy = (down - up) * (fabric ? 180 : 135);
      const nx = -dx, ny = -dy, nz = 1;
      const inv = 1 / Math.hypot(nx, ny, nz);
      normal[i * 4] = Math.round((nx * inv * 0.5 + 0.5) * 255);
      normal[i * 4 + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255);
      normal[i * 4 + 2] = Math.round((nz * inv * 0.5 + 0.5) * 255);
      normal[i * 4 + 3] = 255;
    }
  }

  const texture = (data: Uint8Array, colorSpace: THREE.ColorSpace): THREE.DataTexture => {
    const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    tex.anisotropy = 4;
    tex.colorSpace = colorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  return {
    color: texture(color, THREE.SRGBColorSpace),
    normal: texture(normal, THREE.NoColorSpace),
    roughness: texture(roughness, THREE.NoColorSpace)
  };
}

function makeMaterial(seed: number, fabric: boolean, fabricBase?: [number, number, number]): THREE.MeshPhysicalMaterial {
  const maps = makeTextureSet(seed, fabric, fabricBase);
  return new THREE.MeshPhysicalMaterial({
    name: fabric ? 'cincon-jersey-cotton' : 'cincon-natural-skin',
    color: 0xffffff,
    map: maps.color,
    normalMap: maps.normal,
    normalScale: new THREE.Vector2(fabric ? 0.20 : 0.10, fabric ? 0.20 : 0.10),
    roughnessMap: maps.roughness,
    roughness: fabric ? 0.91 : 0.64,
    metalness: 0,
    clearcoat: fabric ? 0.015 : 0.035,
    clearcoatRoughness: 0.72,
    sheen: fabric ? 0.12 : 0.025,
    sheenRoughness: 0.9,
    side: THREE.DoubleSide
  });
}

function interpolateProfile(profiles: RingProfile[], t: number): RingProfile {
  let i = 0;
  while (i < profiles.length - 2 && t > profiles[i + 1].t) i++;
  const a = profiles[i], b = profiles[i + 1];
  const f = THREE.MathUtils.clamp((t - a.t) / Math.max(1e-5, b.t - a.t), 0, 1);
  const smooth = f * f * (3 - 2 * f);
  return {
    t,
    rx: THREE.MathUtils.lerp(a.rx, b.rx, smooth),
    rz: THREE.MathUtils.lerp(a.rz, b.rz, smooth),
    ox: THREE.MathUtils.lerp(a.ox ?? 0, b.ox ?? 0, smooth),
    oz: THREE.MathUtils.lerp(a.oz ?? 0, b.oz ?? 0, smooth)
  };
}

/** Smooth elliptical anatomical loft, running from the shoulder/wrist toward local -Y. */
function makeLoft(length: number, profiles: RingProfile[], radial = 48, longitudinal = 56): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let row = 0; row <= longitudinal; row++) {
    const t = row / longitudinal;
    const p = interpolateProfile(profiles, t);
    for (let col = 0; col <= radial; col++) {
      const angle = (col / radial) * Math.PI * 2;
      positions.push(
        (p.ox ?? 0) + Math.cos(angle) * p.rx,
        -t * length,
        (p.oz ?? 0) + Math.sin(angle) * p.rz
      );
      uvs.push(col / radial, t);
    }
  }
  const stride = radial + 1;
  for (let row = 0; row < longitudinal; row++) {
    for (let col = 0; col < radial; col++) {
      const a = row * stride + col;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }
  const startCenter = positions.length / 3;
  positions.push(0, 0, 0);
  uvs.push(0.5, 0);
  const endProfile = interpolateProfile(profiles, 1);
  const endCenter = positions.length / 3;
  positions.push(endProfile.ox ?? 0, -length, endProfile.oz ?? 0);
  uvs.push(0.5, 1);
  for (let col = 0; col < radial; col++) {
    indices.push(startCenter, col + 1, col);
    const a = longitudinal * stride + col;
    indices.push(endCenter, a, a + 1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

function addMesh(parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, name: string): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.frustumCulled = false;
  parent.add(mesh);
  return mesh;
}

function addSoftForm(parent: THREE.Object3D, material: THREE.Material, name: string,
  position: THREE.Vector3, scale: THREE.Vector3, segments = 32): THREE.Mesh {
  const mesh = addMesh(parent, new THREE.SphereGeometry(1, segments, Math.max(16, Math.floor(segments * 0.65))), material, name);
  mesh.position.copy(position);
  mesh.scale.copy(scale);
  return mesh;
}

function addCurve(parent: THREE.Object3D, points: THREE.Vector3[], radius: number, material: THREE.Material, name: string): void {
  const curve = new THREE.CatmullRomCurve3(points);
  addMesh(parent, new THREE.TubeGeometry(curve, 28, radius, 7, false), material, name);
}


/**
 * Merge static surfaces that share a parent bone and material. Their local transforms
 * are baked into the merged geometry, so the bone still drives the whole anatomical
 * section while the renderer issues far fewer draw calls.
 */
function mergeBoneDrawCalls(root: THREE.Group): number {
  const bones: THREE.Bone[] = [];
  root.traverse((object) => {
    if ((object as THREE.Bone).isBone) bones.push(object as THREE.Bone);
  });
  let mergedGroups = 0;
  for (const bone of bones) {
    const byMaterial = new Map<THREE.Material, THREE.Mesh[]>();
    for (const child of [...bone.children]) {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh || !mesh.geometry?.getAttribute('position')) continue;
      const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      const items = byMaterial.get(material) ?? [];
      items.push(mesh);
      byMaterial.set(material, items);
    }
    for (const [material, meshes] of byMaterial) {
      if (meshes.length < 2) continue;
      const transformed = meshes.map((mesh) => {
        mesh.updateMatrix();
        const geometry = mesh.geometry.clone();
        geometry.applyMatrix4(mesh.matrix);
        return geometry;
      });
      const merged = mergeGeometries(transformed, false);
      for (const geometry of transformed) geometry.dispose();
      if (!merged) continue;
      merged.computeBoundingBox();
      merged.computeBoundingSphere();
      const replacement = new THREE.Mesh(merged, material);
      replacement.name = 'merged-' + bone.name + '-' + material.name;
      replacement.frustumCulled = false;
      replacement.castShadow = false;
      replacement.receiveShadow = false;
      bone.add(replacement);
      for (const mesh of meshes) {
        bone.remove(mesh);
        mesh.geometry.dispose();
      }
      mergedGroups++;
    }
  }
  root.updateMatrixWorld(true);
  return mergedGroups;
}

function makeFingerFrame(side: 'L' | 'R'): THREE.Quaternion {
  const localX = new THREE.Vector3(0, -1, 0);
  const localZ = new THREE.Vector3(side === 'L' ? -1 : 1, 0, 0);
  const localY = localZ.clone().cross(localX).normalize();
  const basis = new THREE.Matrix4().makeBasis(localX, localY, localZ);
  return new THREE.Quaternion().setFromRotationMatrix(basis);
}

function makeThumbFrame(side: 'L' | 'R'): THREE.Quaternion {
  const direction = new THREE.Vector3(side === 'L' ? 1 : -1, 0.2, 0).normalize();
  const curlAxis = direction.clone().cross(new THREE.Vector3(0, 0, 1)).normalize();
  const normal = direction.clone().cross(curlAxis).normalize();
  const basis = new THREE.Matrix4().makeBasis(direction, curlAxis, normal);
  return new THREE.Quaternion().setFromRotationMatrix(basis);
}

function makeDigit(
  hand: THREE.Bone,
  side: 'L' | 'R',
  digit: 'Index' | 'Middle' | 'Ring' | 'Pinky' | 'Thumb',
  lengths: number[],
  radius: number,
  position: THREE.Vector3,
  flexJoints: THREE.Bone[],
  skin: THREE.Material,
  nail: THREE.Material
): void {
  const root = new THREE.Bone();
  root.name = 'mixamorig' + (side === 'L' ? 'Left' : 'Right') + 'Hand' + digit + '1';
  root.position.copy(position);
  root.quaternion.copy(digit === 'Thumb' ? makeThumbFrame(side) : makeFingerFrame(side));
  hand.add(root);
  let joint = root;

  lengths.forEach((length, index) => {
    const segmentIndex = index + 1;
    if (segmentIndex > 1) {
      const child = new THREE.Bone();
      child.name = 'mixamorig' + (side === 'L' ? 'Left' : 'Right') + 'Hand' + digit + segmentIndex;
      child.position.set(lengths[index - 1], 0, 0);
      joint.add(child);
      joint = child;
    }
    flexJoints.push(joint);

    const capsule = new THREE.CapsuleGeometry(
      radius * (index === 0 ? 1.02 : index === 1 ? 0.9 : 0.78),
      Math.max(0.004, length - 2 * radius),
      6,
      12
    );
    capsule.rotateZ(-Math.PI / 2);
    const segment = addMesh(joint, capsule, skin, 'digit-' + digit.toLowerCase() + '-' + segmentIndex);
    segment.position.x = length * 0.5;

    addSoftForm(
      joint, skin, 'digit-joint-' + digit.toLowerCase() + '-' + segmentIndex,
      new THREE.Vector3(length, 0, 0),
      new THREE.Vector3(radius * 0.96, radius * 0.9, radius * 0.96), 16
    );

    if (segmentIndex === lengths.length) {
      addSoftForm(
        joint, nail, 'nail-' + digit.toLowerCase(),
        new THREE.Vector3(length * 0.63, -radius * 0.74, 0),
        new THREE.Vector3(length * 0.23, radius * 0.66, Math.max(0.0012, radius * 0.12)), 18
      );
    }
  });
}

function createHand(hand: THREE.Bone, side: 'L' | 'R', flexJoints: THREE.Bone[],
  skin: THREE.Material, nail: THREE.Material, crease: THREE.Material): void {
  addSoftForm(hand, skin, 'palm-mass', new THREE.Vector3(0, -0.066, 0.008),
    new THREE.Vector3(0.078, 0.105, 0.043), 48);
  addSoftForm(hand, skin, 'dorsal-hand-arch', new THREE.Vector3(0, -0.078, 0.026),
    new THREE.Vector3(0.068, 0.082, 0.025), 36);
  addSoftForm(hand, skin, 'wrist-transition', new THREE.Vector3(0, -0.012, 0),
    new THREE.Vector3(0.043, 0.038, 0.036), 28);

  const x = [-0.047, -0.016, 0.016, 0.047];
  const lengths = [0.045, 0.052, 0.049, 0.041];
  const radii = [0.0105, 0.011, 0.010, 0.0088];
  const names = ['Index', 'Middle', 'Ring', 'Pinky'] as const;
  for (let i = 0; i < names.length; i++) {
    const rootPosition = new THREE.Vector3(x[i], -0.12, 0.028 - Math.abs(i - 1.5) * 0.0015);
    makeDigit(hand, side, names[i], [lengths[i], lengths[i] * 0.72, lengths[i] * 0.58],
      radii[i], rootPosition, flexJoints, skin, nail);
    addSoftForm(hand, skin, 'knuckle-pad-' + names[i].toLowerCase(),
      new THREE.Vector3(x[i], -0.123, 0.035),
      new THREE.Vector3(radii[i] * 1.22, radii[i] * 1.45, radii[i] * 0.9), 18);
  }

  const thumbX = side === 'L' ? -0.066 : 0.066;
  makeDigit(hand, side, 'Thumb', [0.043, 0.034, 0.026], 0.0135,
    new THREE.Vector3(thumbX, -0.052, 0.012), flexJoints, skin, nail);

  // Fine extensor relief and restrained joint creases make the hand read as anatomy, not a mitten.
  for (let i = 0; i < 4; i++) {
    const xx = x[i] * 0.92;
    addCurve(hand, [
      new THREE.Vector3(xx * 0.28, -0.018, 0.049),
      new THREE.Vector3(xx * 0.56, -0.057, 0.050),
      new THREE.Vector3(xx * 0.82, -0.096, 0.047),
      new THREE.Vector3(xx, -0.119, 0.043)
    ], 0.0017, skin, 'hand-extensor-' + i);
  }
  addCurve(hand, [
    new THREE.Vector3(-0.055, -0.089, 0.055),
    new THREE.Vector3(-0.024, -0.101, 0.056),
    new THREE.Vector3(0.012, -0.104, 0.056),
    new THREE.Vector3(0.045, -0.091, 0.052)
  ], 0.0011, crease, 'metacarpal-crease');
}

function createArmSide(root: THREE.Group, side: 'L' | 'R', skin: THREE.Material,
  fabric: THREE.Material, nail: THREE.Material, crease: THREE.Material): {
  upper: THREE.Bone; fore: THREE.Bone; hand: THREE.Bone; fingers: THREE.Bone[];
} {
  const sign = side === 'L' ? -1 : 1;
  const upperLength = 0.39;
  const foreLength = 0.36;
  const shoulder = new THREE.Bone();
  shoulder.name = side === 'L' ? 'mixamorigLeftArm' : 'mixamorigRightArm';
  shoulder.position.set(sign * 0.40, 0.16, -0.08);

  const forearm = new THREE.Bone();
  forearm.name = side === 'L' ? 'mixamorigLeftForeArm' : 'mixamorigRightForeArm';
  forearm.position.set(0, -upperLength, 0);
  shoulder.add(forearm);

  const hand = new THREE.Bone();
  hand.name = side === 'L' ? 'mixamorigLeftHand' : 'mixamorigRightHand';
  hand.position.set(0, -foreLength, 0);
  forearm.add(hand);
  root.add(shoulder);

  const upperProfiles: RingProfile[] = [
    { t: 0, rx: 0.073, rz: 0.073, ox: 0, oz: 0 },
    { t: 0.16, rx: 0.091, rz: 0.082, ox: 0.003, oz: -0.004 },
    { t: 0.34, rx: 0.096, rz: 0.084, ox: 0.002, oz: 0.001 },
    { t: 0.54, rx: 0.087, rz: 0.078, ox: -0.003, oz: 0.002 },
    { t: 0.78, rx: 0.069, rz: 0.066, ox: -0.002, oz: 0.002 },
    { t: 1, rx: 0.061, rz: 0.058, ox: 0, oz: 0 }
  ];
  addMesh(shoulder, makeLoft(upperLength, upperProfiles, 56, 68), skin, 'upper-arm-anatomical-' + side);

  const sleeveProfiles: RingProfile[] = [
    { t: 0, rx: 0.079, rz: 0.079 },
    { t: 0.18, rx: 0.095, rz: 0.087, ox: 0.003, oz: -0.004 },
    { t: 0.52, rx: 0.096, rz: 0.087, ox: 0.002, oz: 0.001 },
    { t: 0.88, rx: 0.078, rz: 0.074 },
    { t: 1, rx: 0.076, rz: 0.072 }
  ];
  const sleeveLength = upperLength * 0.37;
  addMesh(shoulder, makeLoft(sleeveLength, sleeveProfiles, 48, 32), fabric, 'galatasaray-cotton-short-sleeve-' + side);
  const cuff = new THREE.Mesh(
    new THREE.TorusGeometry(0.075, 0.0042, 10, 52),
    fabric
  );
  cuff.name = 'rolled-cotton-sleeve-hem-' + side;
  cuff.rotation.x = Math.PI / 2;
  cuff.position.set(0, -sleeveLength, 0);
  shoulder.add(cuff);

  const foreProfiles: RingProfile[] = [
    { t: 0, rx: 0.062, rz: 0.059 },
    { t: 0.16, rx: 0.073, rz: 0.067, ox: -0.003, oz: 0.004 },
    { t: 0.36, rx: 0.075, rz: 0.069, ox: -0.003, oz: 0.006 },
    { t: 0.56, rx: 0.065, rz: 0.061, ox: 0.002, oz: 0.003 },
    { t: 0.78, rx: 0.049, rz: 0.047, ox: 0.002, oz: 0.001 },
    { t: 1, rx: 0.039, rz: 0.039 }
  ];
  addMesh(forearm, makeLoft(foreLength, foreProfiles, 56, 68), skin, 'forearm-anatomical-' + side);

  // Wrist styloids, subtle extensor tendons and a faint superficial vein.
  addSoftForm(forearm, skin, 'wrist-ulnar-head-' + side, new THREE.Vector3(-0.031, -0.337, 0.006),
    new THREE.Vector3(0.012, 0.017, 0.013), 18);
  addSoftForm(forearm, skin, 'wrist-radial-head-' + side, new THREE.Vector3(0.031, -0.333, 0.006),
    new THREE.Vector3(0.011, 0.015, 0.012), 18);
  addCurve(forearm, [
    new THREE.Vector3(-0.012, -0.045, 0.052),
    new THREE.Vector3(-0.009, -0.13, 0.064),
    new THREE.Vector3(0.002, -0.23, 0.054),
    new THREE.Vector3(0.011, -0.31, 0.042)
  ], 0.0021, skin, 'forearm-extensor-tendon-' + side);
  addCurve(forearm, [
    new THREE.Vector3(0.033, -0.10, 0.035),
    new THREE.Vector3(0.034, -0.18, 0.044),
    new THREE.Vector3(0.023, -0.27, 0.038)
  ], 0.0013, crease, 'superficial-vein-' + side);

  const fingers: THREE.Bone[] = [];
  createHand(hand, side, fingers, skin, nail, crease);
  return { upper: shoulder, fore: forearm, hand, fingers };
}

/** Build both first-person arms, skin, cotton sleeves and independent finger joints without an external model file. */
export function createProceduralBoxingArms(): ProceduralBoxingArms {
  const root = new THREE.Group();
  root.name = 'cincon-procedural-human-arms';
  const skin = makeMaterial(0x2a71, false);
  const leftFabric = makeMaterial(0x19c3, true, [184, 8, 42]);
  const rightFabric = makeMaterial(0x19c4, true, [239, 187, 0]);
  const nail = new THREE.MeshPhysicalMaterial({
    name: 'natural-fingernail',
    color: 0xe4b9a7,
    roughness: 0.48,
    metalness: 0,
    clearcoat: 0.08
  });
  const crease = new THREE.MeshStandardMaterial({
    name: 'subtle-skin-fold',
    color: 0x9e6a5b,
    roughness: 0.82,
    transparent: true,
    opacity: 0.24,
    depthWrite: false
  });

  const left = createArmSide(root, 'L', skin, leftFabric, nail, crease);
  const right = createArmSide(root, 'R', skin, rightFabric, nail, crease);
  const mergedDrawGroups = mergeBoneDrawCalls(root);
  root.userData.mergedDrawGroups = mergedDrawGroups;
  root.userData.renderMeshCount = (() => { let count = 0; root.traverse((object) => { if ((object as THREE.Mesh).isMesh) count++; }); return count; })();
  root.updateMatrixWorld(true);

  let disposed = false;
  return {
    root,
    rig: {
      left: { upperArm: left.upper, forearm: left.fore, hand: left.hand },
      right: { upperArm: right.upper, forearm: right.fore, hand: right.hand },
      leftFingerJoints: left.fingers,
      rightFingerJoints: right.fingers
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      const geometries = new Set<THREE.BufferGeometry>();
      const materials = new Set<THREE.Material>();
      const textures = new Set<THREE.Texture>();
      root.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh) return;
        geometries.add(mesh.geometry);
        for (const material of (Array.isArray(mesh.material) ? mesh.material : [mesh.material])) {
          materials.add(material);
          const physical = material as THREE.MeshPhysicalMaterial;
          for (const texture of [physical.map, physical.normalMap, physical.roughnessMap]) {
            if (texture) textures.add(texture);
          }
        }
      });
      root.removeFromParent();
      for (const geometry of geometries) geometry.dispose();
      for (const material of materials) material.dispose();
      for (const texture of textures) texture.dispose();
    }
  };
}
