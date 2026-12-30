import fs from 'node:fs/promises';
import path from 'node:path';
const file=path.resolve(process.argv[2]||'upstream/public/cincon-viewmodel/model.glb');
const b=await fs.readFile(file);const fail=s=>{throw Error('OPTIMIZED_GLB_FAILED: '+s)};
if(b.length<20||b.toString('ascii',0,4)!=='glTF'||b.readUInt32LE(4)!==2||b.readUInt32LE(8)!==b.length)fail('invalid GLB v2 header');
let o=12,json=null;
while(o+8<=b.length){let n=b.readUInt32LE(o),t=b.readUInt32LE(o+4);o+=8;if(o+n>b.length)fail('chunk exceeds file bounds');if(t===0x4e4f534a){json=JSON.parse(b.subarray(o,o+n).toString('utf8').trim());break;}o+=n;}
if(!json)fail('missing glTF JSON');
if(!json.extensionsUsed?.includes('EXT_meshopt_compression'))fail('meshopt compression extension missing');
if(!json.extensionsRequired?.includes('EXT_meshopt_compression'))fail('meshopt compression must be declared required');
const meshCount=json.meshes?.length??0,skinCount=json.skins?.length??0,nodeCount=json.nodes?.length??0;
console.log('OPTIMIZED_GLB_COUNTS meshes='+meshCount+' skins='+skinCount+' nodes='+nodeCount);
if(meshCount!==4||skinCount!==2)fail('expected 4 arm/sleeve meshes and 2 skins; got meshes='+meshCount+' skins='+skinCount+' nodes='+nodeCount);
const nodes=json.nodes||[],skins=json.skins||[];
for(let s=0;s<2;s++){
 if(skins[s].joints.length!==26)fail('each hand must contain 26 rig joints');
 const names=skins[s].joints.map(i=>(nodes[i]?.name||'').toLowerCase());
 for(const finger of ['index','middle','ring','little','thumb'])if(!names.some(n=>n.includes(finger)&&/1$/.test(n)))fail('missing '+finger+' first joint');
}
const skinNodes=nodes.filter(n=>Number.isInteger(n.skin));
if(skinNodes.length!==4)fail('expected both sleeves and both arms to be skinned');
const prims=(json.meshes||[]).flatMap(m=>m.primitives||[]);
if(prims.length!==4||prims.some(p=>!p.attributes?.JOINTS_0||!p.attributes?.WEIGHTS_0||!p.attributes?.COLOR_0))fail('each native mesh must retain skin weights and source vertex colours');
const accessors=json.accessors||[];
const triangles=prims.reduce((n,p)=>n+Math.floor((accessors[p.indices]?.count||0)/3),0);
if(triangles<50000||triangles>350000)fail('simplified triangle count outside the browser target: '+triangles);
if(b.length>15*1024*1024)fail('optimized GLB still exceeds 15 MiB: '+b.length);
const report=['OPTIMIZED_GLB=PASS','BYTES='+b.length,'MESHES=4','SKINS=2','JOINTS_PER_ARM=26','FINGER_CHAINS_PER_ARM=5','TRIANGLES='+triangles,'EXTENSION=EXT_meshopt_compression','RUNTIME_ENABLED=PENDING_BROWSER_TEST'].join('\n')+'\n';
console.log(report);await fs.writeFile(path.resolve('native-viewmodel-optimized-validation.txt'),report);
