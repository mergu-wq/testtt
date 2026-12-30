import fs from 'node:fs/promises';
import path from 'node:path';

const file = path.resolve(process.argv[2] || 'upstream/out/CinconViewModel.nobody');
const bytes = await fs.readFile(file);
let offset = 0;
const fail = (message) => { throw new Error('NATIVE_VIEWMODEL=FAILED ' + message); };
if (bytes.length < 12 || bytes.subarray(0, 8).toString('ascii') !== 'NOBODY01') fail('invalid native mesh signature');
offset = 8;
const meshCount = bytes.readUInt32LE(offset); offset += 4;
if (meshCount !== 3) fail('expected shirt + two arms, got ' + meshCount);
const materials = [];
let vertices = 0, triangles = 0;
for (let mesh = 0; mesh < meshCount; mesh++) {
  if (offset + 12 > bytes.length) fail('truncated mesh header');
  const material = bytes.readUInt32LE(offset);
  const vertexCount = bytes.readUInt32LE(offset + 4);
  const indexCount = bytes.readUInt32LE(offset + 8);
  offset += 12;
  if (!vertexCount || !indexCount || indexCount % 3) fail('invalid mesh counts at mesh ' + mesh);
  const vertexBytes = vertexCount * 52;
  const indexBytes = indexCount * 4;
  if (offset + vertexBytes + indexBytes > bytes.length) fail('truncated mesh data at mesh ' + mesh);
  if (mesh === 0 && material !== 4) fail('first mesh is not the upstream cloth shirt');
  if (mesh > 0 && material !== 1) fail('arm mesh is not the upstream skin material');
  for (let at = offset; at < offset + vertexBytes; at += 4) {
    const value = bytes.readFloatLE(at);
    if (!Number.isFinite(value)) fail('non-finite vertex data at mesh ' + mesh);
  }
  offset += vertexBytes + indexBytes;
  materials.push(material);
  vertices += vertexCount;
  triangles += indexCount / 3;
}
if (offset !== bytes.length) fail('unexpected trailing bytes');
if (vertices < 10000 || triangles < 10000) fail('native source geometry unexpectedly small');
const report = [
  'NATIVE_VIEWMODEL=PASS',
  'SOURCE=SamG-Coder/nobody-native',
  'MESHES=' + meshCount,
  'MATERIAL_IDS=' + materials.join(','),
  'VERTICES=' + vertices,
  'TRIANGLES=' + triangles,
  'BYTES=' + bytes.length,
  'RIG=NOT_YET_ADDED',
  'FORMAT=UPSTREAM_NOBODY_STAGE'
].join('\\n') + '\\n';
console.log(report);
await fs.writeFile(path.resolve('native-viewmodel-export-validation.txt'), report);
