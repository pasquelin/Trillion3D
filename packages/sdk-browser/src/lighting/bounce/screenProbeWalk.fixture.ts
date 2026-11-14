// The light a pixel's cell holds once the integration and the walk's pass have both run (`integratePassWgsl.ts`, #1598): the integration's,
// and where it listed the pixel and the way's walk leaves one of its probes out, the walk's pass's written over it — the two kernels'
// functions run on the CPU (`shaderRun`), as the GPU runs them one after the other.

/** What the integration gives a pixel (`SpIntegrated`). */
export type Integrated = { light: number[]; rough: number; back: number; noise: number; behind: boolean }

/** The functions of the integration's program the two passes run. */
export interface WalkRun {
  spIntegrate: (...args: unknown[]) => Integrated
  spWalkBehind: (pixel: number[], s: object) => { read: object; left: boolean }
  spIntegratePicked: (read: object, ...args: unknown[]) => Integrated
}

/** The functions `WalkRun` names, to hand `shaderRun`. */
export const WALK_FUNCTIONS = ['spIntegrate', 'spWalkBehind', 'spIntegratePicked'] as const

/** What the cell `cell` of the pixel `pixel` (`s`), integrated in the mode `mode`, holds after both passes (`integrated`), whether the
 *  integration listed it (`listed`) and whether the walk's pass wrote it again (`left`). */
export function integratedImage(
  run: WalkRun,
  pixel: number[],
  cell: number[],
  s: object,
  mode: number,
  withBack: boolean,
  sky: number[],
) {
  const integrated = run.spIntegrate(pixel, cell, s, mode, withBack, sky)
  if (!integrated.behind) return { integrated, listed: false, left: false }
  const walked = run.spWalkBehind(pixel, s)
  if (!walked.left) return { integrated, listed: true, left: false }
  const again = run.spIntegratePicked(walked.read, pixel, cell, s, mode, withBack, sky)
  return { integrated: again, listed: true, left: true }
}

/** Round 11's integration (6f879d5c25), the leave-behind walked within it, its gates and its walk one loop, as it was written: its result
 *  takes the field the integration holds more, `behind`, none. */
export const ROUND_11 = `fn spLeaveBehindRound11(picked:SpPicked,pixel:vec2u,s:SpSurface)->SpPicked{
 var places=picked.atlas;
 var weights=picked.weights;
 var left=false;
 var seen=vec3f(0.0);
 for(var corner=0u;corner<4u;corner++){
  let w=weights[corner];
  if(!(w>SP_LONE_REST)||!(dot(weights,vec4f(1.0))-w>SP_LONE_REST)){continue;}
  let word=probePixels[spIndexOf(places[corner])];
  let to=vec2u(word&0xffffu,word>>16u);
  let Q=spReadProbe(places[corner]).P;
  let way=spWayTo(pixel,s.P,s.z,to);
  if(!spWayCanFail(way,s.P,s.N,Q)){continue;}
  if(!(dot(seen,seen)>0.0)){seen=spDepthNormal(pixel,s.P,s.z,s.N);}
  if(spWayCanFail(way,s.P,seen,Q)&&!spOnSurfaceOnScreen(pixel,s.P,s.N,s.z,to,Q)){
   weights[corner]=0.0;
   left=true;
  }
 }
 if(!left){return picked;}
 return SpPicked(places,weights/dot(weights,vec4f(1.0)),picked.valid,picked.estimated);
}
fn spIntegrateRound11(pixel:vec2u,cell:vec2u,s:SpSurface,mode:u32,withBack:bool,sky:vec4f)->SpIntegrated{
 let depth=spDepthOf(s.P);
 var picked=spPickProbes(pixel,spJitterOffset(pixel,s,depth),s,depth);
 if(!picked.valid){return SpIntegrated(vec4f(0.0),0u,0u,0.0,false);}
 var spread=spProbesSpread(picked,s.N);
 if(!picked.estimated&&!s.foliage&&spDisagree(spread)){
  let kept=spLeaveBehindRound11(picked,pixel,s);
  if(any(kept.weights!=picked.weights)){
   picked=kept;
   spread=spProbesSpread(picked,s.N);
  }
 }
 if(spFlag(SP_FLAG_STOCHASTIC)&&!spReadsFour(picked,spread)){picked=spPickOne(picked,pixel);}
 var places=picked.atlas;
 var moving=0.0;
 for(var corner=0u;corner<4u;corner++){
  if(picked.weights[corner]>0.0){moving+=probeMoving[spIndexOf(places[corner])]*picked.weights[corner];}
 }
 let ao=min(sky.w,spPickedExtraAo(picked,s.N));
 let lit=s.N;
 let diffuse=spDiffuse(picked,pixel,s,ao,lit,mode);
 let e=blueNoiseScalar(cell,sp.size.w%8u);
 var out=SpIntegrated(vec4f(spStored(diffuse,e),spStoredMoving(max(moving,0.004))),0u,0u,select(sqrt(spread.y)/max(spread.x,1e-6),-1.0,picked.estimated),false);
 if(mode==SP_TILE_SIMPLE){out.rough=spPacked(diffuse*INVERSE_PI,e);}
 else{out.rough=spPacked(spRoughSpecular(pixel,s,picked,diffuse,vec4f(sky.xyz,ao),s.hair&&mode>=SP_TILE_COMPLETE),e);}
 if(withBack){out.back=spPacked(spPickedIrradiance(picked,-s.N,1.0),e);}
 return out;
}`
