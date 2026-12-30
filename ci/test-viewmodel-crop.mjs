import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const upstream = path.resolve(process.argv[2] || 'upstream');
const runtimePath = path.join(upstream, 'src/cincon/viewmodel/rig.ts');
const [{ cropCinconViewModelToUpperBody }, THREE] = await Promise.all([
  import(pathToFileURL(runtimePath).href),
  import(pathToFileURL(path.join(upstream, 'node_modules/three/build/three.module.js')).href)
]);

const root = new THREE.Group();
const bones = ['mixamorigSpine', 'mixamorigLeftArm', 'mixamorigRightForeArm', 'mixamorigHead'].map((name) => {
  const bone = new THREE.Bone();
  bone.name = name;
  return bone;
});
root.add(bones[0]);
bones[0].add(bones[1], bones[2], bones[3]);

const geometry = new THREE.BufferGeometry();
geometry.setAttribute('position', new THREE.Float32BufferAttribute([
  // Chest triangle: must be removed even though it belongs to the same skinned mesh.
  0, 0, 0,  1, 0, 0,  0, 1, 0,
  // Left upper-arm triangle: retained.
  2, 0, 0,  3, 0, 0,  2, 1, 0,
  // Right forearm triangle: retained.
  -2, 0, 0,  -3, 0, 0,  -2, 1, 0,
  // Head triangle: removed.
  0, 2, 0,  1, 2, 0,  0, 3, 0
], 3));
geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute([
  0,0,0,0, 0,0,0,0, 0,0,0,0,
  1,0,0,0, 1,0,0,0, 1,0,0,0,
  2,0,0,0, 2,0,0,0, 2,0,0,0,
  3,0,0,0, 3,0,0,0, 3,0,0,0
], 4));
geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute([
  1,0,0,0, 1,0,0,0, 1,0,0,0,
  1,0,0,0, 1,0,0,0, 1,0,0,0,
  1,0,0,0, 1,0,0,0, 1,0,0,0,
  1,0,0,0, 1,0,0,0, 1,0,0,0
], 4));
geometry.setIndex([0,1,2,3,4,5,6,7,8,9,10,11]);

const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshStandardMaterial());
mesh.name = 'Body';
root.add(mesh);
mesh.bind(new THREE.Skeleton(bones));

const result = cropCinconViewModelToArms(root);
assert.equal(result.keptTriangles, 2, 'left and right arm faces should remain');
assert.equal(result.removedTriangles, 2, 'chest and head faces must be excluded');
assert.equal(mesh.geometry.index.count, 6, 'only the two arm triangles should be rendered');
assert.ok(mesh.geometry.boundingBox.max.y <= 1.01, 'head vertices must not expand viewmodel bounds');
assert.equal(mesh.frustumCulled, false, 'first-person geometry should not disappear at frustum edges');

console.log('VIEWMODEL_ARMS_ONLY_CROP=PASS');
console.log('KEPT_TRIANGLES=' + result.keptTriangles);
console.log('REMOVED_TRIANGLES=' + result.removedTriangles);
