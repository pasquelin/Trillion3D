import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { SP_HISTORY_TILE } from './historyTileWgsl.ts'
import { SP_LEVEL_WORDS } from './moverLevelWgsl.ts'

/**
 * THE MOVER'S LEVEL CARRIED (`spLevelCarry`; `levels` this turn's records, `last` the last turn's), the temporal pass's part: what a pixel's
 * history is carried by before anything reads it — the level of this image at the pixel less the level of the last image where its point
 * stood then. The level at a place (`spLevelAt`) is that of the four uniform probes round it in the tiles of its image's jitter that
 * measured at that image (their stamp), bilinear in their tiles, each by how near the pixel's plane it stands (`exp2(scale · (distance /
 * depth)²)`, the interpolation's plane scale); a probe whose window met no mover gives none. The last image's level is read at the
 * point's place in that image (`spHistoryTile`, the history's own place: its motion, or, still, the camera's alone), from the records
 * that image wrote: the very number that image's carry added at that pixel — the same records, the same point, the same weights —, so
 * what an image adds the next takes out, and what is left drawn in an image's level is shown once, never kept. Carried only where both
 * images measured round the pixel (`SP_FLAG_MOVER_LEVEL` up at both): the image a mover starts its light at rest is in the history, and
 * the level measured then is what it holds; the image it stops nothing is measured and nothing carried, the history holding its light
 * where it stopped; at a turn, the level is the boxes' cover, whatever the speed, and both images measure. Reads, a pixel: the
 * eight stamps (`spLevelLit`: none further where none of them holds a level); round a mover, the eight probes' points and levels.
 */
export const spLevelCarry = (levels: number, last: number) =>
  wgslBlock(
    `spLevelCarry(${levels}, ${last})`,
    [SP_LEVEL_WORDS, SP_HISTORY_TILE],
    `@group(0) @binding(${levels}) var<storage,read> levelsNow:array<u32>;
@group(0) @binding(${last}) var<storage,read> levelsLast:array<u32>;
fn spLevelWord(last:bool,at:u32)->u32{
 if(last){return levelsLast[at];}
 return levelsNow[at];
}
fn spLevelVec(last:bool,at:u32)->vec3f{
 return bitcast<vec3f>(vec3u(spLevelWord(last,at),spLevelWord(last,at+1u),spLevelWord(last,at+2u)));
}
/** The four uniform probes round the place \`at\` (in tiles), held in the grid: the first, and the bilinear share of each after it. */
fn spLevelCorner(at:vec2f,i:u32)->vec2u{
 let edge=vec2f(sp.grid.xy-vec2u(1u));
 return vec2u(min(floor(clamp(at,vec2f(0.0),edge))+vec2f(f32(i&1u),f32(i>>1u)),edge));
}
fn spLevelLit(last:bool,at:vec2f)->bool{
 let frame=select(sp.size.w,sp.size.w-1u,last);
 for(var i=0u;i<4u;i++){
  let stamp=spLevelWord(last,spIndexOf(spLevelCorner(at,i))*SP_LEVEL_WORDS);
  if(spLevelOf(stamp,frame)&&(stamp&1u)!=0u){return true;}
 }
 return false;
}
fn spLevelAt(last:bool,at:vec2f,s:SpSurface,depth:f32)->vec4f{
 let f=fract(clamp(at,vec2f(0.0),vec2f(sp.grid.xy-vec2u(1u))));
 let frame=select(sp.size.w,sp.size.w-1u,last);
 let scale=select(sp.weights.x,sp.foliage.z,s.foliage);
 var sum=vec4f(0.0);
 for(var i=0u;i<4u;i++){
  let record=spIndexOf(spLevelCorner(at,i))*SP_LEVEL_WORDS;
  let stamp=spLevelWord(last,record);
  if(!spLevelOf(stamp,frame)){continue;}
  let away=dot(spLevelVec(last,record+SP_LEVEL_AT_POINT)-s.P,s.N)/depth;
  let w=select(1.0-f.x,f.x,(i&1u)!=0u)*select(1.0-f.y,f.y,(i>>1u)!=0u)*exp2(scale*away*away);
  let level=select(vec3f(0.0),spLevelVec(last,record+SP_LEVEL_AT_LEVEL),(stamp&1u)!=0u);
  sum+=vec4f(level*w,w);
 }
 return sum;
}
fn spLevelCarry(pixel:vec2u,s:SpSurface)->vec3f{
 let now=(vec2f(pixel)-vec2f(spTileJitter(sp.mode.x)))/f32(sp.size.z);
 let past=spHistoryTile(SpProbe(s.P,1.0,s.N,0.0,s.foliage,false),pixel);
 if(past.z<=0.0||!(spLevelLit(false,now)||spLevelLit(true,past.xy))){return vec3f(0.0);}
 let depth=spDepthOf(s.P);
 let a=spLevelAt(false,now,s,depth);
 let b=spLevelAt(true,past.xy,s,depth);
 if(!(a.w>SP_MIN_WEIGHT)||!(b.w>SP_MIN_WEIGHT)){return vec3f(0.0);}
 return a.xyz/a.w-b.xyz/b.w;
}`,
  )
