// Offline, deterministic CPU projection of the pinned GLB, using all mesh primitives.
// No new dependencies, remote scripts, answer keys, or WebGL.
import {readFile,writeFile,mkdir,mkdtemp,copyFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {deflateSync} from 'node:zlib';
import {brainNode,nodeVisible,ATLAS_VERSION} from '../src/anatomyActivities.js';
const root=new URL('../public/atlas/',import.meta.url),b=await readFile(new URL('brain.glb',root));
if(b.length!==4650816||createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex')!=='c80dd62202b5cf8a2a43c7a019311781bd95457c')throw Error('Unverified atlas');
const len=b.readUInt32LE(12),g=JSON.parse(b.subarray(20,20+len)),offset=28+len;
const temp=await mkdtemp(join(tmpdir(),'gm-draco-'));
const out=new URL('flat/',root);await mkdir(out,{recursive:true});
const palette={cortex:[198,142,129],cerebellum:[182,125,114],brainstem:[201,165,137],diencephalon:[199,172,163],deep_grey:[181,156,145],white_matter:[231,215,198],ventricles:[170,197,201]};
const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity],meshes=[];
try{
 const file=join(temp,'decoder.cjs');await copyFile(new URL('draco/draco_decoder.js',root),file);
 const D=await createRequire(import.meta.url)(file)({}),decoder=new D.Decoder();
 try{for(const n of g.nodes){
  const node=brainNode(n.extras?.bx_id);if(!node)continue;
  if(n.matrix||n.translation||n.rotation||n.scale||n.children)throw Error('Atlas transforms require review');
  for(const p of g.meshes[n.mesh].primitives){
   const ac=g.accessors[p.attributes.POSITION];
   for(let j=0;j<3;j++){min[j]=Math.min(min[j],ac.min[j]);max[j]=Math.max(max[j],ac.max[j]);}
   if(!nodeVisible(node,'medial-left'))continue;
   const e=p.extensions.KHR_draco_mesh_compression,v=g.bufferViews[e.bufferView],buf=b.subarray(offset+(v.byteOffset||0),offset+(v.byteOffset||0)+v.byteLength);
   const db=new D.DecoderBuffer(),m=new D.Mesh(),arr=new D.DracoFloat32Array(),face=new D.DracoInt32Array();
   try{db.Init(new Int8Array(buf.buffer,buf.byteOffset,buf.byteLength),buf.length);
    const status=decoder.DecodeBufferToMesh(db,m);if(!status.ok())throw Error(status.error_msg());
    decoder.GetAttributeFloatForAllPoints(m,decoder.GetAttributeByUniqueId(m,e.attributes.POSITION),arr);
    const xyz=new Float32Array(m.num_points()*3),indices=new Uint32Array(m.num_faces()*3);
    for(let i=0;i<xyz.length;i++)xyz[i]=arr.GetValue(i);
    for(let i=0;i<m.num_faces();i++){decoder.GetFaceFromMesh(m,i,face);for(let j=0;j<3;j++)indices[i*3+j]=face.GetValue(j);}
    meshes.push({id:node.id,xyz,indices,color:palette[node.category]||[200,190,183]});
   }finally{D.destroy(face);D.destroy(arr);D.destroy(m);D.destroy(db);}
  }
 }}finally{D.destroy(decoder);}
}finally{await rm(temp,{recursive:true,force:true});}
const center=min.map((v,i)=>(v+max[i])/2),scale=1.7/Math.hypot(...max.map((v,i)=>(v-min[i])/2));
if(meshes.length<100||!Number.isFinite(scale))throw Error('Incomplete anatomy geometry');
const crcTable=Array.from({length:256},(_,i)=>{let c=i;for(let j=0;j<8;j++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
function chunk(type,data){const t=Buffer.from(type),body=Buffer.concat([t,data]),h=Buffer.alloc(4),c=Buffer.alloc(4);h.writeUInt32BE(data.length);let crc=0xffffffff;for(const byte of body)crc=crcTable[(crc^byte)&255]^(crc>>>8);c.writeUInt32BE((crc^0xffffffff)>>>0);return Buffer.concat([h,body,c]);}
function png(w,h,rgb){const header=Buffer.alloc(13);header.writeUInt32BE(w);header.writeUInt32BE(h,4);header[8]=8;header[9]=2;const raw=Buffer.alloc(h*(w*3+1));for(let y=0;y<h;y++)rgb.copy(raw,y*(w*3+1)+1,y*w*3,(y+1)*w*3);return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',deflateSync(raw,{level:9})),chunk('IEND',Buffer.alloc(0))]);}
const manifest={atlas:ATLAS_VERSION,center,scale,xMin:min[0],xMax:max[0],views:{}};
for(const [name,zlo,zhi,ylo,yhi,w,h] of [['detail',-.012,.048,1.58,1.64,720,720],['whole',-.09,.105,1.53,1.74,720,775]]){
 const zbuf=new Float64Array(w*h).fill(Infinity),ids=new Int16Array(w*h).fill(-1),rgb=Buffer.alloc(w*h*3,255);
 for(const {id,xyz,indices,color} of meshes){
  if(id<0||id>=511)throw Error('Unsupported atlas ID');
  const v=new Float64Array(xyz.length);
  for(let i=0;i<xyz.length;i+=3){v[i]=(zhi-xyz[i+2])/(zhi-zlo)*w;v[i+1]=(yhi-xyz[i+1])/(yhi-ylo)*h;v[i+2]=xyz[i];}
  for(let t=0;t<indices.length;t+=3){
   const a=indices[t]*3,b=indices[t+1]*3,c=indices[t+2]*3,ax=v[a],ay=v[a+1],bx=v[b],by=v[b+1],cx=v[c],cy=v[c+1];
   const den=(by-cy)*(ax-cx)+(cx-bx)*(ay-cy);if(Math.abs(den)<1e-10)continue;
   const left=Math.max(0,Math.floor(Math.min(ax,bx,cx))),right=Math.min(w-1,Math.ceil(Math.max(ax,bx,cx))),top=Math.max(0,Math.floor(Math.min(ay,by,cy))),bottom=Math.min(h-1,Math.ceil(Math.max(ay,by,cy)));
   const ux=xyz[b]-xyz[a],uy=xyz[b+1]-xyz[a+1],uz=xyz[b+2]-xyz[a+2],vx=xyz[c]-xyz[a],vy=xyz[c+1]-xyz[a+1],vz=xyz[c+2]-xyz[a+2],nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx,shade=.68+.32*Math.abs(nx)/(Math.hypot(nx,ny,nz)||1);
   for(let y=top;y<=bottom;y++)for(let x=left;x<=right;x++){
    const p=((by-cy)*(x+.5-cx)+(cx-bx)*(y+.5-cy))/den,q=((cy-ay)*(x+.5-cx)+(ax-cx)*(y+.5-cy))/den,r=1-p-q;if(Math.min(p,q,r)<-1e-7)continue;
    const depth=p*v[a+2]+q*v[b+2]+r*v[c+2],k=y*w+x;if(depth>=zbuf[k])continue;
    zbuf[k]=depth;ids[k]=id;for(let j=0;j<3;j++)rgb[k*3+j]=Math.round(color[j]*shade);
   }
  }
 }
 const mask=Buffer.alloc(w*h*3),counts=new Map();
 for(let k=0;k<ids.length;k++){const id=ids[k];if(id<0)continue;counts.set(id,(counts.get(id)||0)+1);const depth=Math.round(32767*Math.max(0,Math.min(1,(zbuf[k]-min[0])/(max[0]-min[0]))));mask.writeUIntLE((id+1)+512*depth,k*3,3);
  const x=k%w,y=Math.floor(k/w);if(x>0&&y>0&&(ids[k-1]!==id||ids[k-w]!==id))for(let j=0;j<3;j++)rgb[k*3+j]=Math.round(rgb[k*3+j]*.76);
 }
 if((counts.get(10)||0)<100||(counts.get(218)||0)<100)throw Error('Both pituitary subdivisions must be visible in '+name);
 manifest.views[name]={w,h,zlo,zhi,ylo,yhi};await writeFile(new URL(name+'.png',out),png(w,h,rgb));await writeFile(new URL(name+'-mask.png',out),png(w,h,mask));
 console.log(name+' projection: '+counts.size+' structures; anterior/posterior pixels '+counts.get(10)+'/'+counts.get(218));
}
await writeFile(new URL('manifest.json',out),JSON.stringify(manifest));
