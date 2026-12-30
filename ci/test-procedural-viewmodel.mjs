import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const upstream = path.resolve(process.argv[2] || 'upstream');
const modulePath = path.join(upstream, 'src/cincon/viewmodel/procedural.ts');
const [{ createProceduralBoxingArms }, THREE] = await Promise.all([
  import(pathToFileURL(modulePath).href),
  import(pathToFileURL(path.join(upstream, 'node_modules/three/build/three.module.js')).href)
]);

const generated = createProceduralBoxingArms();
assert.ok(generated.root instanceof THREE.Group, 'builder should return a Three.js group');
assert.equal(generated.rig.left.upperArm.name, 'mixamorigLeftArm');
assert.equal(generated.rig.right.upperArm.name, 'mixamorigRightArm');
assert.equal(generated.rig.leftFingerJoints.length, 15, 'left hand should have 15 independently driven phalange joints');
assert.equal(generated.rig.rightFingerJoints.length, 15, 'right hand should have 15 independently driven phalange joints');

let meshes = 0, vertices = 0, triangles = 0, bones = 0;
const materials = new Map();
generated.root.traverse((object) => {
  if (object.isBone) bones++;
  if (!object.isMesh) return;
  meshes++;
  vertices += object.geometry.getAttribute('position')?.count ?? 0;
  triangles += object.geometry.index ? object.geometry.index.count / 3 : 0;
  const material = Array.isArray(object.material) ? object.material[0] : object.material;
  if (material?.name) materials.set(material.name, material);
});
assert.ok(meshes >= 40, 'anatomy should be built from multiple anatomical surfaces');
assert.ok(meshes <= 65, 'static surfaces should be merged per bone to reduce draw calls');
assert.ok(vertices >= 8000, 'generated anatomy should have dense enough geometry');
assert.ok(triangles >= 14000, 'generated anatomy should have enough surface triangles');
assert.ok(bones >= 35, 'both arms and finger rigs should be present');
for (const name of ['cincon-natural-skin', 'cincon-charcoal-cotton']) {
  const material = materials.get(name);
  assert.ok(material?.map?.isDataTexture, name + ' should have a procedural base-colour texture');
  assert.ok(material?.normalMap?.isDataTexture, name + ' should have a procedural normal map');
  assert.ok(material?.roughnessMap?.isDataTexture, name + ' should have a procedural roughness map');
}
generated.dispose();
console.log('PROCEDURAL_VIEWMODEL=PASS');
console.log('MESHES=' + meshes);
console.log('VERTICES=' + vertices);
console.log('TRIANGLES=' + triangles);
console.log('BONES=' + bones);
