import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { workgroupSumLoop } from '../../../gpu/core/workgroupSumWgsl.ts'
import { blueNoiseWgsl } from '../../../gpu/noise/blueNoiseWgsl.ts'
import { spCommon, spParams } from '../../../lighting/bounce/screen/commonWgsl.ts'
import { spHistory } from '../../../lighting/bounce/screen/historyWgsl.ts'
import { spProbes, spSurface } from './probesWgsl.ts'
import { YOUNG_PIXELS_BIT } from './reuseWgsl.ts'
import {
  PDF_BALL_WORD,
  PDF_LOBE_WORDS,
  PROBE_PIXEL_BINDINGS,
  bindingTable,
} from '../../../lighting/bounce/screen/viewProbeLayout.ts'

/** The screen data's bindings: the probes' records and pixels, the image's normals and flags, the last
 *  image's shading, and what it writes — nine coefficients of the directions the probe's pixels face, a
 *  word a probe saying whether most of them hold no history (its lowest bit) and whether one of them holds a history younger than the
 *  images every probe is traced over (`YOUNG_PIXELS_BIT`, `reuseWgsl.ts`). */
export const SCREEN_DATA_BINDINGS = bindingTable({
  ...PROBE_PIXEL_BINDINGS,
  normals: [5, 'float'],
  flags: [6, 'uint'],
  brdf: [8, 'buffer'],
  disocclusion: [9, 'buffer'],
  vectors: [10, 'uint'],
  blue: [11, 'float'],
  shading: [12, 'uint'],
  keptDepth: [13, 'float'],
})

const B = SCREEN_DATA_BINDINGS.at
/** The values a thread of the data kernel sums: the nine coefficients, the pixels counted, the pixels
 *  without history, the three components of the normals counted, the pixels that ask every direction, the pixels whose history is younger
 *  than the images every probe is traced over (`SP_FLAG_AMORTIZED_TRACING`). */
const SUMS = 16
/** The pixels of a probe's footprint, a thread each. */
const FOOTPRINT = 64

/**
 * The nine coefficients of the directions a pixel of normal \`N\` asks light from (\`spPdfLobe\`): its cosine lobe, or, for a pixel lit
 * from both sides (\`spherical\`: hair, or a surface with backface diffuse light), the constant term alone — every direction wanted, none
 * culled that the shading samples. A kernel that reads it names the probes' basis (\`spCosine\`) beside this block.
 */
const SP_PDF_LOBE_WGSL = wgslBlock(
  'SP_PDF_LOBE_WGSL',
  [],
  `fn spPdfLobe(N:vec3f,spherical:bool)->array<f32,9>{
 if(spherical){return array<f32,9>(1.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0);}
 return spCosine(N);
}`,
)

/**
 * THE SCREEN DATA OF A PROBE: what the pixels the probe stands for ask of its rays. A group a probe, a thread
 * each of the sixty-four pixels of its footprint — the tile and half of its neighbours', a pixel every
 * `tile / 4` pixels —, the one at the probe's own pixel always counted: a pixel that lies near the probe's
 * plane (`exp2(scale · (distance / depth)²)` over `0.01`) adds the nine coefficients of its lobe
 * (`spPdfLobe`: in the probes' basis, so its sum is read by `spBasis`) to the probe's mean, kept as nine half floats
 * (`PDF_LOBE_WORDS`), which says how much of the light from every direction the pixels will want — the probability the rays are drawn by
 * (`genRays`, `importanceWgsl.ts`) —, and the ball round those pixels' normals (`spPdfBallWords`: their mean rounded to halves, the
 * farthest of them from it rounded up; a radius of two where one asks every direction), by which the rays give a direction below
 * the horizon of every one of them none (`spPdfWanted`): the nine coefficients' lobe spills under a pixel's horizon, which the ball
 * cuts (#1598). A probe whose pixels mostly held no history last image
 * (`sp.tuning.y` of them under `sp.tuning.x` frames) is flagged: its neighbours' light is welcome in the
 * spatial filter with a looser angle (`spatialWgsl.ts`).
 */
const SCREEN_DATA_WGSL = wgslBlock(
  'SCREEN_DATA_WGSL',
  [SP_PDF_LOBE_WGSL],
  `@group(0) @binding(${B.pixels}) var<storage,read> probePixels:array<u32>;
@group(0) @binding(${B.brdf}) var<storage,read_write> brdf:array<u32>;
@group(0) @binding(${B.disocclusion}) var<storage,read_write> disocclusion:array<u32>;
const SP_SUMS:u32=${SUMS}u;
var<workgroup> partial:array<array<f32,${SUMS}>,${FOOTPRINT}>;
/** The images the last image's pixels round the surface \`s\` of \`pixel\` hold with this one, held to the longest; none where they hold no history. */
fn spHeldFrames(pixel:vec2u,s:SpSurface)->f32{
 let h=spReproject(pixel,s.P,s.N,s.foliage,blueNoiseScalar(pixel,sp.frames.z));
 if(dot(h.weights,vec4f(1.0))<=0.0){return 0.0;}
 return min(spHistoryFrames(h)+1.0,f32(sp.counts.x));
}
/** What the thread \`lane\` of the probe adds: the footprint pixel it stands on, its lobe, one pixel, whether it has no history. */
fn spFootprint(lane:u32,probe:SpProbe,own:vec2f)->array<f32,${SUMS}>{
 var mine=array<f32,${SUMS}>();
 let centre=lane==36u;
 var offset=((vec2f(f32(lane%8u),f32(lane/8u))+vec2f(0.5))/8.0*2.0-vec2f(1.0))*f32(sp.size.z);
 if(centre){offset=vec2f(0.0);}
 let pixel=vec2u(clamp(floor(own+vec2f(0.5)+offset),vec2f(0.0),vec2f(sp.size.xy)-vec2f(1.0)));
 let s=spSurfaceAt(pixel);
 let away=abs(dot(probe.P,s.N)-dot(s.P,s.N))/probe.depth;
 if(s.lit&&(exp2(sp.weights.x*away*away)>0.01||centre)){
  let lobe=spPdfLobe(s.N,s.hair||s.foliage);
  for(var k=0u;k<9u;k++){mine[k]=lobe[k];}
  mine[9]=1.0;
  // Disoccluded: fewer images than the filter waits for; young: fewer than the images every probe is traced over.
  if(spFlag(SP_FLAG_DISOCCLUSION)||spFlag(SP_FLAG_AMORTIZED_TRACING)){
   let held=spHeldFrames(pixel,s);
   mine[10]=select(0.0,1.0,spFlag(SP_FLAG_DISOCCLUSION)&&held<sp.tuning.x);
   mine[15]=select(0.0,1.0,spFlag(SP_FLAG_AMORTIZED_TRACING)&&held<f32(sp.shares.x));
  }
  mine[11]=s.N.x;
  mine[12]=s.N.y;
  mine[13]=s.N.z;
  mine[14]=select(0.0,1.0,s.hair||s.foliage);
 }
 return mine;
}
/** The centre of the ball of the normals of a probe's pixels, their mean \`m\`, rounded to the halves its record holds. */
fn spPdfCentre(m:vec3f)->vec3f{
 return vec3f(unpack2x16float(pack2x16float(m.xy)),unpack2x16float(pack2x16float(vec2f(m.z,0.0))).x);
}
/** The half float at or above \`x\`: a radius rounded down would let a normal out of its ball. */
fn spHalfUp(x:f32)->f32{
 let bits=pack2x16float(vec2f(x,0.0));
 let near=unpack2x16float(bits).x;
 return select(near,unpack2x16float(bits+1u).x,near<x);
}
/** The two words of the ball (\`PDF_BALL_WORD\`): its centre \`centre\` (\`spPdfCentre\`), and its radius, the distance \`farthest\` of
 *  the normal farthest from it rounded up — two, which holds every direction, where a pixel asks every direction (\`spherical\`). */
fn spPdfBallWords(centre:vec3f,farthest:f32,spherical:bool)->vec2u{
 return vec2u(pack2x16float(centre.xy),pack2x16float(vec2f(centre.z,select(spHalfUp(farthest),2.0,spherical))));
}
@compute @workgroup_size(8,8)
fn screenData(@builtin(workgroup_id) group:vec3u,@builtin(local_invocation_index) lane:u32){
 let index=spIndexOf(group.xy);
 let probe=spProbeOrDead(group.xy);
 var mine=array<f32,${SUMS}>();
 if(probe.depth>0.0){
  let word=probePixels[index];
  mine=spFootprint(lane,probe,vec2f(f32(word&0xffffu),f32(word>>16u)));
 }
 for(var k=0u;k<SP_SUMS;k++){partial[lane][k]=mine[k];}
 ${workgroupSumLoop(FOOTPRINT, 'for(var k=0u;k<SP_SUMS;k++){partial[lane][k]+=partial[lane+stride][k];}')}
 // Every lane keeps the sums, and the ball's centre, before the farthest normal from it is sought in their place.
 var totals=partial[0];
 let count=max(totals[9],1.0);
 let centre=spPdfCentre(vec3f(totals[11],totals[12],totals[13])/count);
 workgroupBarrier();
 partial[lane][0]=select(0.0,distance(vec3f(mine[11],mine[12],mine[13]),centre),mine[9]>0.0);
 ${workgroupSumLoop(FOOTPRINT, 'partial[lane][0]=max(partial[lane][0],partial[lane+stride][0]);')}
 if(lane!=0u||probe.depth<=0.0){return;}
 for(var w=0u;w<${PDF_BALL_WORD}u;w++){
  let low=totals[2u*w]/count;
  let high=select(0.0,totals[2u*w+1u]/count,w<${PDF_BALL_WORD - 1}u);
  brdf[index*${PDF_LOBE_WORDS}u+w]=pack2x16float(vec2f(low,high));
 }
 let ball=spPdfBallWords(centre,partial[0][0],totals[14]>0.0);
 brdf[index*${PDF_LOBE_WORDS}u+${PDF_BALL_WORD}u]=ball.x;
 brdf[index*${PDF_LOBE_WORDS}u+${PDF_BALL_WORD + 1}u]=ball.y;
 disocclusion[index]=select(0u,1u,spFlag(SP_FLAG_DISOCCLUSION)&&totals[10]>=count*sp.tuning.y)|select(0u,${YOUNG_PIXELS_BIT}u,totals[15]>0.0);
}`,
)

/** The screen data's program over `samples` of a tile. */
export const screenDataShader = (samples: readonly [number, number]) =>
  wgslProgram(spParams(B.params), [
    spCommon(samples),
    spSurface(B.normals, B.flags),
    spProbes(B.info, B.normal, B.counts),
    spHistory(B.shading, B.keptDepth, B.vectors),
    blueNoiseWgsl(0, B.blue),
    SCREEN_DATA_WGSL,
  ])
