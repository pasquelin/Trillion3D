import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { ndcToPixel } from '../../../../../math/src/wgsl/projection.ts'
import { VIEW_PROBE_CONSTANTS } from '../../../../../sdk-core/src/bounce/viewProbeLevels.ts'
import { STILL_PAST_WGSL } from '../../../lighting/bounce/screen/vectorsWgsl.ts'

/** The bit of a probe's disocclusion word (`screenData`) that says one of its pixels holds a history younger than the images every probe is
 *  traced over (`sp.lit.z`): the probe is traced this image. The lowest bit is the disocclusion the spatial filter reads. */
export const YOUNG_PIXELS_BIT = 2

/** The texel the noise of a ray's march is drawn at in the kernels that march it past the screen, their word of the image's turn aside (0 to
 *  7): the ray's own, or, its probe traced once in a period (`amortized`), one that moves along at each of its turns. By the image's turn
 *  alone, a tile met one, two or four of the eight for ever wherever its period shares a divisor with them (#1663). */
export const rayNoiseTexel = (amortized: boolean) =>
  amortized
    ? '(spRayNoiseTexel(index,t)+vec2u(sp.frames.y%SP_TILE_JITTERS,0u))'
    : 'spRayNoiseTexel(index,t)'

/**
 * THE TURN OF A PROBE (`viewProbeAmortizedTracing`): its tile's place in an ordered dither of four by four tiles (`spBayer4`, the
 * recursive 2 × 2 one), scaled to the `sp.lit.z` images of the period (`spTracePhase`): the tile is traced at the images of its phase, and
 * every tile once in the period, the tiles of an image spread over the screen (a quarter: one tile of every 2 × 2).
 */
const SP_TURN = wgslBlock(
  'SP_TURN',
  [],
  `fn spBayer2(c:vec2u)->u32{return ((c.x^c.y)<<1u)|c.y;}
fn spBayer4(tile:vec2u)->u32{return 4u*spBayer2(tile&vec2u(1u))+spBayer2((tile>>vec2u(1u))&vec2u(1u));}
/** The image of the period, from 0, at which the probes of \`tile\` are traced. */
fn spTracePhase(tile:vec2u)->u32{return (spBayer4(tile)*sp.lit.z)/16u;}
/** Whether the probes of \`tile\` take their turn at the image \`frame\` of the view's own count (\`sp.lit.w\`). */
fn spTracedAt(tile:vec2u,frame:u32)->bool{return spTracePhase(tile)==frame%max(sp.lit.z,1u);}`,
)

/** THE END WORD OF A REUSED RAY (`SP_HITS`): the exponent no distance has (all ones: an infinity or none, where a distance is finite, `spHitWord`) says its
 *  probe reuses the last image's light, never the highest bit, a mesh's hit (`SP_MESH_HIT`: read as reused, a ray that met a mesh lost its light
 *  and its place, and its distance was read as a share of moving light, #1663); under it, no distance, but what the
 *  last image kept: its texel's hit code as it stood (`spReusedCode`, the lowest byte; none, no light gathered there), never decoded and coded
 *  again (each round trip added a step, and a near hit drew away image after image), its probe's share of moving light (`spReusedMoving`,
 *  the byte above) and its texel's extra occlusion (`spReusedOpen`, the seven bits left, one where the probes keep none): told from the
 *  code, a hit half a metre away read 0.36 for its 0.32. */
export const SP_REUSED_HIT = wgslBlock(
  'SP_REUSED_HIT',
  [],
  `const SP_HIT_REUSED:u32=0x7f800000u;
fn spHitReused(word:u32)->bool{return (word&SP_HIT_REUSED)==SP_HIT_REUSED;}
fn spReusedWord(code:f32,moving:f32,open:f32)->u32{return SP_HIT_REUSED|u32(code)|(u32(round(saturate(moving)*255.0))<<8u)|(u32(round(saturate(open)*127.0))<<16u);}
fn spReusedCode(word:u32)->f32{return f32(word&255u);}
fn spReusedMoving(word:u32)->f32{return f32((word>>8u)&255u)/255.0;}
fn spReusedOpen(word:u32)->f32{return f32((word>>16u)&127u)/127.0;}`,
)

/**
 * THE LIGHT A PROBE TAKES IN PLACE OF TRACING (`viewProbeAmortizedTracing`), the last image's probe records (`historyInfo`) read at kernel
 * binding `info`, the probes' disocclusion words at `flags`; the light they gathered is `spReusedRays`'. A probe reuses where it is not its turn (`spTracedAt`), none of its pixels holds a
 * history younger than the period (`YOUNG_PIXELS_BIT`, `screenData`: uncovered, or cut where its light moved), and the last image's uniform
 * probes round where its surface stood (`spMotionOf`, its own motion or the camera's) hold it: each of the four whose bilinear weight is
 * worth reading (`historyMinWeight`) stood on its plane (`exp2(scale · (distance / depth)²)` over `importanceHistoryMinWeight`, the
 * importance's own test, `spHistoryLighting`). Its rays then read those probes' light along their directions, by the same weights
 * (`spReusedRays`), and their nearest hit's code; a probe that does not reuse is traced.
 */
export const spReuse = (info: number, flags: number) =>
  wgslBlock(
    `spReuse(${info}, ${flags})`,
    [SP_TURN, ndcToPixel, STILL_PAST_WGSL],
    `@group(0) @binding(${info}) var reuseInfo:texture_2d<f32>;
@group(0) @binding(${flags}) var<storage,read> reuseFlags:array<u32>;
const SP_REUSE_MIN_WEIGHT:f32=${VIEW_PROBE_CONSTANTS.historyMinWeight};
const SP_REUSE_PLANE_MIN:f32=${VIEW_PROBE_CONSTANTS.importanceHistoryMinWeight};
const SP_REUSE_PLANE_SCALE:f32=${VIEW_PROBE_CONSTANTS.depthWeightScale};
/** Whether a probe reuses (\`reused\`), the last image's probe at the low corner of the four it reads (\`base\`) and their weights. */
struct SpReuse{reused:bool,base:vec2u,weights:vec4f,}
/** The corner \`i\` of the four from \`base\`, held in the grid of the uniform probes. */
fn spReuseCorner(base:vec2u,i:u32)->vec2u{return min(base+vec2u(i&1u,i>>1u),sp.grid.xy-vec2u(1u));}
/** The four probes round the point \`P\` of normal \`N\` and depth \`depth\`, standing on \`pixel\`: their weights, each zero where its bilinear weight
 *  is not worth reading; none reused where one worth reading stood on another plane, or the point was off the last image. */
fn spReuseAround(P:vec3f,N:vec3f,depth:f32,pixel:vec2u)->SpReuse{
 var out=SpReuse(false,vec2u(0u),vec4f(0.0));
 let clip=reflectionView.radianceViewProj*vec4f(P,1.0);
 let size=reflectionView.radiance.xy;
 if(clip.w<=0.0){return out;}
 let px=ndcToPixel(spMotionOf(vec2i(pixel),P,stillPast(clip)).ndc,size);
 if(any(px<vec2f(0.0))||any(px>size)){return out;}
 let at=max((px-vec2f(0.5)-vec2f(spTileJitter(sp.mode.y)))/f32(sp.size.z),vec2f(0.0));
 let f=fract(at);
 let bilinear=vec4f((1.0-f.x)*(1.0-f.y),f.x*(1.0-f.y),(1.0-f.x)*f.y,f.x*f.y);
 out.base=vec2u(floor(at));
 var total=0.0;
 for(var i=0u;i<4u;i++){
  if(bilinear[i]<SP_REUSE_MIN_WEIGHT){continue;}
  let kept=textureLoad(reuseInfo,vec2i(spReuseCorner(out.base,i)),0);
  let away=abs(dot(kept.xyz,N)-dot(P,N))/depth;
  if(!(kept.w>0.0)||!(exp2(SP_REUSE_PLANE_SCALE*away*away)>SP_REUSE_PLANE_MIN)){return out;}
  out.weights[i]=bilinear[i];
  total+=bilinear[i];
 }
 out.weights/=max(total,1e-6);
 out.reused=total>0.0;
 return out;
}
/** Whether the probe \`index\` (\`probe\`, standing on \`pixel\`, of tile \`tile\`) reuses the last image's light this image, and from which probes. */
fn spReuseOf(index:u32,probe:SpProbe,pixel:vec2u,tile:vec2u)->SpReuse{
 let none=SpReuse(false,vec2u(0u),vec4f(0.0));
 if(sp.lit.z<=1u||probe.depth<=0.0){return none;}
 if(spTracedAt(tile,sp.lit.w)||(reuseFlags[index]&${YOUNG_PIXELS_BIT}u)!=0u){return none;}
 return spReuseAround(probe.P,probe.N,probe.depth,pixel);
}`,
  )

/**
 * WHAT A RAY OF A PROBE THAT REUSES READS (`spReuse`), the last image's gathered light before its filter at kernel binding `gather` and its probes' shares of
 * moving light at `moving`, their texels' extra occlusion before its filter at `open` where they keep one: the light the probes it names gathered in its lane's texel, by their weights over those that gathered any, with
 * the hit code of the one that weighs most, brought to this image's pre-exposure (`spHistoryExposure`), their occlusion by the same weights and the moving share of the four (`spReusedRay`); a ray of a probe that does not reuse keeps the
 * light and end its trace found (`spReusedOr`).
 */
export const spReusedRays = (gather: number, moving: number, open?: number) =>
  wgslBlock(
    `spReusedRays(${gather}, ${moving}, ${open})`,
    [SP_REUSED_HIT],
    `@group(0) @binding(${gather}) var reuseGather:texture_2d<f32>;
@group(0) @binding(${moving}) var<storage,read> reuseMoving:array<f32>;
${open === undefined ? '' : `@group(0) @binding(${open}) var reuseOpen:texture_2d<f32>;\n`}struct SpReused{light:vec3f,hit:u32,}
/** The light and the end word the lane \`t\` of a probe that reuses writes: those of the texel its centre lies in, which the composite copies
 *  whole into the texels whose centres lie in the lane (\`spCompositeTexel\`): a grid copied into itself, never landed again. */
fn spReusedRay(reuse:SpReuse,t:vec2u)->SpReused{
 let side=sp.counts.w;
 let texel=(2u*t+vec2u(1u))*side/(2u*SP_TRACE);
 var light=vec3f(0.0);
 var gathered=0.0;
${open === undefined ? '' : ' var openness=0.0;\n'} var most=0.0;
 var code=0.0;
 var moving=0.0;
 for(var i=0u;i<4u;i++){
  let weight=reuse.weights[i];
  if(weight<=0.0){continue;}
  let corner=spReuseCorner(reuse.base,i);
  moving+=weight*reuseMoving[spIndexOf(corner)];
  let kept=textureLoad(reuseGather,vec2i(corner*side+texel),0);
  if(kept.a<=0.0){continue;}
  light+=kept.rgb*weight;
${open === undefined ? '' : '  openness+=textureLoad(reuseOpen,vec2i(corner*side+texel),0).r*weight;\n'}  gathered+=weight;
  if(weight>most){most=weight;code=kept.a;}
 }
 return SpReused(light*(spHistoryExposure()/max(gathered,1e-6)),spReusedWord(code,moving,${open === undefined ? '1.0' : 'select(1.0,openness/max(gathered,1e-6),gathered>0.0)'}));
}
/** The light and end word the ray \`t\` writes: those its trace found (\`light\`, \`hit\`), or, its probe reusing, those of its lane's own texel,
 *  whatever its ray word. */
fn spReusedOr(reuse:SpReuse,t:vec2u,light:vec3f,hit:u32)->SpReused{
 if(!reuse.reused){return SpReused(light,hit);}
 return spReusedRay(reuse,t);
}`,
  )
