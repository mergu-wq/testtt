import fs from 'node:fs/promises';
import path from 'node:path';
const file=path.resolve(process.argv[2]||'upstream/public/cincon-viewmodel/model.glb');
const b=await fs.readFile(file);const fail=s=>{throw Error('GLB_VALIDATION_FAILED: '+s)};
if(b.toString('ascii',0,4)!=='glTF'||b.readUInt32LE(4)!==2||b.readUInt32LE(8)!==b.length)fail('invalid GLB header or total length');
let o=12,json=null,bin=null;
while(o<b.length){let n=b.readUInt32LE(o),type=b.readUInt32LE(o+4);o+=8;let chunk=b.subarray(o,o+n);o+=n;if(type===0x4e4f534a)json=JSON.parse(chunk.toString('utf8').trim());if(type===0x004e4942)bin=chunk;}
if(!json||!bin)fail('missing JSON or BIN chunk');
if(json.asset?.version!=='2.0'||json.meshes?.length!==4||json.skins?.length!==2)fail('expected glTF 2.0, 2 fitted sleeves + 2 anatomical arms and 2 skins');
const nodes=json.nodes||[],skins=json.skins||[];
for(let i=0;i<2;i++){
 const skin=skins[i];if(skin.joints.length!==26)fail('each arm must have 26 joints including independent finger chains');
 const names=skin.joints.map(n=>nodes[n]?.name||'');
 for(const f of ['Index','Middle','Ring','Little','Thumb'])if(!names.some(n=>n.toLowerCase().includes(f.toLowerCase()) && /1$/.test(n)))fail('missing '+f+' finger chain');
}
const skinned=nodes.filter(n=>n.skin!==undefined);
if(skinned.length!==4)fail('expected two skinned sleeves and two independently skinned arms');
let weighted=0,vertices=0;
for(const node of skinned){
 const mesh=json.meshes[node.mesh],prim=mesh.primitives[0],ja=json.accessors[prim.attributes.JOINTS_0],wa=json.accessors[prim.attributes.WEIGHTS_0];
 if(!ja||!wa||ja.count!==wa.count)fail('missing or mismatched skin attributes');
 const jv=json.bufferViews[ja.bufferView],wv=json.bufferViews[wa.bufferView];
 const jbase=(jv.byteOffset||0)+(ja.byteOffset||0),wbase=(wv.byteOffset||0)+(wa.byteOffset||0);
 for(let i=0;i<wa.count;i++){
  let sum=0;for(let k=0;k<4;k++)sum+=bin.readFloatLE(wbase+i*16+k*4);
  if(!Number.isFinite(sum)||Math.abs(sum-1)>.002)fail('invalid skin weights at vertex '+i);
  weighted++;
 }
 vertices+=wa.count;
}
if(vertices<10000||b.length>15*1024*1024)fail('unexpected geometry size or GLB exceeds 15 MiB');
const report=['GLB_VALIDATION=PASS','FORMAT=glTF_2.0_binary','MESHES='+json.meshes.length+' (2 sleeves + 2 arms)','SKINS='+skins.length,'JOINTS_PER_ARM=26','FINGER_CHAINS=5_PER_ARM','SKINNED_VERTICES='+weighted,'BYTES='+b.length,'RUNTIME_ENABLED=NOT_YET'].join('\n')+'\n';
await fs.writeFile(path.resolve('native-viewmodel-glb-validation.txt'),report);console.log(report);
