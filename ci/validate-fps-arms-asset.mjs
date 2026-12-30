import fs from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve(process.argv[2] || 'upstream');
const assetRoot = path.join(root, 'public', 'cincon-arms');
const reportPath = path.join(root, 'cincon-fps-arms-validation.txt');
const requiredFiles = [
  'scene.gltf',
  'scene.bin',
  'textures/arms_baseColor.png',
  'textures/arms_metallicRoughness.png',
  'textures/arms_normal.png',
  'LICENSE.txt',
  'ATTRIBUTION.txt'
];
const errors = [];
const sizes = {};
for (const file of requiredFiles) {
  try {
    const stat = await fs.stat(path.join(assetRoot, file));
    sizes[file] = stat.size;
    if (!stat.size) errors.push(file + ' is empty.');
  } catch {
    errors.push(file + ' is missing.');
  }
}

let gltf;
try {
  gltf = JSON.parse(await fs.readFile(path.join(assetRoot, 'scene.gltf'), 'utf8'));
} catch (error) {
  errors.push('scene.gltf is not valid JSON: ' + String(error));
}

if (gltf) {
  const nodes = gltf.nodes ?? [];
  const meshes = gltf.meshes ?? [];
  const skins = gltf.skins ?? [];
  const accessors = gltf.accessors ?? [];
  const armsNode = nodes.find((node) => node.mesh === 0);
  const skin = skins[armsNode?.skin ?? 0];
  const jointNames = new Set((skin?.joints ?? []).map((index) => nodes[index]?.name).filter(Boolean));
  const requiredJoints = [
    'Arm_L_02','Arm_R_08','UpArm_L_03','UpArm_R_09',
    'Forearm_L_04','Forearm_R_010','Hand_L_016','Hand_R_037',
    'IK_Hand_Cntrl_L_015','IK_Hand_Cntrl_R_036',
    'Bone_L.004_017','Bone_R.004_038'
  ];
  const missingJoints = requiredJoints.filter((name) => !jointNames.has(name));
  const primitive = meshes[0]?.primitives?.[0];
  const vertices = accessors[primitive?.attributes?.POSITION]?.count ?? 0;
  const indexCount = accessors[primitive?.indices]?.count ?? 0;
  const triangles = Math.floor(indexCount / 3);
  const material = gltf.materials?.[primitive?.material ?? 0];
  const imageUris = (gltf.images ?? []).map((image) => image.uri ?? '');
  const hasPbr = Boolean(material?.pbrMetallicRoughness?.baseColorTexture)
    && Boolean(material?.pbrMetallicRoughness?.metallicRoughnessTexture)
    && Boolean(material?.normalTexture);
  const bufferBytes = gltf.buffers?.[0]?.byteLength ?? 0;
  const actualBufferBytes = sizes['scene.bin'] ?? 0;
  if (!armsNode || armsNode.skin === undefined) errors.push('The arms mesh node is missing its skin.');
  if ((skin?.joints?.length ?? 0) < 80) errors.push('Expected at least 80 arm/finger joints; found ' + (skin?.joints?.length ?? 0) + '.');
  if (!nodes.some((node) => node.name === 'Camera')) errors.push('The authored first-person camera node is missing.');
  if (missingJoints.length) errors.push('Required FPS rig joints missing: ' + missingJoints.join(', '));
  if (vertices < 8000) errors.push('Expected at least 8,000 arms vertices; found ' + vertices + '.');
  if (triangles < 12000 || triangles > 30000) errors.push('Unexpected arms mesh triangle count: ' + triangles + '.');
  if (!hasPbr) errors.push('The arms material is missing base-colour, normal or metallic-roughness maps.');
  if (!imageUris.some((uri) => uri.endsWith('arms_baseColor.png')) ||
      !imageUris.some((uri) => uri.endsWith('arms_metallicRoughness.png')) ||
      !imageUris.some((uri) => uri.endsWith('arms_normal.png'))) {
    errors.push('The three authored arms texture references are incomplete.');
  }
  if (bufferBytes !== actualBufferBytes) errors.push('scene.bin size does not match the glTF buffer declaration.');
  const license = await fs.readFile(path.join(assetRoot, 'LICENSE.txt'), 'utf8').catch(() => '');
  const attribution = await fs.readFile(path.join(assetRoot, 'ATTRIBUTION.txt'), 'utf8').catch(() => '');
  if (!license.includes('MIT License')) errors.push('The FPS-Arms-3D MIT notice is missing.');
  if (!attribution.includes('CC-BY-4.0') || !attribution.includes('Cransh') || !attribution.includes('DJMaesen')) {
    errors.push('The original Sketchfab CC BY 4.0 attribution is incomplete.');
  }
  const report = [
    'FPS_ARMS=' + (errors.length ? 'FAILED' : 'PASS'),
    'SOURCE_REVISION=c80a452e680c5a27c9e936176eb17e446869529a',
    'ARM_MESH=' + (meshes[0]?.name ?? 'missing'),
    'VERTICES=' + vertices,
    'TRIANGLES=' + triangles,
    'JOINTS=' + (skin?.joints?.length ?? 0),
    'REQUIRED_JOINTS=' + requiredJoints.length,
    'PBR_MAPS=' + hasPbr,
    'BUFFER_BYTES=' + actualBufferBytes,
    'FILES=' + JSON.stringify(sizes),
    ...(errors.length ? ['ERRORS=' + errors.join(' | ')] : [])
  ].join('\n') + '\n';
  await fs.writeFile(reportPath, report, 'utf8');
  console.log(report);
} else {
  const report = 'FPS_ARMS=FAILED\n' + errors.join('\n') + '\n';
  await fs.writeFile(reportPath, report, 'utf8');
  console.error(report);
}
if (errors.length) process.exit(1);
