import React,{useEffect,useRef,useState} from 'react';
import {flatHit,flatPosition} from '../../atlasProjection.js';
import {ATLAS_VERSION} from '../../anatomyActivities.js';
const base='/atlas/flat/',btn='px-3 py-2 rounded-lg border border-slate-700 bg-slate-900 text-xs';
export default function FlatAtlasMap({markers=[],targets=[],onPick,onStatus}){
 const canvas=useRef(null),latest=useRef(onStatus),[mode,setMode]=useState('detail'),[retry,setRetry]=useState(0),[data,setData]=useState(null),[notice,setNotice]=useState(''),[cursor,setCursor]=useState(null),[status,setStatus]=useState('loading');
 latest.current=onStatus;
 useEffect(()=>{let active=true;const controller=new AbortController(),images=[];
 const report=(s,msg='')=>{if(active){setStatus(s);setNotice(msg);latest.current?.(s);}};
 report('loading');setData(null);setCursor(null);
 const timeout=setTimeout(()=>{if(active){report('error','The 2D map did not load. Check your connection and retry.');active=false;controller.abort();images.forEach(i=>i.src='');}},15000);
 const image=url=>new Promise((resolve,reject)=>{const i=new Image();images.push(i);i.onload=()=>resolve(i);i.onerror=()=>reject(Error('Map image unavailable'));i.src=url;});
 (async()=>{const r=await fetch(base+'manifest.json',{signal:controller.signal});if(!r.ok)throw Error('Map unavailable');const manifest=await r.json();if(manifest.atlas!==ATLAS_VERSION)throw Error('Map version mismatch');
 const [img,mask]=await Promise.all([image(base+mode+'.png'),image(base+mode+'-mask.png')]);if(!active)return;
 const m=manifest.views[mode];if(img.width!==m.w||img.height!==m.h||mask.width!==m.w||mask.height!==m.h)throw Error('Map size mismatch');
 const tmp=document.createElement('canvas');tmp.width=m.w;tmp.height=m.h;const ctx=tmp.getContext('2d',{willReadFrequently:true});ctx.drawImage(mask,0,0);setData({manifest,img,rgba:ctx.getImageData(0,0,m.w,m.h).data,mode});clearTimeout(timeout);report('ready');
 })().catch(()=>{clearTimeout(timeout);report('error','The 2D map could not load. Retry or tell the presenter.');});
 return()=>{active=false;clearTimeout(timeout);controller.abort();images.forEach(i=>{i.onload=null;i.onerror=null;i.src='';});};
 },[mode,retry]);
 useEffect(()=>{if(!data||data.mode!==mode||!canvas.current)return;const m=data.manifest.views[mode],el=canvas.current;el.width=m.w;el.height=m.h;const c=el.getContext('2d');c.drawImage(data.img,0,0);
 if(targets.length){const ids=new Set(targets),layer=c.getImageData(0,0,m.w,m.h);for(let i=0;i<data.rgba.length;i+=4){const id=((data.rgba[i]+256*data.rgba[i+1])&511)-1;if(ids.has(id)){layer.data[i]=Math.round(layer.data[i]*.35+30*.65);layer.data[i+1]=Math.round(layer.data[i+1]*.35+155*.65);layer.data[i+2]=Math.round(layer.data[i+2]*.35+100*.65);}}c.putImageData(layer,0,0);}
 const dot=(p,color,r)=>{if(!p||p.some(x=>x<0||x>1))return;c.beginPath();c.arc(p[0]*m.w,p[1]*m.h,r,0,Math.PI*2);c.fillStyle=color;c.fill();c.strokeStyle='white';c.lineWidth=3;c.stroke();};
 for(const mark of markers)dot(flatPosition(data.manifest,mode,mark.response?.point),mark.color||'#0063a6',10);
 if(cursor&&onPick){c.strokeStyle='#0063a6';c.lineWidth=2;c.strokeRect(cursor[0]*m.w-8,cursor[1]*m.h-8,16,16);}
 },[data,mode,markers,targets,cursor,onPick]);
 const choose=(x,y)=>{if(!data||data.mode!==mode||status!=='ready'||!onPick)return;const hit=flatHit(data.manifest,mode,data.rgba,x,y);if(!hit){setNotice('Choose a location on an anatomical structure.');return;}setNotice('Location selected.');onPick(hit);};
 const key=e=>{if(!onPick)return;const p=cursor||[.5,.5],d={ArrowLeft:[-.008,0],ArrowRight:[.008,0],ArrowUp:[0,-.008],ArrowDown:[0,.008]}[e.key];if(d){e.preventDefault();setCursor(p.map((v,i)=>Math.max(0,Math.min(.999,v+d[i]))));}else if(e.key==='Enter'||e.key===' '){e.preventDefault();choose(...p);}};
 return <div className="space-y-2"><div className="flex flex-wrap gap-2"><button type="button" className={btn} aria-pressed={mode==='detail'} onClick={()=>setMode('detail')}>Enlarged midline</button><button type="button" className={btn} aria-pressed={mode==='whole'} onClick={()=>setMode('whole')}>Whole hemisphere</button></div>{status==='loading'&&<p role="status">Loading 2D anatomical map…</p>}{status==='error'&&<button type="button" className={btn} onClick={()=>setRetry(x=>x+1)}>Retry 2D map</button>}<canvas ref={canvas} hidden={status!=='ready'} className="block w-full max-w-full rounded-xl bg-white" role="img" aria-label="Interactive fixed anatomical atlas projection" tabIndex={onPick?0:undefined} style={{touchAction:'manipulation'}} onClick={e=>{const r=e.currentTarget.getBoundingClientRect();choose((e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height);}} onKeyDown={key}/>{notice&&<p role="status" className="text-sm">{notice}</p>}<p className="text-xs">Anterior ← · → Posterior. Fixed gross-anatomy projection, not an MRI or a literal midsagittal section. Tap a structure or use arrow keys and Enter.</p><p className="text-xs">Derived from Brain Project · Z-Anatomy / BodyParts3D (DBCLS) · <a className="underline" href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">CC BY-SA 4.0</a>. <a className="underline" href="https://github.com/itayinbarr/brainproject/tree/2929e94f521a8ddceab26bc100a98dc06b0da060" target="_blank" rel="noreferrer">Pinned source</a>.</p></div>;
}
