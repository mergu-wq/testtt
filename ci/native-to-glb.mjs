import fs from 'node:fs/promises';
import path from 'node:path';
const src=path.resolve(process.argv[2]||'upstream/out/CinconViewModel.nobody');
const dst=path.resolve(process.argv[3]||'upstream/public/cincon-viewmodel/model.glb');
const b=await fs.readFile(src);if(b.subarray(0,8).toString()!=='NOBODY01')throw Error('Bad NOBODY signature');
let o=8;const nm=b.readUInt32LE(o);o+=4;const meshes=[];
for(let m=0;m<nm;m++){const mat=b.readUInt32LE(o),nv=b.readUInt32LE(o+4),ni=b.readUInt32LE(o+8);o+=12;const vs=[];
for(let i=0;i<nv;i++){let q=o+i*52;vs.push({p:[0,1,2].map(k=>b.readFloatLE(q+k*4)),n:[0,1,2].map(k=>b.readFloatLE(q+12+k*4)),uv:[b.readFloatLE(q+24),b.readFloatLE(q+28)],c:[0,1,2].map(k=>b.readFloatLE(q+32+k*4))});}
o+=nv*52;const ix=new Uint32Array(ni);for(let i=0;i<ni;i++)ix[i]=b.readUInt32LE(o+i*4);o+=ni*4;meshes.push({mat,vs,ix});}
if(o!==b.length||nm!==3||meshes[0].mat!==4||meshes[1].mat!==1||meshes[2].mat!==1)throw Error('Unexpected upstream mesh layout');
function keepNativeSleeve(mesh,sign){
 const used=new Map(),vs=[],ix=[];
 for(let t=0;t<mesh.ix.length;t+=3){
  const tri=[mesh.ix[t],mesh.ix[t+1],mesh.ix[t+2]].map(i=>mesh.vs[i]);
  // Split the connected native tee into two sleeve panels, each skinned to
  // its matching armature so the cloth follows shoulder and upper-arm motion.
  if(!tri.every(v=>sign*v.p[0]>.155 && v.p[1]<-.19 && v.p[1]>-.49))continue;
  for(let k=0;k<3;k++){const old=mesh.ix[t+k];let n=used.get(old);if(n===undefined){n=vs.length;used.set(old,n);vs.push(mesh.vs[old]);}ix.push(n);}
 }
 if(ix.length<300)throw Error('Native sleeve crop removed too much geometry on side '+sign+'.');
 return {...mesh,vs,ix:Uint32Array.from(ix)};
}
const sleeves=[keepNativeSleeve(meshes[0],1),keepNativeSleeve(meshes[0],-1)];
const chunks=[];let bl=0;const views=[],acc=[];
function add(raw,target){let pad=(4-bl%4)%4;if(pad){chunks.push(Buffer.alloc(pad));bl+=pad;}let buf=Buffer.isBuffer(raw)?raw:Buffer.from(raw.buffer,raw.byteOffset,raw.byteLength);let v={buffer:0,byteOffset:bl,byteLength:buf.length};if(target)v.target=target;views.push(v);chunks.push(buf);bl+=buf.length;return views.length-1;}
function ac(raw,ct,type,count,target,min,max){let v=add(raw,target);acc.push({bufferView:v,componentType:ct,type,count,...(min?{min}:{}),...(max?{max}:{})});return acc.length-1;}
const F=a=>Float32Array.from(a),U=a=>Uint32Array.from(a),S=a=>Uint16Array.from(a);
const glMeshes=[],nodes=[],skins=[],roots=[];
const mats=[{name:'Native shirt fabric',pbrMetallicRoughness:{baseColorFactor:[1,1,1,1],metallicFactor:0,roughnessFactor:.72},doubleSided:true},{name:'Native spectral skin',pbrMetallicRoughness:{baseColorFactor:[1,1,1,1],metallicFactor:0,roughnessFactor:.62},doubleSided:true}];
function meshOut(m,name,skin,js,ws){let ps=m.vs.map(v=>v.p),ns=m.vs.map(v=>v.n),uv=m.vs.map(v=>v.uv),cs=m.vs.map(v=>[...v.c,1]);let lo=[0,1,2].map(k=>Math.min(...ps.map(v=>v[k]))),hi=[0,1,2].map(k=>Math.max(...ps.map(v=>v[k])));
let a={POSITION:ac(F(ps.flat()),5126,'VEC3',ps.length,34962,lo,hi),NORMAL:ac(F(ns.flat()),5126,'VEC3',ns.length,34962),TEXCOORD_0:ac(F(uv.flat()),5126,'VEC2',uv.length,34962),COLOR_0:ac(F(cs.flat()),5126,'VEC4',cs.length,34962)};
if(js){a.JOINTS_0=ac(S(js.flat()),5123,'VEC4',js.length,34962);a.WEIGHTS_0=ac(F(ws.flat()),5126,'VEC4',ws.length,34962);}
let mi=glMeshes.push({name,primitives:[{attributes:a,indices:ac(m.ix,5125,'SCALAR',m.ix.length,34963),material:m.mat===4?0:1,mode:4}]})-1;
let ni=nodes.push({name,mesh:mi,...(skin!==null?{skin}:{})})-1;return ni;}

function segdist(p,a,c){let d=c.map((v,i)=>v-a[i]),q=p.map((v,i)=>v-a[i]),t=Math.max(0,Math.min(1,q.reduce((s,v,i)=>s+v*d[i],0)/(d.reduce((s,v)=>s+v*v,0)||1)));return Math.hypot(...p.map((v,i)=>v-a[i]-t*d[i]));}
function makeWeights(mesh,rig,side){
 const segments=[];
 for(let i=1;i<=5;i++)segments.push({a:rig[i].pos,c:rig[i+1].pos,j0:i,j1:i+1,scale:i===1?.12:.1});
 const starts=[7,11,15,19,23];
 for(let f=0;f<5;f++){const n=f===4?3:4,chain=[6,...Array.from({length:n},(_,k)=>starts[f]+k)];for(let k=0;k<chain.length-1;k++)segments.push({a:rig[chain[k]].pos,c:rig[chain[k+1]].pos,j0:chain[k],j1:chain[k+1],scale:.025});}
 const joints=[],weights=[];
 for(const v of mesh.vs){const q=v.p;let cands=segments.filter((x,i)=>q[1]<-.855?i>=5:i<5).map(x=>({x,d:segdist(q,x.a,x.c)})).sort((a,b)=>a.d-b.d).slice(0,2);
  if(!cands.length)cands=segments.slice(0,5).map(x=>({x,d:segdist(q,x.a,x.c)})).sort((a,b)=>a.d-b.d).slice(0,2);
  const w=cands.map(x=>Math.max(1e-8,Math.exp(-Math.pow(x.d/x.x.scale,2)))),sum=w.reduce((a,b)=>a+b,0)||1;
  joints.push([cands[0].x.j0,cands[1]?.x.j1??cands[0].x.j1,0,0]);weights.push([w[0]/sum,(w[1]||0)/sum,0,0]);
 }
 return {joints,weights};
}
function rigFor(side){let s=side===0?1:-1,arr=[];function push(name,parent,pos){arr.push({name,parent,pos});return arr.length-1;}
const prefix=side?'Right':'Left';push(prefix+'Root',-1,[0,0,0]);push(prefix+'Shoulder',0,[s*.185,-.17,-.035]);push(prefix+'Arm',1,[s*.218,-.35,-.025]);push(prefix+'Elbow',2,[s*.232,-.515,-.02]);push(prefix+'ForeArm',3,[s*.25,-.68,.005]);push(prefix+'Wrist',4,[s*.258,-.78,.03]);push(prefix+'Hand',5,[s*.258,-.835,.03]);
const z=[-.031,-.0105,.0105,.032,.055],xmm=[-3,1,3,2,-7],drop=[.088,.097,.099,.095,.045],len=[.075,.088,.094,.087,.058],sway=.125;
for(let f=0;f<5;f++){let par=6,n=f===4?3:4;for(let k=1;k<=n;k++){let t=k/n,d=drop[f]+len[f]*t;let yy=f===4?-.78-d: -.78-d;let zz=.038+z[f]+(f===4?.018*t:0)+sway*d;let xx=.261+xmm[f]*.001+(f===4?-.036*t:0)+.035*d;par=push((side?'Right':'Left')+'Hand'+['Index','Middle','Ring','Little','Thumb'][f]+k,par,[s*xx,yy,zz]);}}
return arr;}
for(let side=0;side<2;side++){let r=rigFor(side),jn=[];
for(let i=0;i<r.length;i++){let x=r[i],local=x.parent<0?x.pos:x.pos.map((v,k)=>v-r[x.parent].pos[k]);let ni=nodes.push({name:x.name,translation:local})-1;jn.push(ni);if(x.parent>=0){nodes[jn[x.parent]].children??=[];nodes[jn[x.parent]].children.push(ni);}}
roots.push(jn[0]);let ib=[];for(let x of r){let [a,y,z]=x.pos;ib.push(1,0,0,0,0,1,0,0,0,0,1,0,-a,-y,-z,1);}
let iba=ac(F(ib),5126,'MAT4',r.length);let si=skins.push({name:(side?'Right':'Left')+' articulated arm, hand and finger rig',joints:jn,skeleton:jn[0],inverseBindMatrices:iba})-1;
let armWeights=makeWeights(meshes[side+1],r,side);let jj=armWeights.joints,ww=armWeights.weights;
let sleeveWeights=makeWeights(sleeves[side],r,side);let sleeveNode=meshOut(sleeves[side],(side?'Right':'Left')+' fitted shirt sleeve',si,sleeveWeights.joints,sleeveWeights.weights);roots.push(sleeveNode);let ni=meshOut(meshes[side+1],(side?'Right':'Left')+' anatomical arm and independently articulated fingers',si,jj,ww);roots.push(ni);}
const gltf={asset:{version:'2.0',generator:'Cincon native Nobody C++ geometry exporter'},scene:0,scenes:[{nodes:roots}],nodes,meshes:glMeshes,skins,materials:mats,accessors:acc,bufferViews:views,buffers:[{byteLength:bl}]};
let js=Buffer.from(JSON.stringify(gltf)),jp=(4-js.length%4)%4,bin=Buffer.concat([...chunks,Buffer.alloc((4-bl%4)%4)]),total=12+8+js.length+jp+8+bin.length;
let h=Buffer.alloc(12);h.write('glTF');h.writeUInt32LE(2,4);h.writeUInt32LE(total,8);let jh=Buffer.alloc(8);jh.writeUInt32LE(js.length+jp);jh.writeUInt32LE(0x4e4f534a,4);let bh=Buffer.alloc(8);bh.writeUInt32LE(bin.length);bh.writeUInt32LE(0x004e4942,4);
await fs.mkdir(path.dirname(dst),{recursive:true});await fs.writeFile(dst,Buffer.concat([h,jh,js,Buffer.alloc(jp,32),bh,bin]));
console.log('GLB_EXPORT=PASS\nMESHES=4\nSKINS=2\nJOINTS_PER_ARM='+rigFor(0).length+'\nFINGER_CHAINS=5_PER_ARM\nOUTPUT='+dst+'\nBYTES='+total);
