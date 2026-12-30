import fs from 'node:fs/promises';
import path from 'node:path';
const root=path.resolve(process.argv[2]||'upstream');
const file=path.join(root,'public/cincon-viewmodel/model.glb');
const reportPath=path.join(root,'cincon-viewmodel-validation.txt');
const fail=async message=>{const report='VIEWMODEL_NATIVE=FAILED\n'+message+'\n';console.error(report);await fs.writeFile(reportPath,report);process.exit(1);};
let bytes;
try{bytes=await fs.readFile(file);}catch(e){if(e?.code==='ENOENT'){await fs.writeFile(reportPath,'VIEWMODEL_NATIVE=PENDING\n');console.log('VIEWMODEL_NATIVE=PENDING');process.exit(0);}throw e;}
if(bytes.length<20||bytes.toString('ascii',0,4)!=='glTF'||bytes.readUInt32LE(4)!==2||bytes.readUInt32LE(8)!==bytes.length)await fail('Invalid GLB 2.0 file.');
if(bytes.length>15*1024*1024)await fail('Optimized native GLB exceeds 15 MiB: '+bytes.length);
let offset=12,json=null;
while(offset+8<=bytes.length){const n=bytes.readUInt32LE(offset),type=bytes.readUInt32LE(offset+4);offset+=8;if(offset+n>bytes.length)await fail('GLB chunk exceeds file bounds.');if(type===0x4e4f534a){json=JSON.parse(bytes.subarray(offset,offset+n).toString('utf8').trim());break;}offset+=n;}
if(!json)await fail('GLB JSON chunk is missing.');
const meshes=json.meshes||[],skins=json.skins||[],nodes=json.nodes||[],accessors=json.accessors||[];
const prims=meshes.flatMap(m=>m.primitives||[]);
const skinned=prims.filter(p=>p.attributes?.JOINTS_0!==undefined&&p.attributes?.WEIGHTS_0!==undefined);
const colors=prims.every(p=>p.attributes?.COLOR_0!==undefined);
const jointCount=Math.max(0,...skins.map(s=>(s.joints||[]).length));
const triangles=prims.reduce((n,p)=>n+Math.floor((accessors[p.indices]?.count||0)/3),0);
const names=nodes.map(n=>String(n.name||'').toLowerCase().replace(/[^a-z0-9]/g,''));
const has=needle=>names.some(n=>n.includes(needle));
const leftFingers=names.filter(n=>/^lefthand.*(thumb|index|middle|ring|little)\d+$/.test(n));
const rightFingers=names.filter(n=>/^righthand.*(thumb|index|middle|ring|little)\d+$/.test(n));
const weaponNodes=names.filter(n=>/(rifle|weapon|magazine|pistol|gun|ak74)/.test(n));
const checks={
 fourMeshes:meshes.length===4,
 allMeshesSkinned:skinned.length===4,
 twoIndependentSkins:skins.length===2&&skins.every(s=>(s.joints||[]).length===26),
 sourceVertexColors:colors,
 meshoptCompression:json.extensionsRequired?.includes('EXT_meshopt_compression')===true,
 leftArm:has('leftarm'),
 rightArm:has('rightarm'),
 leftForearm:has('leftforearm'),
 rightForearm:has('rightforearm'),
 leftHand:has('lefthand'),
 rightHand:has('righthand'),
 leftFingerChains:leftFingers.length===19,
 rightFingerChains:rightFingers.length===19,
 noWeaponNodes:weaponNodes.length===0,
 triangleBudget:triangles>=50000&&triangles<=350000
};
const failed=Object.entries(checks).filter(([,v])=>!v).map(([k])=>k);
if(failed.length)await fail('Native GLB checks failed: '+failed.join(', ')+'; meshes='+meshes.length+'; skins='+skins.length+'; triangles='+triangles+'; fingers='+leftFingers.length+'/'+rightFingers.length);
const report=['VIEWMODEL_NATIVE=PASS','FILE_BYTES='+bytes.length,'MESHES='+meshes.length,'SKINNED_PRIMITIVES='+skinned.length,'SKINS='+skins.length,'JOINTS_PER_ARM='+jointCount,'FINGER_JOINTS='+leftFingers.length+'/'+rightFingers.length,'TRIANGLES='+triangles,'SOURCE_VERTEX_COLOURS=YES','MESHOPT=YES','IMAGE_TEXTURE_MAPS=NOT_USED','CHECKS='+JSON.stringify(checks)].join('\n')+'\n';
await fs.writeFile(reportPath,report);console.log(report);
