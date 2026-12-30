import path from 'node:path';
import fs from 'node:fs/promises';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, simplify, meshopt, prune } from '@gltf-transform/functions';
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
  dedup(),
  simplify({simplifier:MeshoptSimplifier,ratio:0.42,error:0.002,lockBorder:true}),
  meshopt({encoder:MeshoptEncoder,level:'high'}),
  prune()
);
await io.write(output,document);
const after=await fs.stat(output);
const report=[
 'NATIVE_GLB_OPTIMIZATION=PASS',
 'SOURCE=SamG-Coder/nobody-native',
 'SIMPLIFY_VERTEX_RATIO=0.42',
 'SIMPLIFY_ERROR=0.002',
 'MESHOPT=high',
 'RAW_BYTES='+before.size,
 'FINAL_BYTES='+after.size,
 'SAVED_BYTES='+(before.size-after.size),
 'OUTPUT='+output
].join('\n')+'\n';
console.log(report);
await fs.writeFile(path.resolve('native-viewmodel-optimization.txt'),report);
