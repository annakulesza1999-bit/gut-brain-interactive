// Each mask pixel encodes a source mesh ID plus quantized surface depth.
// The original 3D model normalization is used, not a new grading rule.
export function flatHit(manifest,view,rgba,x,y){
 const m=manifest?.views?.[view];
 if(!m||!Number.isFinite(x)||!Number.isFinite(y)||x<0||x>=1||y<0||y>=1||rgba.length!==m.w*m.h*4)return null;
 const ix=Math.floor(x*m.w),iy=Math.floor(y*m.h),i=(iy*m.w+ix)*4,packed=rgba[i]+256*rgba[i+1]+65536*rgba[i+2],id=(packed&511)-1;
 if(id<0)return null;
 const depth=manifest.xMin+(packed>>>9)/32767*(manifest.xMax-manifest.xMin);
 const world=[depth,m.yhi-(iy+.5)/m.h*(m.yhi-m.ylo),m.zhi-(ix+.5)/m.w*(m.zhi-m.zlo)];
 return {nodeId:id,point:world.map((v,j)=>(v-manifest.center[j])*manifest.scale)};
}
export function flatPosition(manifest,view,point){
 const m=manifest?.views?.[view];if(!m||!point||point.length!==3)return null;
 const y=point[1]/manifest.scale+manifest.center[1],z=point[2]/manifest.scale+manifest.center[2];
 return [(m.zhi-z)/(m.zhi-m.zlo),(m.yhi-y)/(m.yhi-m.ylo)];
}
