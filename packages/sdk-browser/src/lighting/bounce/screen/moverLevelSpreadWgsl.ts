import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { PI } from '../../../../../math/src/wgsl/constants.ts'
import { spLevelRecords } from './moverLevelWgsl.ts'

/** The window of uniform probes the spread reads round a probe (`SP_LEVEL_REACH` tiles a side), and the record of those that measured this
 *  image (`spLevelAround`). */
const spLevelWindow = (levels: number) =>
  wgslBlock(
    `spLevelWindow(${levels})`,
    [spLevelRecords(levels)],
    `const SP_LEVEL_REACH:i32=3;
const SP_LEVEL_NONE:u32=0xffffffffu;
fn spLevelWords(at:u32)->vec3u{return vec3u(atomicLoad(&probeLevels[at]),atomicLoad(&probeLevels[at+1u]),atomicLoad(&probeLevels[at+2u]));}
/** The record of the uniform probe \`step\` tiles from \`tile\` where it measured this image, \`SP_LEVEL_NONE\` past the grid or where it did not. */
fn spLevelAround(tile:vec2u,step:vec2i)->u32{
 let q=vec2i(tile)+step;
 if(any(q<vec2i(0))||any(q>=vec2i(sp.grid.xy))){return SP_LEVEL_NONE;}
 let index=spIndexOf(vec2u(q));
 if(!spLevelMeasured(index)){return SP_LEVEL_NONE;}
 return index*SP_LEVEL_WORDS;
}`,
  )

/**
 * THE SPREAD OF THE MOVER'S LEVEL (`spLevelSpread`, `levels` this turn's records), a thread a uniform probe once every texel added its
 * light gained and lost (`spreadLevel`, the third entry of the temporal filter of the probes, dispatched at an image the level is measured):
 * what is left of a probe's measure that is drawn — the background its directions took from the history the image a box first covered them
 * —, spread over the probes round it, while what the mover gives or hides there is one field that varies over the mover's own distance.
 * The level of a probe that measures is the mean of the measures of the probes of the window of `SP_LEVEL_REACH` tiles round its own
 * that measured this image, each weighed by the tent of its tile (one at the probe's own, a step of one over the reach plus one less each
 * tile off along each axis), by how near the probe's plane it stands (`exp2(scale · (distance / depth)²)`, the interpolation's plane
 * scale) and by how far it stands against how far the mover is (`exp2(-2 · (distance / reach)²)`, the reach the nearer of the probe's own
 * distance to the nearest box and the window's probe's: exact distances to the boxes, so no probe needs the window to know how near it
 * is): a probe a mover stands a hand off measures a steep field, which holds a hand round it, not the window's width — the road a wheel
 * stands on keeps its contact on its tile, a wall six metres off takes its window whole. A probe whose window's measures are none keeps a
 * level of none, the stamp's bit down. The level is this image's alone: nothing of the last image's is read. Reads, a probe: the window's
 * stamps, points, nearest boxes and light gained and lost (49 × 11 words); four words written. In the units of the pixels' light: the sum
 * over the texels of a texel's light times its cosine and its share of the sphere, 4π over the texels. A program that names it declares
 * the probes' records (`spProbeOrDead`).
 */
export const spLevelSpread = (levels: number) =>
  wgslBlock(
    `spLevelSpread(${levels})`,
    [PI, spLevelWindow(levels)],
    `fn spLevelSpread(tile:vec2u){
 let own=spIndexOf(tile);
 if(!spLevelMeasured(own)){return;}
 let probe=spProbeOrDead(tile);
 let reach=bitcast<f32>(atomicLoad(&probeLevels[own*SP_LEVEL_WORDS+SP_LEVEL_AT_NEAREST]));
 let scale=select(sp.weights.x,sp.foliage.z,probe.foliage);
 let edge=f32(SP_LEVEL_REACH+1);
 var sum=vec4f(0.0);
 for(var y=-SP_LEVEL_REACH;y<=SP_LEVEL_REACH;y++){
  for(var x=-SP_LEVEL_REACH;x<=SP_LEVEL_REACH;x++){
   let at=spLevelAround(tile,vec2i(x,y));
   if(at==SP_LEVEL_NONE){continue;}
   let Q=bitcast<vec3f>(spLevelWords(at+SP_LEVEL_AT_POINT));
   let away=dot(Q-probe.P,probe.N)/probe.depth;
   let near=max(min(reach,bitcast<f32>(atomicLoad(&probeLevels[at+SP_LEVEL_AT_NEAREST]))),1e-4);
   let far=length(Q-probe.P)/near;
   let w=(1.0-abs(f32(x))/edge)*(1.0-abs(f32(y))/edge)*exp2(scale*away*away-2.0*far*far);
   sum+=w*vec4f(vec3f(spLevelWords(at+SP_LEVEL_AT_GAINED))-vec3f(spLevelWords(at+SP_LEVEL_AT_LOST)),1.0);
  }
 }
 let level=sum.xyz/sum.w*(spMaxRay()*4.0*PI/SP_LEVEL_ONE);
 if(all(level==vec3f(0.0))){return;}
 let at=own*SP_LEVEL_WORDS;
 let words=bitcast<vec3u>(level);
 for(var k=0u;k<3u;k++){atomicStore(&probeLevels[at+SP_LEVEL_AT_LEVEL+k],words[k]);}
 atomicOr(&probeLevels[at],1u);
}`,
  )
