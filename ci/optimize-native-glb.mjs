import path from 'node:path';
import fs from 'node:fs/promises';
import { NodeIO, PropertyType } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { simplify, meshopt, dedup } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';

const input=path.resolve(process.argv[2]||'upstream/public/cincon-viewmodel/model-raw.glb');
const output=path.resolve(process.argv[3]||'upstream/public/cincon-viewmodel/model.glb');
await MeshoptEncoder.ready;
await MeshoptSimplifier.ready;
const io=new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({'meshopt.encoder':MeshoptEncoder});
const document=await io.read(input);
const before=await fs.stat(input);
await document.transform(
  simplify({simplifier:MeshoptSimplifier,ratio:0.42,error:0.002,lockBorder:true,cleanup:false}),
  meshopt({encoder:MeshoptEncoder,level:'high',cleanup:false})
);
// Simplification may clone Skin records while preserving the same joint nodes.
// Merge only truly identical skins; never prune or deduplicate the arm bones.
await document.transform(dedup({propertyTypes:[PropertyType.SKIN],keepUniqueNames:false}));
await io.write(output,document);
const after=await fs.stat(output);
const report=[
 'NATIVE_GLB_OPTIMIZATION=PASS',
 'SOURCE=SamG-Coder/nobody-native',
 'SIMPLIFY_VERTEX_RATIO=0.42',
 'SIMPLIFY_ERROR=0.002',
 'CLEANUP=DISABLED_TO_PRESERVE_SKINS',
 'MESHOPT=high',
 'RAW_BYTES='+before.size,
 'FINAL_BYTES='+after.size,
 'SAVED_BYTES='+(before.size-after.size),
 'OUTPUT='+output
].join('\n')+'\n';
console.log(report);
await fs.writeFile(path.resolve('native-viewmodel-optimization.txt'),report);
