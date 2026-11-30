import {readFileSync} from 'node:fs';
import {inflateSync} from 'node:zlib';
export const manifest=JSON.parse(readFileSync('public/atlas/flat/manifest.json','utf8'));
export function pixels(view){const b=readFileSync('public/atlas/flat/'+view+'-mask.png'),w=b.readUInt32BE(16),h=b.readUInt32BE(20),parts=[];for(let i=8;i<b.length;){const n=b.readUInt32BE(i);if(b.toString('ascii',i+4,i+8)==='IDAT')parts.push(b.subarray(i+8,i+8+n));i+=12+n;}
 const raw=inflateSync(Buffer.concat(parts)),rgba=new Uint8Array(w*h*4);for(let y=0;y<h;y++){if(raw[y*(w*3+1)]!==0)throw Error('Unexpected PNG filter');for(let x=0;x<w;x++){const i=(y*w+x)*4,j=y*(w*3+1)+1+x*3;rgba.set(raw.subarray(j,j+3),i);rgba[i+3]=255;}}return {w,h,rgba};}
export function sample(view,id){const {w,h,rgba}=pixels(view),at=(x,y)=>((rgba[(y*w+x)*4]+256*rgba[(y*w+x)*4+1])&511)-1;for(let y=6;y<h-6;y++)for(let x=6;x<w-6;x++)if([[-5,-5],[-5,5],[5,-5],[5,5],[0,0]].every(([dx,dy])=>at(x+dx,y+dy)===id))return {x:(x+.5)/w,y:(y+.5)/h};throw Error('No interior sample '+id+' '+view);}
