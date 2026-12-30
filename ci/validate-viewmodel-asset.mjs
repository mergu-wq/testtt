import fs from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve(process.argv[2] || 'upstream');
const assetPath = path.join(root, 'public', 'cincon-viewmodel', 'model.glb');
const reportPath = path.join(root, 'cincon-viewmodel-validation.txt');

function fail(message) {
  const report = 'VIEWMODEL_V2=FAILED\n' + message + '\n';
  console.error(report);
  return fs.writeFile(reportPath, report).then(() => process.exit(1));
}

let bytes;
try {
  bytes = await fs.readFile(assetPath);
} catch (error) {
  if (error?.code === 'ENOENT') {
    const report = [
      'VIEWMODEL_V2=PENDING',
      'ASSET=public/cincon-viewmodel/model.glb',
      'NOTE=No v2 model is bundled yet; the legacy arms overlay remains active.'
    ].join('\n') + '\n';
    await fs.writeFile(reportPath, report, 'utf8');
    console.log(report);
    process.exit(0);
  }
  throw error;
}

if (bytes.length < 20) await fail('GLB is too small to be valid.');
if (bytes.readUInt32LE(0) !== 0x46546c67) await fail('Invalid GLB magic; expected glTF binary.');
if (bytes.readUInt32LE(4) !== 2) await fail('Only GLB version 2 is supported.');
if (bytes.readUInt32LE(8) !== bytes.length) await fail('GLB header length does not match file size.');
if (bytes.length > 15 * 1024 * 1024) await fail('GLB exceeds the 15 MiB browser asset budget.');

let offset = 12;
let json = null;
while (offset + 8 <= bytes.length) {
  const chunkLength = bytes.readUInt32LE(offset);
  const chunkType = bytes.readUInt32LE(offset + 4);
  offset += 8;
  if (offset + chunkLength > bytes.length) await fail('GLB chunk exceeds file bounds.');
  if (chunkType === 0x4e4f534a) {
    json = JSON.parse(bytes.subarray(offset, offset + chunkLength).toString('utf8').replace(/\u0000+$/g, '').trim());
    break;
  }
  offset += chunkLength;
}
if (!json) await fail('GLB JSON chunk is missing.');

const meshes = json.meshes ?? [];
const materials = json.materials ?? [];
const images = json.images ?? [];
const skins = json.skins ?? [];
const nodes = json.nodes ?? [];
const primitives = meshes.flatMap((mesh) => mesh.primitives ?? []);
const skinnedPrimitives = primitives.filter((primitive) =>
  Object.prototype.hasOwnProperty.call(primitive.attributes ?? {}, 'JOINTS_0') &&
  Object.prototype.hasOwnProperty.call(primitive.attributes ?? {}, 'WEIGHTS_0')
);
const accessors = json.accessors ?? [];
const jointCount = Math.max(0, ...skins.map((skin) => (skin.joints ?? []).length));
const triangleCount = primitives.reduce((sum, primitive) => {
  const accessorIndex = primitive.indices ?? primitive.attributes?.POSITION;
  const count = Number(accessors[accessorIndex]?.count ?? 0);
  const mode = primitive.mode ?? 4;
  if (mode === 4) return sum + Math.floor(count / 3);
  if (mode === 5 || mode === 6) return sum + Math.max(0, count - 2);
  return sum;
}, 0);
const materialNames = materials.map((material) => String(material.name ?? '').toLowerCase());
const hasSkin = materialNames.some((name) => /(skin|flesh|body)/i.test(name));
const hasShirt = materialNames.some((name) => /(shirt|cloth|fabric|cotton)/i.test(name));
const forbiddenNames = nodes.map((node) => String(node.name ?? '')).filter((name) => /(ak74|rifle|weapon|magazine|pistol|gun)/i.test(name));
const names = nodes.map((node) => String(node.name ?? '').toLowerCase().replace(/mixamorig/g, '').replace(/[^a-z0-9]/g, ''));
const containsAny = (list) => list.some((needle) => names.some((name) => name.includes(needle)));
const missing = [];
for (const [label, aliases] of [
  ['left upper arm', ['leftarm', 'upperarml', 'arml']],
  ['right upper arm', ['rightarm', 'upperarmr', 'armr']],
  ['left forearm', ['leftforearm', 'forearml']],
  ['right forearm', ['rightforearm', 'forearmr']],
  ['left hand', ['lefthand', 'handl']],
  ['right hand', ['righthand', 'handr']]
]) if (!containsAny(aliases)) missing.push(label);

const leftFingerNames = names.filter((name) => /lefthand.*(thumb|index|middle|ring|pinky|little|finger)|handl.*(thumb|index|middle|ring|pinky|little|finger)|(thumb|index|middle|ring|pinky|little|finger).*l$/i.test(name));
const rightFingerNames = names.filter((name) => /righthand.*(thumb|index|middle|ring|pinky|little|finger)|handr.*(thumb|index|middle|ring|pinky|little|finger)|(thumb|index|middle|ring|pinky|little|finger).*r$/i.test(name));
const fingerNames = [...new Set([...leftFingerNames, ...rightFingerNames])];
const namedMaterials = materials.map((material) => ({
  name: String(material.name ?? '').toLowerCase(),
  hasBaseColor: Boolean(material.pbrMetallicRoughness?.baseColorTexture),
  hasNormal: Boolean(material.normalTexture)
}));
const skinMaterial = namedMaterials.find((material) => /(skin|flesh|body)/i.test(material.name));
const shirtMaterial = namedMaterials.find((material) => /(shirt|cloth|fabric|cotton)/i.test(material.name));
const checks = {
  meshes: meshes.length > 0,
  skinnedPrimitives: skinnedPrimitives.length > 0,
  jointCount: jointCount >= 35,
  skinAndShirtMaterials: hasSkin && hasShirt && Boolean(skinMaterial?.hasBaseColor) && Boolean(shirtMaterial?.hasBaseColor),
  normalMaps: namedMaterials.some((material) => material.hasNormal),
  images: images.length >= 2,
  requiredArmBones: missing.length === 0,
  fingerJoints: leftFingerNames.length >= 10 && rightFingerNames.length >= 10,
  noWeaponNodes: forbiddenNames.length === 0,
  triangleBudget: triangleCount >= 20000 && triangleCount <= 120000
};
const problems = [];
if (!checks.meshes) problems.push('No mesh objects.');
if (!checks.skinnedPrimitives) problems.push('No skinned primitives with JOINTS_0 and WEIGHTS_0.');
if (!checks.jointCount) problems.push('Expected at least 35 skin joints; found ' + jointCount + '.');
if (!checks.skinAndShirtMaterials) problems.push('Separate skin and shirt materials with base-colour maps are required.');
if (!checks.normalMaps) problems.push('At least one normal map is required; normal maps on both skin and shirt are preferred.');
if (!checks.images) problems.push('At least two embedded or referenced texture images are required.');
if (!checks.requiredArmBones) problems.push('Missing semantic arm joints: ' + missing.join(', '));
if (!checks.fingerJoints) problems.push('Expected at least 10 named finger joints per hand; found ' + leftFingerNames.length + ' left and ' + rightFingerNames.length + ' right.');
if (!checks.noWeaponNodes) problems.push('Weapon-like nodes must not ship in the first-person viewmodel: ' + forbiddenNames.join(', '));
if (!checks.triangleBudget) problems.push('Expected 20k–120k triangles for the browser viewmodel; found ' + triangleCount + '.');

const report = [
  'VIEWMODEL_V2=' + (problems.length ? 'FAILED' : 'PASS'),
  'FILE_BYTES=' + bytes.length,
  'MESHES=' + meshes.length,
  'PRIMITIVES=' + primitives.length,
  'SKINNED_PRIMITIVES=' + skinnedPrimitives.length,
  'JOINTS=' + jointCount,
  'MATERIALS=' + materialNames.join(', '),
  'TEXTURE_IMAGES=' + images.length,
  'TRIANGLES=' + triangleCount,
  'LEFT_FINGER_JOINTS=' + leftFingerNames.length,
  'RIGHT_FINGER_JOINTS=' + rightFingerNames.length,
  'CHECKS=' + JSON.stringify(checks),
  ...(problems.length ? ['PROBLEMS=' + problems.join(' | ')] : [])
].join('\n') + '\n';

await fs.writeFile(reportPath, report, 'utf8');
console.log(report);
if (problems.length) process.exit(1);
