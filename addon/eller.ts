import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MOCAP, MOCAP_FPS } from './mocap.js';
import { loadCinconViewModelV2, type CinconHumanoidRig, type CinconViewModelV2 } from './viewmodel/rig.js';
import { createProceduralBoxingArms, type ProceduralBoxingArms } from './viewmodel/procedural.js';

export type CinconHandSide = 'L' | 'R';
export type CinconMove = 'left' | 'right' | 'slap' | 'kick' | 'head' | 'nose';
export interface CinconArmsController {
  hit(move: CinconMove, side: CinconHandSide, onImpact?: () => void): void;
  visible(show: boolean): void;
  dispose(): void;
  readonly state: 'loading' | 'ready' | 'failed';
  readonly debug?: Record<string, unknown>;
}
declare global {
  interface Window {
    __cinconArms?: { state: string; lastMove: string; model: string; error?: string; stage?: string; errorDetail?: string; debug?: Record<string, unknown>; showTest?: (show: boolean) => void; samplePixelCoverage?: () => { width: number; height: number; visiblePixels: number; leftVisiblePixels: number; rightVisiblePixels: number; maxAlpha: number }; renderFrames?: number; rendering?: boolean; renderStallRecoveries?: number; renderLoopRestarts?: number; guardMode?: string; guardLeftNdc?: number[]; guardRightNdc?: number[]; guardLeftTargetNdc?: number[]; guardRightTargetNdc?: number[]; guardLeftTipNdc?: number[]; guardRightTipNdc?: number[]; guardLeftControlNdc?: number[]; guardRightControlNdc?: number[]; guardLeftWristBaseNdc?: number[]; guardRightWristBaseNdc?: number[]; guardLeftShoulderNdc?: number[]; guardRightShoulderNdc?: number[]; guardLeftElbowNdc?: number[]; guardRightElbowNdc?: number[]; guardLeftElbowAngle?: number; guardRightElbowAngle?: number; guardLeftFistAlignmentDeg?: number; guardRightFistAlignmentDeg?: number; guardFistCurl?: number; guardReachFallback?: boolean; fallbackFrameCount?: number; lastFrameScheduler?: string; animationState?: 'idle' | 'playing' | 'recovering'; clipCompleted?: boolean; recoveryComplete?: boolean; recoveryProgress?: number; restPoseError?: number; lastRenderAt?: number; hitTest?: (move: CinconMove, side: CinconHandSide, onImpact?: () => void) => void; animationFrames?: number; poseDelta?: number; animationProgress?: number; activeClip?: string; impactFired?: boolean; impactExpected?: number; impactActual?: number; impactError?: number; impactAnimationActual?: number; impactAnimationError?: number; impactSource?: 'frame' | 'timer' | 'end' };
  }
}

const ASSET_ROOT = new URL('cincon-arms/', window.location.href).href;
const JOINT_STRIDE = 49; // 12 quaternions + one hip lift, Int16 packed.
type ClipName = keyof typeof MOCAP;
type Clip = { n: number; data: Float32Array; duration: number; impactTime: number };
type ArmBones = {
  armL: THREE.Bone;
  armR: THREE.Bone;
  armEndL: THREE.Bone;
  armEndR: THREE.Bone;
  handControlL: THREE.Bone;
  handControlR: THREE.Bone;
  upperL: THREE.Bone;
  foreL: THREE.Bone;
  upperR: THREE.Bone;
  foreR: THREE.Bone;
  handL: THREE.Bone;
  handR: THREE.Bone;
  fingersL: THREE.Object3D[];
  fingersR: THREE.Object3D[];
};
type BasePose = Map<THREE.Object3D, THREE.Quaternion>;
type RunningMove = { name: ClipName; time: number; side: CinconHandSide; openPalm: boolean; speed: number; impactTime: number; impactTriggered: boolean; impactTimer?: number; startedAt: number; onImpact?: () => void };

const decoded = new Map<ClipName, Clip>();
function decodeClip(name: ClipName): Clip {
  const cached = decoded.get(name);
  if (cached) return cached;
  const source = MOCAP[name];
  const binary = atob(source.data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const raw = new Int16Array(bytes.buffer);
  const values = new Float32Array(raw.length);
  for (let i = 0; i < raw.length; i++) values[i] = raw[i] / (i % JOINT_STRIDE === JOINT_STRIDE - 1 ? 10000 : 32767);
  const duration = (source.n - 1) / MOCAP_FPS;
  // The CMU bake stores the contact point in seconds relative to the extracted clip.
  const impactTime = 'hit' in source && typeof source.hit === 'number' ? source.hit : duration * 0.55;
  if (!(impactTime >= 0 && impactTime <= duration)) throw new Error(`Invalid CMU impact time for ${name}: ${impactTime}s / ${duration}s`);
  const clip = { n: source.n, data: values, duration, impactTime };
  decoded.set(name, clip);
  return clip;
}

function sampleQuaternion(clip: Clip, frame: number, joint: number, out: THREE.Quaternion): THREE.Quaternion {
  const f = Math.max(0, Math.min(clip.n - 1, frame));
  const aFrame = Math.floor(f);
  const bFrame = Math.min(clip.n - 1, aFrame + 1);
  const w = f - aFrame;
  const offsetA = aFrame * JOINT_STRIDE + joint * 4;
  const offsetB = bFrame * JOINT_STRIDE + joint * 4;
  const d = clip.data;
  let sign = 1;
  if (d[offsetA] * d[offsetB] + d[offsetA + 1] * d[offsetB + 1] + d[offsetA + 2] * d[offsetB + 2] + d[offsetA + 3] * d[offsetB + 3] < 0) sign = -1;
  const x = d[offsetA] * (1 - w) + sign * d[offsetB] * w;
  const y = d[offsetA + 1] * (1 - w) + sign * d[offsetB + 1] * w;
  const z = d[offsetA + 2] * (1 - w) + sign * d[offsetB + 2] * w;
  const q = d[offsetA + 3] * (1 - w) + sign * d[offsetB + 3] * w;
  return out.set(x, y, z, q).normalize();
}

function getRigNode(root: THREE.Object3D, name: string): THREE.Object3D | undefined {
  // GLTFLoader normalizes Blender names by dropping dots (e.g. Bone_L.004_017
  // becomes Bone_L004_017). Try the source spelling and its normalized alias.
  const aliases = new Set([name, name.replace(/\./g, '')]);
  for (const alias of aliases) {
    const node = root.getObjectByName(alias);
    if (node) return node;
  }
  let found: THREE.Object3D | undefined;
  root.traverse((object) => {
    if (found) return;
    // Some glTF joints are easiest to retrieve through the SkinnedMesh skeleton.
    const skeleton = (object as THREE.SkinnedMesh).skeleton;
    if (skeleton?.bones) found = skeleton.bones.find((bone) => aliases.has(bone.name));
  });
  return found;
}

function getBone(root: THREE.Object3D, name: string): THREE.Bone {
  const node = getRigNode(root, name);
  if (!node || !(node as THREE.Bone).isBone) throw new Error('FPS arms rig is missing bone ' + name);
  return node as THREE.Bone;
}

function getFingerBones(root: THREE.Object3D, side: CinconHandSide): THREE.Object3D[] {
  const stems = side === 'L'
    ? ['Bone_L.004_017','Bone_L.005_018','Bone_L.006_019','Bone_L.007_020','Bone_L.008_021','Bone_L.009_022','Bone_L.010_023','Bone_L.011_024','Bone_L.012_025','Bone_L.013_026','Bone_L.014_027','Bone_L.015_028','Bone_L.016_029','Bone_L.017_030','Bone_L.018_031','Bone_L.019_032','Bone_L.020_033','Bone_L.021_034','Bone_L.022_035']
    : ['Bone_R.004_038','Bone_R.005_039','Bone_R.006_040','Bone_R.007_041','Bone_R.008_042','Bone_R.009_043','Bone_R.010_044','Bone_R.011_045','Bone_R.012_046','Bone_R.013_047','Bone_R.014_048','Bone_R.015_049','Bone_R.016_050','Bone_R.017_051','Bone_R.018_052','Bone_R.019_053','Bone_R.020_054','Bone_R.021_055','Bone_R.022_056'];
  return stems.map((name) => {
    const node = getRigNode(root, name);
    if (!node) {
      const visibleNames: string[] = [];
      const skeletonNames: string[] = [];
      root.traverse((object) => {
        if (object.name.includes('Bone_' + side)) visibleNames.push(object.name + ':' + object.type);
        const skeleton = (object as THREE.SkinnedMesh).skeleton;
        if (skeleton?.bones) {
          for (const bone of skeleton.bones) if (bone.name.includes('Bone_' + side)) skeletonNames.push(bone.name);
        }
      });
      throw new Error('FPS arms rig is missing finger joint ' + name + '; scene=' + visibleNames.slice(0, 30).join(',') + '; skeleton=' + skeletonNames.slice(0, 30).join(','));
    }
    return node;
  });
}

function clipFor(move: CinconMove, side: CinconHandSide): { name: ClipName; openPalm: boolean; speed: number } {
  switch (move) {
    case 'left': return { name: 'jab', openPalm: false, speed: 1.0 };
    case 'right': return { name: 'cross', openPalm: false, speed: 1.0 };
    case 'nose': return { name: side === 'L' ? 'jab' : 'cross', openPalm: false, speed: 0.88 };
    case 'slap': return { name: side === 'L' ? 'jab' : 'cross', openPalm: true, speed: 0.9 };
    case 'kick': return { name: 'frontkick', openPalm: false, speed: 1.0 };
    case 'head': return { name: 'power', openPalm: false, speed: 0.92 };
  }
}

export async function cinconEllerKur(host: HTMLElement): Promise<CinconArmsController> {
  const canvas = document.createElement('canvas');
  canvas.id = 'cincon-arms-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;display:block;pointer-events:none;z-index:49;opacity:0;transition:opacity .25s ease';
  host.append(canvas);
  window.__cinconArms = { state: 'loading', lastMove: '', model: 'FPS-Arms-3D / loading dedicated first-person arms' };

  let renderer: THREE.WebGLRenderer | undefined;
  let v2Model: CinconViewModelV2 | undefined;
  let proceduralModel: ProceduralBoxingArms | undefined;
  let activeRig: CinconHumanoidRig | undefined;
  let modelMode: 'legacy' | 'v2' | 'procedural' = 'legacy';
  let pixelRatioCap = 1.5;
  let loadStage = 'create-webgl-renderer';
  try {
    loadStage = 'configure-webgl-renderer';
    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, pixelRatioCap));
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setClearColor(0x000000, 0);
    renderer.shadowMap.enabled = false;

    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xfff4e8, 0x27242b, 1.5));
    const key = new THREE.DirectionalLight(0xffe6cf, 2.15);
    key.position.set(-1.6, 2.8, 3.4);
    scene.add(key);
    const fill = new THREE.DirectionalLight(0xd8e5ff, 0.62);
    fill.position.set(2.4, 0.8, -2.0);
    scene.add(fill);

    let model: THREE.Group = new THREE.Group();
    let isV2 = false;
    const v2Url = new URL('cincon-viewmodel/model.glb', window.location.href).href;
    const useNativeSourceViewModel = new URLSearchParams(window.location.search).get('viewmodel') !== 'legacy';
    loadStage = 'select-native-source-first-person-viewmodel';
    if (useNativeSourceViewModel) {
      loadStage = 'probe-native-source-glb';
      try {
        const probe = await fetch(v2Url, { method: 'HEAD', cache: 'no-store', credentials: 'same-origin' });
        const probeType = (probe.headers.get('content-type') ?? '').toLowerCase();
        const hasBinaryModel = probe.ok && !probeType.includes('text/html');
        if (hasBinaryModel) {
          loadStage = 'load-native-source-skinned-glb';
          v2Model = await loadCinconViewModelV2({ url: v2Url });
          model = v2Model.root;
          activeRig = v2Model.rig;
          modelMode = 'v2';
          isV2 = true;
          console.info('[CINCON_NATIVE_VIEWMODEL]', 'Nobody Native arms, shirt sleeves and finger skeleton loaded');
        } else {
          throw new Error('Native-source GLB is not available at ' + v2Url + ' (HTTP ' + probe.status + ').');
        }
      } catch (error) {
        console.error('[CINCON_NATIVE_VIEWMODEL]', 'Native-source GLB rejected; falling back to legacy FPS arms', error);
        v2Model?.dispose();
        v2Model = undefined;
        activeRig = undefined;
        modelMode = 'legacy';
        isV2 = false;
      }
    } else {
      // The game needs two complete first-person arms, not a cropped full-body human.
      // Use the purpose-authored FPS arms mesh and its own camera, 85-joint rig and fingers.
      console.info('[CINCON_VIEWMODEL]', 'legacy FPS-Arms-3D explicitly selected');
    }

    // Keep the procedural prototype available only for explicit internal comparison.
    if (!isV2 && new URLSearchParams(window.location.search).get('arms') === 'procedural') {
      loadStage = 'build-experimental-procedural-arms';
      proceduralModel = createProceduralBoxingArms();
      model = proceduralModel.root;
      activeRig = proceduralModel.rig;
      modelMode = 'procedural';
      isV2 = true;
      pixelRatioCap = 1.25;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, pixelRatioCap));
      renderer.setSize(window.innerWidth, window.innerHeight, false);
      console.info('[CINCON_PROCEDURAL_ARMS]', 'opt-in prototype selected');
    }

    if (!isV2) {
      loadStage = 'fetch-arm-model';
      // Keep only the independent arms mesh from the source glTF. The AK and magazine,
      // their textures, and their mesh primitives are removed before GLTFLoader parses it.
      const response = await fetch(ASSET_ROOT + 'scene.gltf', { mode: 'cors', credentials: 'omit', cache: 'force-cache' });
      if (!response.ok) throw new Error('FPS arm model download failed: HTTP ' + response.status);
      loadStage = 'decode-arm-model-json';
      const doc = await response.json() as Record<string, any>;
      if (!doc.meshes?.[0] || !doc.images?.[0]) throw new Error('FPS arm glTF does not contain the arms mesh and skin texture.');
      doc.meshes = [doc.meshes[0]];
      for (const node of doc.nodes ?? []) if (typeof node.mesh === 'number' && node.mesh !== 0) delete node.mesh;
      doc.materials = [doc.materials[0]];
      // Keep the source skin PBR maps: base color, packed metallic/roughness and tangent-space normal.
      // Only the AK/magazine material and its four firearm textures are discarded.
      doc.materials[0].pbrMetallicRoughness.metallicFactor = 0.0;
      doc.materials[0].pbrMetallicRoughness.roughnessFactor = 0.68;
      doc.textures = doc.textures.slice(0, 3);
      doc.images = doc.images.slice(0, 3);
      doc.images[0].uri = ASSET_ROOT + 'textures/arms_baseColor.png';
      doc.images[1].uri = ASSET_ROOT + 'textures/arms_metallicRoughness.png';
      doc.images[2].uri = ASSET_ROOT + 'textures/arms_normal.png';
      doc.buffers[0].uri = ASSET_ROOT + 'scene.bin';
      // Do not import the weapon-specific rifle-hold idle animation.
      doc.animations = [];

      loadStage = 'parse-gltf-and-decode-skin-textures';
      const loader = new GLTFLoader();
      const gltf = await loader.parseAsync(JSON.stringify(doc), ASSET_ROOT);
      model = gltf.scene;
    }

    model.scale.setScalar(1);
    model.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      // Preserve the fitted outfit selection made by the V2 GLB loader.
      // Legacy and procedural models still need their meshes enabled here.
      if (!isV2) mesh.visible = true;
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const material of materials) {
        const mat = material as THREE.MeshStandardMaterial;
        if (!isV2) mat.roughness = 0.68;
        mat.metalness = 0;
        mat.envMapIntensity = 0.8;
        if (mat.map) mat.map.colorSpace = THREE.SRGBColorSpace;
        mat.needsUpdate = true;
      }
    });
    scene.add(model);
    model.updateMatrixWorld(true);

    const armsBounds = new THREE.Box3();
    model.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (mesh.isMesh && mesh.visible) armsBounds.expandByObject(mesh);
    });
    if (armsBounds.isEmpty()) throw new Error('FPS arms mesh has empty bounds.');
    const armsCenter = armsBounds.getCenter(new THREE.Vector3());
    const armsSize = armsBounds.getSize(new THREE.Vector3());
    const corners: THREE.Vector3[] = [];
    for (let i = 0; i < 8; i++) {
      corners.push(new THREE.Vector3(
        i & 1 ? armsBounds.max.x : armsBounds.min.x,
        i & 2 ? armsBounds.max.y : armsBounds.min.y,
        i & 4 ? armsBounds.max.z : armsBounds.min.z
      ));
    }
    const anchor = model.getObjectByName('Camera');
    const camera = new THREE.PerspectiveCamera(58, Math.max(1, window.innerWidth) / Math.max(1, window.innerHeight), 0.01, 25);
    const forward = anchor
      ? new THREE.Vector3(0, 0, -1).applyQuaternion(anchor.getWorldQuaternion(new THREE.Quaternion())).normalize()
      : isV2
        ? new THREE.Vector3(0, -0.36, -0.93).normalize()
        : new THREE.Vector3(0, -0.76, 0.65).normalize();
    const meshSummary: Array<Record<string, unknown>> = [];
    if (modelMode === 'procedural') {
      let vertices = 0;
      let triangles = 0;
      let skeletonJoints = 0;
      const allBounds = new THREE.Box3();
      const pbrMaterials = new Set<string>();
      const materialMaps: Array<Record<string, boolean>> = [];
      model.traverse((object) => {
        if ((object as THREE.Bone).isBone) skeletonJoints++;
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh || !mesh.visible) return;
        vertices += mesh.geometry.getAttribute('position')?.count ?? 0;
        triangles += mesh.geometry.index ? mesh.geometry.index.count / 3 : (mesh.geometry.getAttribute('position')?.count ?? 0) / 3;
        allBounds.expandByObject(mesh);
        for (const item of (Array.isArray(mesh.material) ? mesh.material : [mesh.material])) {
          const mat = item as THREE.MeshPhysicalMaterial;
          if ((mat.name === 'cincon-natural-skin' || mat.name === 'cincon-jersey-cotton') && !pbrMaterials.has(mat.name)) {
            pbrMaterials.add(mat.name);
            materialMaps.push({
              baseColor: Boolean(mat.map),
              normal: Boolean(mat.normalMap),
              roughness: Boolean(mat.roughnessMap),
              metalness: Boolean(mat.metalnessMap)
            });
          }
        }
      });
      meshSummary.push({
        name: 'Cincon code-generated anatomical arms',
        visible: true,
        vertices,
        triangles,
        skeletonJoints,
        materialMaps,
        bounds: [allBounds.min.toArray(), allBounds.max.toArray()]
      });
    } else {
      model.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh || !mesh.visible) return;
        const world = new THREE.Box3().setFromObject(mesh);
        meshSummary.push({
          name: mesh.name,
          visible: mesh.visible,
          vertices: mesh.geometry.attributes.position?.count ?? 0,
          triangles: mesh.geometry.index ? mesh.geometry.index.count / 3 : 0,
          skeletonJoints: (mesh as THREE.SkinnedMesh).skeleton?.bones.length ?? 0,
          vertexColors: Boolean(mesh.geometry.getAttribute('color')),
          materialMaps: (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).map((material) => {
            const mat = material as THREE.MeshStandardMaterial;
            return { baseColor: Boolean(mat.map), normal: Boolean(mat.normalMap), roughness: Boolean(mat.roughnessMap), metalness: Boolean(mat.metalnessMap) };
          }),
          bounds: [world.min.toArray(), world.max.toArray()]
        });
      });
    }
    const frameArmsCamera = (): Record<string, unknown> => {
      camera.aspect = Math.max(1, window.innerWidth) / Math.max(1, window.innerHeight);
      camera.updateProjectionMatrix();
      const right = forward.clone().cross(camera.up).normalize();
      const up = right.clone().cross(forward).normalize();
      const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
      const tanH = tanV * camera.aspect;
      const isAnatomicalViewmodel = modelMode === 'v2' || modelMode === 'procedural';
      const lookTarget = isAnatomicalViewmodel
        // Raise the view target above the player's shoulders. The procedural model
        // uses a higher aim point so shoulder sleeves enter from the lower corners,
        // while the guard targets keep both fists around the opponent's jaw line.
        ? armsCenter.clone().addScaledVector(up, modelMode === 'procedural'
          ? Math.max(0.72, Math.min(0.88, armsSize.y * 0.84))
          : Math.max(0.28, Math.min(0.36, armsSize.y * 0.65))
        )
        : armsCenter.clone().addScaledVector(up, Math.min(0.20, armsSize.y * 0.18));
      let requiredDistance = 0;
      for (const corner of corners) {
        const relative = corner.clone().sub(lookTarget);
        const depth = relative.dot(forward);
        requiredDistance = Math.max(
          requiredDistance,
          Math.abs(relative.dot(right)) / tanH - depth,
          Math.abs(relative.dot(up)) / tanV - depth
        );
      }
      const cameraDistance = Math.max(isAnatomicalViewmodel ? 0.78 : 1.9, requiredDistance * (isAnatomicalViewmodel ? 1.10 : 1.18) + (isAnatomicalViewmodel ? 0.06 : 0.12));
      camera.position.copy(lookTarget).addScaledVector(forward, -cameraDistance);
      camera.lookAt(lookTarget);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld(true);
      model.updateMatrixWorld(true);
      const projectedCenter = armsCenter.clone().project(camera);
      const projectedCorners = corners.map((corner) => {
        const p = corner.clone().project(camera);
        return [+p.x.toFixed(3), +p.y.toFixed(3), +p.z.toFixed(3)];
      });
      const fitInsideViewport = projectedCorners.every((p) =>
        p[0] >= -1.02 && p[0] <= 1.02 &&
        p[1] >= -1.02 && p[1] <= 1.02 &&
        p[2] >= 0 && p[2] <= 1
      );
      return {
        position: camera.position.toArray(),
        quaternion: camera.quaternion.toArray(),
        center: armsCenter.toArray(),
        size: armsSize.toArray(),
        projectedCenter: [projectedCenter.x, projectedCenter.y, projectedCenter.z],
        projectedCorners,
        cameraDistance,
        fitInsideViewport,
        meshCount: meshSummary.length,
        meshes: meshSummary
      };
    };
    let cameraDebug = frameArmsCamera();
    if (modelMode === 'legacy') {
      // Centre the shoulder line in the viewport. The authored weapon pose is
      // horizontally offset; after swapping its mirrored source sides, shift the
      // entire pair right by the measured half-width imbalance (about 0.13 NDC).
      const cameraRight = new THREE.Vector3(1, 0, 0)
        .applyQuaternion(camera.getWorldQuaternion(new THREE.Quaternion()))
        .normalize();
      const viewDistance = camera.position.distanceTo(armsCenter);
      const horizontalHalfFov = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * camera.aspect;
      model.position.addScaledVector(cameraRight, viewDistance * horizontalHalfFov * 0.13);
      model.updateMatrixWorld(true);
    }
    if (modelMode === 'v2' || modelMode === 'procedural') {
      // Lower the first-person overlay so the shoulder seam enters from the bottom,
      // instead of presenting two exposed cut ends beside the opponent's cheeks.
      const viewUp = new THREE.Vector3(0, 1, 0)
        .applyQuaternion(camera.getWorldQuaternion(new THREE.Quaternion()))
        .normalize();
      model.position.addScaledVector(viewUp, modelMode === 'procedural' ? -0.11 : -0.08);
      model.updateMatrixWorld(true);
    }

    // No rifle idle action: the boxer guard is our new authored rest pose.
    const mixer = new THREE.AnimationMixer(model);
    mixer.update(0);
    model.updateMatrixWorld(true);

    loadStage = 'resolve-arm-and-finger-bones';
    let bones: ArmBones;
    if (isV2 && activeRig) {
      // Mixamo's humanoid arm chain drives the same existing guard and CMU punch code.
      // The small helper bones are diagnostics/IK targets only; they do not deform the mesh.
      const leftControl = new THREE.Bone();
      leftControl.name = 'CinconHandControlLeft';
      const rightControl = new THREE.Bone();
      rightControl.name = 'CinconHandControlRight';
      model.add(leftControl, rightControl);
      // The Rocketbox experimental avatar labels are mirrored; the procedural
      // anatomy uses ordinary anatomical Left/Right chains. Resolve by model source.
      const leftRig = modelMode === 'v2' ? activeRig.right : activeRig.left;
      const rightRig = modelMode === 'v2' ? activeRig.left : activeRig.right;
      bones = {
        armL: leftRig.upperArm,
        armR: rightRig.upperArm,
        armEndL: leftRig.hand,
        armEndR: rightRig.hand,
        handControlL: leftControl,
        handControlR: rightControl,
        upperL: leftRig.upperArm,
        foreL: leftRig.forearm,
        upperR: rightRig.upperArm,
        foreR: rightRig.forearm,
        handL: leftRig.hand,
        handR: rightRig.hand,
        fingersL: modelMode === 'v2' ? activeRig.rightFingerJoints : activeRig.leftFingerJoints,
        fingersR: modelMode === 'v2' ? activeRig.leftFingerJoints : activeRig.rightFingerJoints
      };
    } else {
      // The authored FPS GLTF is mirrored in screen space: the source "R" chain
      // occupies the player's left side and the source "L" chain occupies screen-right.
      // Map by observed world position so left/right punches never cross the opponent's face.
      bones = {
        armL: getBone(model, 'Arm_R_08'),
        armR: getBone(model, 'Arm_L_02'),
        armEndL: getBone(model, 'BoneTwist_01.R_end_065'),
        armEndR: getBone(model, 'BoneTwist_01.L_end_064'),
        handControlL: getBone(model, 'IK_Hand_Cntrl_R_036'),
        handControlR: getBone(model, 'IK_Hand_Cntrl_L_015'),
        upperL: getBone(model, 'UpArm_R_09'),
        foreL: getBone(model, 'Forearm_R_010'),
        upperR: getBone(model, 'UpArm_L_03'),
        foreR: getBone(model, 'Forearm_L_04'),
        handL: getBone(model, 'Hand_R_037'),
        handR: getBone(model, 'Hand_L_016'),
        fingersL: getFingerBones(model, 'R'),
        fingersR: getFingerBones(model, 'L')
      };
    }
    const controlled: THREE.Object3D[] = [bones.upperL,bones.foreL,bones.upperR,bones.foreR,bones.handL,bones.handR,...bones.fingersL,...bones.fingersR];
    const basePose: BasePose = new Map(controlled.map((bone) => [bone, bone.quaternion.clone()]));
    const frameQ = [new THREE.Quaternion(),new THREE.Quaternion(),new THREE.Quaternion(),new THREE.Quaternion()];
    const baseMocap = new Map<ClipName, THREE.Quaternion[]>();
    const loadBase = (name: ClipName): THREE.Quaternion[] => {
      const old = baseMocap.get(name);
      if (old) return old;
      const clip = decodeClip(name);
      const q = [0,1,2,3].map((joint) => sampleQuaternion(clip, 0, [4,5,6,7][joint], new THREE.Quaternion()));
      baseMocap.set(name, q);
      return q;
    };
    let running: RunningMove | null = null;
    let lastMove = '';
    let activeClip: ClipName | '' = '';
    let motionFrames = 0;
    let maxPoseDelta = 0;
    let motionProgress = 0;
    let disposed = false;
    let lastFrame = performance.now();
    const tmp = new THREE.Quaternion();
    const deltaL = new THREE.Quaternion();
    const deltaR = new THREE.Quaternion();
    const deltaElL = new THREE.Quaternion();
    const deltaElR = new THREE.Quaternion();
    // Reuse these objects in the render loop; avoid four temporary quaternion allocations per frame.
    const easedRotations = [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion()];
    const controlledArmBones: THREE.Object3D[] = [bones.upperL, bones.foreL, bones.upperR, bones.foreR];
    const measuredPoseNodes: THREE.Object3D[] = [...controlledArmBones, ...bones.fingersL, ...bones.fingersR];
    const motionDeltas = [deltaL, deltaElL, deltaR, deltaElR];
    const fingerFlexL = new THREE.Vector3(0, 0, 1);
    const fingerFlexR = new THREE.Vector3(0, 0, -1);
    // Rocketbox/Mixamo finger bones on both sides use the same local +Z flex axis.
    // The mirrored -Z axis opened the right fist instead of closing it.
    const mixamoFingerFlex = new THREE.Vector3(0, 0, 1);
    const mixamoThumbFlex = new THREE.Vector3(0, 0, 1);
    const thumbFlex = new THREE.Vector3(0, 1, 0);
    // The previous values barely flexed the fingers (the fists looked like open grips).
    // These joint angles create a compact boxing fist while leaving a natural knuckle arc.
    const fingerCurl = [1.05, 1.35, 1.15, 0.92];
    const thumbCurl = [0.88, 1.05, 0.84];
    const guardFistCurl = 1.0;
    const applyFingerPose = (side: CinconHandSide, amount: number): void => {
      const list = side === 'L' ? bones.fingersL : bones.fingersR;
      const fingerAxis = modelMode === 'v2' ? mixamoFingerFlex : side === 'L' ? fingerFlexL : fingerFlexR;
      const thumbAxis = modelMode === 'v2' ? mixamoThumbFlex : thumbFlex;
      for (let i = 0; i < list.length; i++) {
        const base = basePose.get(list[i]);
        if (!base) continue;
        const jointName = list[i].name.toLowerCase();
        // Mixamo orders thumb joints differently from the legacy FPS rig.
        // Identify the digit from its bone name instead of assuming skeleton array order.
        const isThumb = isV2 ? jointName.includes('thumb') : i >= 16;
        const levelMatch = isV2 ? jointName.match(/([1-4])(?:end)?$/) : null;
        const segment = isV2 && levelMatch
          ? THREE.MathUtils.clamp(Number(levelMatch[1]) - 1, 0, (isThumb ? thumbCurl : fingerCurl).length - 1)
          : isThumb ? i - 16 : i % 4;
        const axis = isThumb ? thumbAxis : fingerAxis;
        const flexValues = isThumb ? thumbCurl : fingerCurl;
        const flex = flexValues[Math.min(segment, flexValues.length - 1)];
        list[i].quaternion.copy(base).multiply(tmp.setFromAxisAngle(axis, flex * amount));
      }
    };
    const recoveryBones: THREE.Object3D[] = [bones.upperL,bones.foreL,bones.upperR,bones.foreR,bones.handL,bones.handR];
    const recoveryFrom = new Map<THREE.Object3D, THREE.Quaternion>();
    let recoveryProgress = 1;
    let animationState: 'idle' | 'playing' | 'recovering' = 'idle';
    let clipCompleted = false;
    let recoveryComplete = true;
    let restPoseError = 0;
    const publishLifecycle = (): void => {
      if (!window.__cinconArms) return;
      window.__cinconArms.animationState = animationState;
      window.__cinconArms.clipCompleted = clipCompleted;
      window.__cinconArms.recoveryComplete = recoveryComplete;
      window.__cinconArms.recoveryProgress = recoveryProgress;
      window.__cinconArms.restPoseError = restPoseError;
    };
    const measureRestPoseError = (): number => {
      let error = 0;
      for (const bone of [...controlledArmBones, bones.handL, bones.handR]) {
        const base = basePose.get(bone);
        if (base) error += 1 - Math.min(1, Math.abs(base.dot(bone.quaternion)));
      }
      return error;
    };
    const beginRecovery = (): void => {
      recoveryFrom.clear();
      for (const bone of recoveryBones) recoveryFrom.set(bone, bone.quaternion.clone());
      recoveryProgress = 0;
      animationState = 'recovering';
      recoveryComplete = false;
      publishLifecycle();
    };
    const updateRecovery = (dt: number): void => {
      if (recoveryProgress >= 1) return;
      recoveryProgress = Math.min(1, recoveryProgress + dt / 0.20);
      const eased = recoveryProgress * recoveryProgress * (3 - 2 * recoveryProgress);
      for (const bone of recoveryBones) {
        const start = recoveryFrom.get(bone);
        const base = basePose.get(bone);
        if (start && base) bone.quaternion.copy(start).slerp(base, eased);
      }
      if (recoveryProgress >= 1) {
        recoveryFrom.clear();
        animationState = 'idle';
        recoveryComplete = true;
        restPoseError = measureRestPoseError();
      }
      publishLifecycle();
    };
    const applyMocap = (name: ClipName, t: number): void => {
      const clip = decodeClip(name);
      const bases = loadBase(name);
      const qL = sampleQuaternion(clip,t*MOCAP_FPS,4,frameQ[0]);
      const qEL = sampleQuaternion(clip,t*MOCAP_FPS,5,frameQ[1]);
      const qR = sampleQuaternion(clip,t*MOCAP_FPS,6,frameQ[2]);
      const qER = sampleQuaternion(clip,t*MOCAP_FPS,7,frameQ[3]);
      deltaL.copy(bases[0]).invert().multiply(qL);
      deltaElL.copy(bases[1]).invert().multiply(qEL);
      deltaR.copy(bases[2]).invert().multiply(qR);
      deltaElR.copy(bases[3]).invert().multiply(qER);
      for (let i = 0; i < controlledArmBones.length; i++) {
        const bone = controlledArmBones[i];
        const base = basePose.get(bone);
        if (!base) continue;
        // The motion-capture rotations are local to the shoulder/elbow. A gentle
        // blend keeps the imported FPS rig's camera calibration and hand proportions.
        // Start from identity just as the old temporary quaternion did, but reuse storage.
        const eased = easedRotations[i].identity().slerp(motionDeltas[i], 0.82);
        bone.quaternion.copy(base).multiply(eased);
      }
      if (running) {
        applyFingerPose(running.side, running.openPalm ? -0.98 : guardFistCurl);
        applyFingerPose(running.side === 'L' ? 'R' : 'L', guardFistCurl);
      } else {
        applyFingerPose('L', guardFistCurl);
        applyFingerPose('R', guardFistCurl);
      }
    };

    loadStage = 'build-boxer-guard-and-ik';
    type BoxerGuardArm = {
      upper: THREE.Bone;
      fore: THREE.Bone;
      tip: THREE.Bone;
      handControl: THREE.Bone;
      hand: THREE.Bone;
      target: THREE.Vector3;
      targetNdc: [number, number];
      upperLength: number;
      foreLength: number;
      fallback: boolean;
    };
    const rotateBoneWorldVector = (bone: THREE.Bone, from: THREE.Vector3, to: THREE.Vector3): void => {
      const parentWorld = bone.parent?.getWorldQuaternion(new THREE.Quaternion()) ?? new THREE.Quaternion();
      const boneWorld = bone.getWorldQuaternion(new THREE.Quaternion());
      const deltaWorld = new THREE.Quaternion().setFromUnitVectors(from.clone().normalize(), to.clone().normalize());
      const nextWorld = deltaWorld.multiply(boneWorld);
      bone.quaternion.copy(parentWorld.invert().multiply(nextWorld));
      model.updateMatrixWorld(true);
    };
    const makeGuardArm = (
      upper: THREE.Bone,
      fore: THREE.Bone,
      tip: THREE.Bone,
      handControl: THREE.Bone,
      hand: THREE.Bone,
      ndcX: number,
      ndcY: number,
      sideSign: -1 | 1
    ): BoxerGuardArm => {
      model.updateMatrixWorld(true);
      camera.updateMatrixWorld(true);
      const shoulder = upper.getWorldPosition(new THREE.Vector3());
      const elbow = fore.getWorldPosition(new THREE.Vector3());
      const wrist = tip.getWorldPosition(new THREE.Vector3());
      const upperLength = Math.max(0.001, shoulder.distanceTo(elbow));
      const foreLength = Math.max(0.001, elbow.distanceTo(wrist));
      const maxReach = upperLength + foreLength;
      const minReach = Math.abs(upperLength - foreLength);
      // Keep a small bend in the elbow instead of locking the arm at full extension.
      const reachRadius = maxReach * 0.965;
      const minRadius = minReach + Math.min(0.025, (reachRadius - minReach) * 0.08);
      const cameraPosition = camera.getWorldPosition(new THREE.Vector3());
      const cameraQuaternion = camera.getWorldQuaternion(new THREE.Quaternion());
      const cameraRight = new THREE.Vector3(1, 0, 0).applyQuaternion(cameraQuaternion).normalize();
      const cameraUp = new THREE.Vector3(0, 1, 0).applyQuaternion(cameraQuaternion).normalize();
      const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
      const tanH = tanV * camera.aspect;
      const currentNdc = wrist.clone().project(camera);
      const solveTarget = (x: number, y: number): THREE.Vector3 | null => {
        const ray = new THREE.Vector3(x * tanH, y * tanV, -1).applyQuaternion(cameraQuaternion).normalize();
        const offset = cameraPosition.clone().sub(shoulder);
        const b = offset.dot(ray);
        const currentT = wrist.clone().sub(cameraPosition).dot(ray);
        const outerC = offset.lengthSq() - reachRadius * reachRadius;
        const outerDisc = b * b - outerC;
        if (outerDisc < 0) return null;
        const outerRoot = Math.sqrt(outerDisc);
        const outerNear = -b - outerRoot;
        const outerFar = -b + outerRoot;
        if (outerFar <= 0) return null;
        const start = Math.max(0.015, outerNear + 0.015);
        const end = outerFar - 0.015;
        if (end <= start) return null;
        const intervals: Array<[number, number]> = [];
        const innerC = offset.lengthSq() - minRadius * minRadius;
        const innerDisc = b * b - innerC;
        if (minRadius > 0.001 && innerDisc > 0) {
          const innerRoot = Math.sqrt(innerDisc);
          const innerNear = -b - innerRoot;
          const innerFar = -b + innerRoot;
          const firstEnd = Math.min(end, innerNear - 0.015);
          const secondStart = Math.max(start, innerFar + 0.015);
          if (firstEnd > start) intervals.push([start, firstEnd]);
          if (end > secondStart) intervals.push([secondStart, end]);
        } else intervals.push([start, end]);
        if (!intervals.length) return null;
        let chosenT = intervals[0][0];
        let bestError = Infinity;
        for (const [lo, hi] of intervals) {
          const candidate = THREE.MathUtils.clamp(currentT, lo, hi);
          const error = Math.abs(candidate - currentT);
          if (error < bestError) { bestError = error; chosenT = candidate; }
        }
        return cameraPosition.clone().addScaledVector(ray, chosenT);
      };
      let x = ndcX, y = ndcY;
      let target = solveTarget(x, y);
      for (let attempt = 0; attempt < 16 && !target; attempt++) {
        x = THREE.MathUtils.lerp(x, currentNdc.x, 0.42);
        y = THREE.MathUtils.lerp(y, currentNdc.y, 0.42);
        target = solveTarget(x, y);
      }
      const fallback = !target || Math.abs(x - ndcX) > 0.02 || Math.abs(y - ndcY) > 0.02;
      if (!target) target = wrist.clone();

      const shoulderToWrist = target.clone().sub(shoulder);
      const distance = Math.max(0.001, shoulderToWrist.length());
      const direction = shoulderToWrist.clone().normalize();
      const a = THREE.MathUtils.clamp(
        (upperLength * upperLength - foreLength * foreLength + distance * distance) / (2 * distance),
        0,
        upperLength
      );
      const h = Math.sqrt(Math.max(0, upperLength * upperLength - a * a));
      // Boxing elbows flare naturally away from the torso. Use the camera's horizontal
      // axis as a stable pole vector, with a slight downward bias, rather than preserving
      // the old weapon-grip elbow plane.
      // The elbow must tuck toward the torso: left elbow moves right, right elbow moves left.
      const pole = cameraUp.clone().negate().addScaledVector(cameraRight, -sideSign * 0.34);
      pole.addScaledVector(direction, -pole.dot(direction));
      if (pole.lengthSq() < 1e-6) {
        pole.copy(elbow).sub(shoulder);
        pole.addScaledVector(direction, -pole.dot(direction));
      }
      pole.normalize();
      const targetElbow = shoulder.clone().addScaledVector(direction, a).addScaledVector(pole, h);

      // Two-bone IK: shoulder/upper arm and elbow/forearm rotate independently.
      // A rigid rotation of the whole rifle-grip arm cannot reach a symmetric guard
      // because the source's weapon pose has a short, sharply bent wrist radius.
      rotateBoneWorldVector(upper, elbow.clone().sub(shoulder), targetElbow.clone().sub(shoulder));
      model.updateMatrixWorld(true);
      const elbowAfterUpper = fore.getWorldPosition(new THREE.Vector3());
      const wristAfterUpper = tip.getWorldPosition(new THREE.Vector3());
      rotateBoneWorldVector(fore, wristAfterUpper.clone().sub(elbowAfterUpper), target.clone().sub(targetElbow));
      model.updateMatrixWorld(true);
      if (modelMode === 'v2' || modelMode === 'legacy' || modelMode === 'procedural') {
        const handWorld = hand.getWorldQuaternion(new THREE.Quaternion());
        // Native Nobody arm cage and procedural hand extend along local -Y from wrist to knuckles.
        const localFingerAxis = modelMode === 'v2'
          ? new THREE.Vector3(0, -1, 0)
          : modelMode === 'procedural'
            ? new THREE.Vector3(0, -1, 0)
            : new THREE.Vector3(0, 1, 0);
        const fingerDirection = localFingerAxis.applyQuaternion(handWorld).normalize();
        const punchDirection = target.clone().sub(targetElbow).normalize();
        rotateBoneWorldVector(hand, fingerDirection, punchDirection);
      }
      model.updateMatrixWorld(true);
      return { upper, fore, tip, handControl, hand, target, targetNdc: [x, y], upperLength, foreLength, fallback };
    };
    // Lead hand sits slightly lower and farther forward; rear hand protects the cheek.
    const boxerGuard: BoxerGuardArm[] = [
      // Lead fist is slightly wider/lower; rear fist stays close to the cheek.
      // The source right arm has a shorter forward reach, so its guard is tucked in.
      makeGuardArm(bones.upperL, bones.foreL, bones.armEndL, bones.handControlL, bones.handL, -0.17, -0.18, -1),
      makeGuardArm(bones.upperR, bones.foreR, bones.armEndR, bones.handControlR, bones.handR, 0.17, -0.18, 1)
    ];
    const syncBoxerHandsToForearms = (): void => {
      model.updateMatrixWorld(true);
      for (const guard of boxerGuard) {
        const wristPosition = guard.tip.getWorldPosition(new THREE.Vector3());
        const wristWorld = guard.tip.getWorldQuaternion(new THREE.Quaternion());
        const handBase = basePose.get(guard.hand) ?? new THREE.Quaternion();
        const controlWorld = wristWorld.multiply(handBase.clone().invert());
        const controlParent = guard.handControl.parent;
        if (!controlParent) continue;
        const parentWorld = controlParent.getWorldQuaternion(new THREE.Quaternion());
        controlParent.updateMatrixWorld(true);
        guard.handControl.position.copy(controlParent.worldToLocal(wristPosition));
        guard.handControl.quaternion.copy(parentWorld.invert().multiply(controlWorld));
      }
      model.updateMatrixWorld(true);
      if (window.__cinconArms) {
        const leftShoulderWorld = boxerGuard[0].upper.getWorldPosition(new THREE.Vector3());
        const rightShoulderWorld = boxerGuard[1].upper.getWorldPosition(new THREE.Vector3());
        const leftElbowWorld = boxerGuard[0].fore.getWorldPosition(new THREE.Vector3());
        const rightElbowWorld = boxerGuard[1].fore.getWorldPosition(new THREE.Vector3());
        const leftWristWorld = bones.handL.getWorldPosition(new THREE.Vector3());
        const rightWristWorld = bones.handR.getWorldPosition(new THREE.Vector3());
        const left = leftWristWorld.clone().project(camera);
        const right = rightWristWorld.clone().project(camera);
        const leftShoulder = leftShoulderWorld.clone().project(camera);
        const rightShoulder = rightShoulderWorld.clone().project(camera);
        const leftElbow = leftElbowWorld.clone().project(camera);
        const rightElbow = rightElbowWorld.clone().project(camera);
        const elbowAngle = (shoulder: THREE.Vector3, elbow: THREE.Vector3, wrist: THREE.Vector3): number =>
          THREE.MathUtils.radToDeg(shoulder.clone().sub(elbow).angleTo(wrist.clone().sub(elbow)));
        const fistAlignment = (hand: THREE.Bone, elbow: THREE.Vector3, wrist: THREE.Vector3): number => {
          const localFingerAxis = modelMode === 'v2'
            ? new THREE.Vector3(0, -1, 0)
            : modelMode === 'procedural'
              ? new THREE.Vector3(0, -1, 0)
              : new THREE.Vector3(0, 1, 0);
          const fingerDirection = localFingerAxis.applyQuaternion(hand.getWorldQuaternion(new THREE.Quaternion())).normalize();
          return THREE.MathUtils.radToDeg(fingerDirection.angleTo(wrist.clone().sub(elbow).normalize()));
        };
        const leftElbowAngle = elbowAngle(leftShoulderWorld, leftElbowWorld, leftWristWorld);
        const rightElbowAngle = elbowAngle(rightShoulderWorld, rightElbowWorld, rightWristWorld);
        const leftFistAlignmentDeg = fistAlignment(bones.handL, leftElbowWorld, leftWristWorld);
        const rightFistAlignmentDeg = fistAlignment(bones.handR, rightElbowWorld, rightWristWorld);
        const leftTip = boxerGuard[0].tip.getWorldPosition(new THREE.Vector3()).project(camera);
        const rightTip = boxerGuard[1].tip.getWorldPosition(new THREE.Vector3()).project(camera);
        const leftControl = boxerGuard[0].handControl.getWorldPosition(new THREE.Vector3()).project(camera);
        const rightControl = boxerGuard[1].handControl.getWorldPosition(new THREE.Vector3()).project(camera);
        const leftBase = boxerGuard[0].hand.getWorldPosition(new THREE.Vector3()).project(camera);
        const rightBase = boxerGuard[1].hand.getWorldPosition(new THREE.Vector3()).project(camera);
        const pack = (point: THREE.Vector3): number[] => [point.x, point.y, point.z].map((v) => +v.toFixed(3));
        window.__cinconArms.guardMode = 'boxer';
        window.__cinconArms.guardLeftNdc = pack(left);
        window.__cinconArms.guardRightNdc = pack(right);
        window.__cinconArms.guardLeftTargetNdc = boxerGuard[0].targetNdc;
        window.__cinconArms.guardRightTargetNdc = boxerGuard[1].targetNdc;
        window.__cinconArms.guardLeftTipNdc = pack(leftTip);
        window.__cinconArms.guardRightTipNdc = pack(rightTip);
        window.__cinconArms.guardLeftControlNdc = pack(leftControl);
        window.__cinconArms.guardRightControlNdc = pack(rightControl);
        window.__cinconArms.guardLeftWristBaseNdc = pack(leftBase);
        window.__cinconArms.guardRightWristBaseNdc = pack(rightBase);
        window.__cinconArms.guardLeftShoulderNdc = pack(leftShoulder);
        window.__cinconArms.guardRightShoulderNdc = pack(rightShoulder);
        window.__cinconArms.guardLeftElbowNdc = pack(leftElbow);
        window.__cinconArms.guardRightElbowNdc = pack(rightElbow);
        window.__cinconArms.guardLeftElbowAngle = +leftElbowAngle.toFixed(2);
        window.__cinconArms.guardRightElbowAngle = +rightElbowAngle.toFixed(2);
        window.__cinconArms.guardLeftFistAlignmentDeg = +leftFistAlignmentDeg.toFixed(2);
        window.__cinconArms.guardRightFistAlignmentDeg = +rightFistAlignmentDeg.toFixed(2);
        window.__cinconArms.guardFistCurl = guardFistCurl;
        window.__cinconArms.guardReachFallback = boxerGuard.some((guard) => guard.fallback);
      }
    };
    // The authored two-bone IK becomes the rest pose used by CMU punch clips.
    // Capture these new shoulder/elbow rotations before any strike animation starts.
    for (const guard of boxerGuard) {
      basePose.set(guard.upper, guard.upper.quaternion.clone());
      basePose.set(guard.fore, guard.fore.quaternion.clone());
      basePose.set(guard.hand, guard.hand.quaternion.clone());
    }
    syncBoxerHandsToForearms();
    applyFingerPose('L', guardFistCurl);
    applyFingerPose('R', guardFistCurl);
    model.updateMatrixWorld(true);

    let restartRenderLoop: (() => void) | null = null;
    const triggerImpact = (active: RunningMove, source: 'frame' | 'timer' | 'end'): void => {
      if (active.impactTriggered) return;
      active.impactTriggered = true;
      if (active.impactTimer) window.clearTimeout(active.impactTimer);
      const expected = active.impactTime / active.speed;
      const wallActual = Math.max(0, (performance.now() - active.startedAt) / 1000);
      const animationActual = active.time / active.speed;
      if (window.__cinconArms) {
        window.__cinconArms.impactFired = true;
        window.__cinconArms.impactExpected = expected;
        window.__cinconArms.impactActual = wallActual;
        window.__cinconArms.impactError = wallActual - expected;
        window.__cinconArms.impactAnimationActual = animationActual;
        window.__cinconArms.impactAnimationError = animationActual - expected;
        window.__cinconArms.impactSource = source;
      }
      try { active.onImpact?.(); } catch (error) { console.error('[CINCON_IMPACT_CALLBACK]', error); }
    };
    const hit = (move: CinconMove, side: CinconHandSide, onImpact?: () => void): void => {
      const config = clipFor(move, side);
      const clip = decodeClip(config.name);
      if (running?.impactTimer) window.clearTimeout(running.impactTimer);
      const active: RunningMove = { ...config, time: 0, side, impactTime: clip.impactTime, impactTriggered: false, startedAt: 0, onImpact };
      running = active;
      // The contact timer is armed by the first rendered frame below. Starting it
      // here would let a delayed first frame trigger a face hit before the punch
      // has visibly begun.
      activeClip = config.name;
      motionFrames = 0;
      maxPoseDelta = 0;
      motionProgress = 0;
      animationState = 'playing';
      clipCompleted = false;
      recoveryComplete = false;
      recoveryProgress = 0;
      restPoseError = Number.POSITIVE_INFINITY;
      recoveryFrom.clear();
      recoveryProgress = 1;
      lastMove = move + ':' + side;
      restartRenderLoop?.();
      if (window.__cinconArms) {
        window.__cinconArms.lastMove = lastMove;
        window.__cinconArms.activeClip = activeClip;
        window.__cinconArms.animationFrames = 0;
        window.__cinconArms.poseDelta = 0;
        window.__cinconArms.animationProgress = 0;
        window.__cinconArms.animationState = 'playing';
        window.__cinconArms.clipCompleted = false;
        window.__cinconArms.recoveryComplete = false;
        window.__cinconArms.recoveryProgress = 0;
        window.__cinconArms.restPoseError = Number.POSITIVE_INFINITY;
        window.__cinconArms.impactFired = false;
        window.__cinconArms.impactExpected = clip.impactTime / config.speed;
        window.__cinconArms.impactActual = 0;
        window.__cinconArms.impactError = 0;
      }
    };
    let frameHandle = 0;
    let fallbackFrameHandle = 0;
    let framePending = false;
    let fallbackFrameCount = 0;
    let lastFrameScheduler = 'none';
    let cancelScheduledFrame: () => void = () => {};
    let scheduleFrame: () => void = () => {};
    let loopActive = false;
    let renderedFrames = 0;
    let lastRenderAt = performance.now();
    let renderStallRecoveries = 0;
    let renderLoopRestarts = 0;
    let watchdogHandle = 0;
    const render = (): void => {
      if (disposed) { loopActive = false; frameHandle = 0; return; }
      if (canvas.style.opacity === '0') { loopActive = false; frameHandle = 0; if (window.__cinconArms) window.__cinconArms.rendering = false; return; }
      const now = performance.now();
      lastRenderAt = now;
      if (window.__cinconArms) window.__cinconArms.lastRenderAt = now;
      const dt = Math.min(0.05, (now - lastFrame) / 1000);
      lastFrame = now;
      mixer.update(dt);
      if (running) {
        // Start the clip clock on its first actual rendered frame, not on the button
        // event. GLTF/renderer startup or a temporarily stalled browser must not consume
        // the punch before the player can see it. The wall-clock safety timer shares
        // this same epoch, so the impact callback and visible motion stay synchronized.
        const active = running;
        if (active.startedAt <= 0) {
          active.startedAt = now;
          active.impactTimer = window.setTimeout(
            () => triggerImpact(active, 'timer'),
            Math.max(0, active.impactTime / active.speed) * 1000
          );
        }
        running.time = Math.max(0, (now - active.startedAt) / 1000) * active.speed;
        const clip = decodeClip(active.name);
        if (!active.impactTriggered && active.time >= active.impactTime) triggerImpact(active, 'frame');
        if (active.time > clip.duration) {
          // Sample the authored final CMU frame before beginning recovery; never jump over the clip endpoint.
          active.time = clip.duration;
          applyMocap(active.name, active.time);
          motionFrames++;
          motionProgress = 1;
          let finalPoseDelta = 0;
          for (const bone of measuredPoseNodes) {
            const base = basePose.get(bone);
            if (base) finalPoseDelta += 1 - Math.min(1, Math.abs(base.dot(bone.quaternion)));
          }
          maxPoseDelta = Math.max(maxPoseDelta, finalPoseDelta);
          if (window.__cinconArms) {
            window.__cinconArms.animationFrames = motionFrames;
            window.__cinconArms.poseDelta = maxPoseDelta;
            window.__cinconArms.animationProgress = 1;
          }
          // Fail safe: never leave a face hit waiting if a clip is malformed or interrupted at its end.
          if (!active.impactTriggered) triggerImpact(active, 'end');
          clipCompleted = true;
          animationState = 'recovering';
          if (window.__cinconArms) {
            window.__cinconArms.animationProgress = 1;
            window.__cinconArms.clipCompleted = true;
            window.__cinconArms.animationState = 'recovering';
          }
          running = null;
          beginRecovery();
        }
      }
      if (running) {
        applyMocap(running.name, running.time);
        motionFrames++;
        motionProgress = Math.min(1, running.time / Math.max(decodeClip(running.name).duration, 0.001));
        let poseDelta = 0;
        for (const bone of measuredPoseNodes) {
          const base = basePose.get(bone);
          if (base) poseDelta += 1 - Math.min(1, Math.abs(base.dot(bone.quaternion)));
        }
        maxPoseDelta = Math.max(maxPoseDelta, poseDelta);
        if (window.__cinconArms) {
          window.__cinconArms.animationFrames = motionFrames;
          window.__cinconArms.poseDelta = maxPoseDelta;
          window.__cinconArms.animationProgress = motionProgress;
          window.__cinconArms.activeClip = activeClip;
        }
      } else {
        updateRecovery(dt);
        applyFingerPose('L', guardFistCurl);
        applyFingerPose('R', guardFistCurl);
      }
      model.updateMatrixWorld(true);
      syncBoxerHandsToForearms();
      model.updateMatrixWorld(true);
      renderer!.render(scene, camera);
      renderedFrames++;
      if (window.__cinconArms) { window.__cinconArms.renderFrames = renderedFrames; window.__cinconArms.lastRenderAt = lastRenderAt; }
      scheduleFrame();
    };
    cancelScheduledFrame = (): void => {
      framePending = false;
      if (frameHandle) cancelAnimationFrame(frameHandle);
      if (fallbackFrameHandle) window.clearTimeout(fallbackFrameHandle);
      frameHandle = 0;
      fallbackFrameHandle = 0;
    };
    scheduleFrame = (): void => {
      if (disposed || framePending) return;
      framePending = true;
      const drawNext = (source: 'raf' | 'timeout'): void => {
        if (!framePending) return;
        cancelScheduledFrame();
        lastFrameScheduler = source;
        if (source === 'timeout') fallbackFrameCount++;
        if (window.__cinconArms) {
          window.__cinconArms.lastFrameScheduler = lastFrameScheduler;
          window.__cinconArms.fallbackFrameCount = fallbackFrameCount;
        }
        render();
      };
      frameHandle = requestAnimationFrame(() => drawNext('raf'));
      // Some headless/WebGL implementations deliver one RAF and then stop scheduling
      // callbacks despite a visible document. Keep the actual pose/render loop alive
      // with a wall-clock fallback; the single-pending guard prevents double draws.
      fallbackFrameHandle = window.setTimeout(() => drawNext('timeout'), 34);
    };
    restartRenderLoop = (): void => {
      if (disposed || canvas.style.opacity === '0') return;
      cancelScheduledFrame();
      loopActive = true;
      renderLoopRestarts++;
      lastFrame = performance.now();
      lastRenderAt = lastFrame;
      if (window.__cinconArms) { window.__cinconArms.rendering = true; window.__cinconArms.renderLoopRestarts = renderLoopRestarts; }
      scheduleFrame();
    };
    const setVisible = (show: boolean): void => {
      canvas.style.opacity = show ? '1' : '0';
      if (!show) {
        cancelScheduledFrame();
        loopActive = false;
        if (window.__cinconArms) window.__cinconArms.rendering = false;
      } else if (!loopActive && !disposed) {
        restartRenderLoop?.();
      }
    };
    // Recover from browser/GPU scheduling stalls. A visible arms overlay must not leave
    // a strike waiting forever for its contact callback if one RAF chain is lost.
    watchdogHandle = window.setInterval(() => {
      if (disposed || !loopActive || canvas.style.opacity === '0' || document.visibilityState !== 'visible') return;
      const stalledFor = performance.now() - lastRenderAt;
      if (stalledFor < 750) return;
      cancelScheduledFrame();
      lastFrame = performance.now();
      lastRenderAt = lastFrame;
      renderStallRecoveries++;
      if (window.__cinconArms) {
        window.__cinconArms.renderStallRecoveries = renderStallRecoveries;
        window.__cinconArms.lastRenderAt = lastRenderAt;
        window.__cinconArms.rendering = true;
      }
      scheduleFrame();
    }, 500);
    const onVisibilityChange = (): void => {
      if (document.visibilityState !== 'visible' || canvas.style.opacity === '0' || disposed) return;
      restartRenderLoop?.();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    loadStage = 'start-first-person-render-loop';
    const resize = (): void => {
      renderer!.setPixelRatio(Math.min(window.devicePixelRatio || 1, pixelRatioCap));
      renderer!.setSize(window.innerWidth, window.innerHeight, false);
      cameraDebug = frameArmsCamera();
      if (window.__cinconArms) window.__cinconArms.debug = cameraDebug;
    };
    window.addEventListener('resize', resize, { passive: true });
    // Read a tiny offscreen render of the actual skinned arms. Canvas opacity and
    // frame counters alone can pass even when the renderer only clears transparent
    // pixels; this reports actual mesh coverage on both screen halves.
    const samplePixelCoverage = (): { width: number; height: number; visiblePixels: number; leftVisiblePixels: number; rightVisiblePixels: number; maxAlpha: number } => {
      const width = 160, height = 100;
      const target = new THREE.WebGLRenderTarget(width, height, {
        format: THREE.RGBAFormat,
        type: THREE.UnsignedByteType,
        depthBuffer: true,
        stencilBuffer: false
      });
      const previousTarget = renderer!.getRenderTarget();
      try {
        renderer!.setRenderTarget(target);
        renderer!.clear(true, true, true);
        renderer!.render(scene, camera);
        const pixels = new Uint8Array(width * height * 4);
        renderer!.readRenderTargetPixels(target, 0, 0, width, height, pixels);
        let visiblePixels = 0, leftVisiblePixels = 0, rightVisiblePixels = 0, maxAlpha = 0;
        for (let y = 0; y < height; y++) {
          for (let x = 0; x < width; x++) {
            const alpha = pixels[(y * width + x) * 4 + 3];
            if (alpha > 24) {
              visiblePixels++;
              if (x < width / 2) leftVisiblePixels++; else rightVisiblePixels++;
              if (alpha > maxAlpha) maxAlpha = alpha;
            }
          }
        }
        return { width, height, visiblePixels, leftVisiblePixels, rightVisiblePixels, maxAlpha };
      } finally {
        renderer!.setRenderTarget(previousTarget);
        target.dispose();
      }
    };
    window.__cinconArms = { state: 'ready', lastMove: '', model: modelMode === 'procedural' ? 'Cincon anatomical procedural test arms' : modelMode === 'v2' ? 'Nobody Native anatomical arms, skinned shirt sleeves and articulated fingers' : 'FPS-Arms-3D legacy fallback', debug: { ...cameraDebug, assetVersion: modelMode === 'procedural' ? 3 : isV2 ? 4 : 1, nativeSource: modelMode === 'v2', rigFingerJoints: activeRig ? { left: activeRig.leftFingerJoints.length, right: activeRig.rightFingerJoints.length } : null, modelMode, crop: v2Model?.crop ?? null }, showTest: setVisible, samplePixelCoverage, animationFrames: 0, poseDelta: 0, animationProgress: 0, activeClip: '', renderStallRecoveries: 0, renderLoopRestarts: 0, fallbackFrameCount: 0, lastFrameScheduler: 'none', animationState: 'idle', clipCompleted: false, recoveryComplete: true, recoveryProgress: 1, restPoseError: 0, lastRenderAt };

    return {
      state: 'ready',
      hit,
      visible: setVisible,
      dispose(): void {
        disposed = true;
        window.clearInterval(watchdogHandle);
        if (running?.impactTimer) window.clearTimeout(running.impactTimer);
        cancelScheduledFrame();
        document.removeEventListener('visibilitychange', onVisibilityChange);
        window.removeEventListener('resize', resize);
        renderer?.dispose();
        v2Model?.dispose();
        proceduralModel?.dispose();
        canvas.remove();
      }
    };
  } catch (error) {
    v2Model?.dispose();
    proceduralModel?.dispose();
    renderer?.dispose();
    canvas.remove();
    const message = error instanceof Error ? error.message : String(error);
    const detail = error instanceof Error ? (error.stack || error.message) : String(error);
    window.__cinconArms = {
      state: 'failed',
      lastMove: '',
      model: 'FPS-Arms-3D',
      stage: loadStage,
      error: message,
      errorDetail: detail
    };
    console.error('[CINCON_ARMS_LOAD_STAGE]', loadStage, error);
    throw error;
  }
}
