import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { wgslConsts } from '../../../../../math/src/wgsl/consts.ts'
import { fastAcos } from '../../../../../math/src/wgsl/geometry.ts'
import { edgeWeight } from '../../../../../math/src/wgsl/youngHistory.ts'
import { blueNoiseWgsl } from '../../../gpu/noise/blueNoiseWgsl.ts'
import { spCommon, spParams } from '../../../lighting/bounce/screen/commonWgsl.ts'
import { SP_ASKED_HIT } from './guidedWgsl.ts'
import { SP_QUANTIZE } from './gatherWgsl.ts'
import { spProbes, spWay } from './probesWgsl.ts'
import {
  VIEW_PROBE_FORMATS as F,
  PROBE_PIXEL_BINDINGS,
  bindingTable,
} from '../../../lighting/bounce/screen/viewProbeLayout.ts'

/** The spatial filter's bindings: the probes' records and pixels, the probes flagged as disoccluded, the
 *  gathered radiance read and the one written, the share of each probe's rays that move, the rank of the pass (its first word). */
export const SPATIAL_BINDINGS = bindingTable({
  ...PROBE_PIXEL_BINDINGS,
  disocclusion: [5, 'buffer-read'],
  gatherIn: [6, 'float'],
  gatherOut: [7, { store: F.gather }],
  moving: [8, 'buffer-read'],
  blue: [9, 'float'],
  pass: [10, 'uniform'],
  aoIn: [11, 'float'],
  aoOut: [12, { store: F.extraAo }],
})

const B = SPATIAL_BINDINGS.at

/** The layout of the spatial filter's group: the extra ambient occlusion it reads and writes only where the probes keep one. */
export const spatialEntries = (extraAo: boolean) =>
  SPATIAL_BINDINGS.entries.filter(
    (entry) => extraAo || (entry.binding !== B.aoIn && entry.binding !== B.aoOut),
  )

/**
 * The neighbours of a probe the filter reads, in tiles from its own: the four beside it, then the eight a probe that moves
 * takes besides — the four diagonal and the four two tiles off.
 */
const SP_NEIGHBOURS = wgslBlock(
  'SP_NEIGHBOURS',
  [],
  `var<private> SP_NEIGHBOUR_OFFSETS:array<vec2i,12>=array<vec2i,12>(
 vec2i(-1,0),vec2i(1,0),vec2i(0,-1),vec2i(0,1),
 vec2i(-2,0),vec2i(2,0),vec2i(0,-2),vec2i(0,2),vec2i(-1,1),vec2i(1,1),vec2i(-1,-1),vec2i(1,-1));`,
)

/** Whether the probe `index` is flagged disoccluded, in WGSL: its word, or its lowest bit where the word also flags its young pixels
 *  (`YOUNG_PIXELS_BIT`, the probes traced a share an image). */
const disoccluded = (amortized: boolean) =>
  amortized ? '(disocclusion[index]&1u)!=0u' : 'disocclusion[index]!=0u'

/** The declarations of the spatial filter: the probes' pixels, the disocclusion, the motion, the gathered radiance in and out, and the extra occlusion where it is kept. */
const spatialDeclarations = (
  extraAo: boolean,
) => `@group(0) @binding(${B.pixels}) var<storage,read> probePixels:array<u32>;
@group(0) @binding(${B.disocclusion}) var<storage,read> disocclusion:array<u32>;
@group(0) @binding(${B.moving}) var<storage,read> probeMoving:array<f32>;
@group(0) @binding(${B.gatherIn}) var gatherIn:texture_2d<f32>;
@group(0) @binding(${B.gatherOut}) var gatherOut:texture_storage_2d<${F.gather},write>;
@group(0) @binding(${B.pass}) var<uniform> spatialPass:vec4u;
${
  extraAo
    ? `@group(0) @binding(${B.aoIn}) var aoIn:texture_2d<f32>;
@group(0) @binding(${B.aoOut}) var aoOut:texture_storage_2d<${F.extraAo},write>;`
    : ''
}`

/** What two probes alone give each other (`spPairOf`): the neighbour's weight by its depth and,
 *  relaxed, by how far it stands on the probe's surface as the image shows it. */
const SP_NEIGHBOUR_PAIRS = `/** The weight of a neighbour's probe by how near its depth lies to the probe's: nothing for a probe on no lit surface. */
fn spFilterPosition(neighbour:f32,depth:f32)->f32{
 if(neighbour<0.0){return 0.0;}
 let relative=abs(neighbour-depth)/depth;
 return exp2(-sp.spatial.x*relative*relative);
}
/** How far the neighbour's probe \`other\` stands on the surface of the probe \`own\`: the young history's one edge weight (\`edgeWeight\`: its
 *  distance to the probe's plane over the probe's depth, the plane scale of the pixels' neighbourhoods, \`SP_PLANE_SCALE\`; the square of one
 *  less the angle between their normals, in radians, nothing from one). */
fn spSameSurface(own:SpProbe,other:SpProbe)->f32{
 return edgeWeight(SP_PLANE_SCALE,abs(dot(other.P-own.P,own.N))/own.depth,1.0-saturate(fastAcos(saturate(dot(other.N,own.N)))));
}
/** The pixel the probe at the atlas place \`atlas\` stands on. */
fn spPixelOf(atlas:vec2u)->vec2u{
 let word=probePixels[spIndexOf(atlas)];
 return vec2u(word&0xffffu,word>>16u);
}
/** Whether the neighbour's probe \`other\` at the pixel \`to\` stands on the surface of the probe \`own\` at the pixel \`pixel\` as the image shows
 *  it (\`spOnSurfaceOnScreen\`), the way read only where it could lie behind a step (\`spWayCanFail\`; #1598): a plane a hundredth of the depth
 *  off — the wheel of a car 47 cm behind its rear face at 47 m — weighs as the probe's own by the plane alone. */
fn spSeenOnSurface(own:SpProbe,pixel:vec2u,other:SpProbe,to:vec2u)->bool{
 if(all(pixel==to)){return true;}
 let z=hizOpaqueDepth(vec2i(pixel));
 if(!spWayCanFail(spWayTo(pixel,own.P,z,to),own.P,own.N,other.P)){return true;}
 return spOnSurfaceOnScreen(pixel,own.P,own.N,z,to,other.P);
}
/** The weight of the neighbour's probe \`probe\` at the pixel \`to\` for the probe \`own\` at the pixel \`pixel\`, what the two probes alone give
 *  (\`spPairOf\`): by its depth (\`spFilterPosition\`) — and, \`relax\`ed, whatever the angle, by how far it stands on the probe's surface where
 *  \`surface\` (\`spSameSurface\`), none behind a step of that surface as the image shows it (\`spSeenOnSurface\`) —; the angle to its hit, a
 *  texel's, is the texel's (\`spGatherNeighbour\`). */
fn spPairWeight(own:SpProbe,pixel:vec2u,probe:SpProbe,to:vec2u,relax:bool,surface:bool)->f32{
 let position=spFilterPosition(probe.depth,own.depth);
 if(position<=0.0||!relax){return position;}
 var angleWeight=1.0;
 if(surface){
  angleWeight=spSameSurface(own,probe);
  if(angleWeight>0.0&&!spSeenOnSurface(own,pixel,probe,to)){angleWeight=0.0;}
 }
 return position*angleWeight;
}
`

/** The pair of a probe and its neighbour (`spPairOf`), the filter's word of a disoccluded probe read by `disoccluded`. */
const spPairOfWgsl = (
  amortized: boolean,
) => `/** What the probe at \`atlas\` and its neighbour \`k\` (\`SP_NEIGHBOUR_OFFSETS\`) give each other, the same for every texel: the neighbour's point and
 *  its weight (\`spPairWeight\`), none where there is no such neighbour — off the grid, or past the four a probe that does not move reads. */
fn spPairOf(atlas:vec2u,k:u32)->vec4f{
 if(atlas.x>=sp.grid.x||atlas.y>=sp.grid.z){return vec4f(0.0);}
 let own=spProbeOrDead(atlas);
 if(!(own.depth>0.0)){return vec4f(0.0);}
 let index=spIndexOf(atlas);
 let moving=probeMoving[index]>0.01;
 if(k>=select(4u,12u,moving)){return vec4f(0.0);}
 let tile=vec2i(spProbeTile(index,probePixels[index]))+SP_NEIGHBOUR_OFFSETS[k];
 if(any(tile<vec2i(0))||any(tile>=vec2i(sp.grid.xy))){return vec4f(0.0);}
 let neighbour=vec2u(tile);
 let probe=spReadProbe(neighbour);
 let relax=${disoccluded(amortized)}||moving;
 return vec4f(probe.P,spPairWeight(own,spPixelOf(atlas),probe,spPixelOf(neighbour),relax,moving&&!own.foliage));
}
`

/** The hit distance of a guided probe's texel no ray fell in (`SP_ASKED_CODE`): it names none, and the angle between it and a neighbour is
 *  that to the one hit the two name, if any. */
const NO_HIT = 'const SP_NO_HIT:f32=-2.0;\n'

/** Whether the texel is a hole its neighbours fill: under the horizon at this image, no pixel asks it. Every neighbour's texel that is asked counts in
 *  full in the mean, the one no ray fell in at nothing, whatever the angle takes from the light of the others: a mean over the texels a ray
 *  fell in alone filled the hole at the weight of their rays (#1663: a small lamp near a wall's horizon lit it a third more). */
const HOLE_FILLED = ' let hole=hit<0.0&&hit!=SP_NO_HIT;\n'

/** What a neighbour's probe gives a texel (`spGatherNeighbour`): by the angle to its hit beside
 *  the pair's weight, and its extra ambient occlusion where the probes keep one (`extraAo`). */
const spGatherNeighbourWgsl = (extraAo: boolean, guided: boolean) =>
  `${guided ? NO_HIT : ''}/** What a neighbour gives a texel: its weighted light, its weight in \`light.w\`, and its weighted extra ambient occlusion. */
struct SpNeighbour{light:vec4f,ao:f32,}
/** The weighted light of texel \`t\` of the probe of tile \`tile\` for the probe \`own\` (\`hit\` its own hit distance there), what the pair \`pair\`
 *  of the two probes gives (\`spPairOf\`: the neighbour's point, its weight), none for a neighbour that gives none: by the angle to the neighbour's
 *  hit beside that weight, or, \`relax\`ed, that weight alone. */
fn spGatherNeighbour(tile:vec2i,t:vec2u,own:SpProbe,direction:vec3f,hit:f32,relax:bool,pair:vec4f)->SpNeighbour{
 let none=SpNeighbour(vec4f(0.0),0.0);
 if(!(pair.w>0.0)){return none;}
 let atlas=vec2u(tile);
 let kept=textureLoad(gatherIn,vec2i(atlas*SP_GATHER+t),0);
 let keptHit=spHitFromCode(kept.w);
 if(keptHit<0.0){return none;}
 var weight=pair.w;
${guided ? HOLE_FILLED : ''} if(!relax${guided ? '&&(hit>=0.0||kept.w>SP_ASKED_CODE)' : ''}){
  let reach=${guided ? 'select(hit,select(keptHit,min(keptHit,hit),hit>=0.0),kept.w>SP_ASKED_CODE)' : 'select(keptHit,min(keptHit,hit),hit>=0.0)'};
  let toHit=pair.xyz+direction*reach-own.P;
  let angle=fastAcos(dot(toHit,direction)/max(length(toHit),1e-6));
  weight=pair.w*(1.0-saturate(angle/sp.spatial.y));
 }
 ${extraAo ? 'let ao=textureLoad(aoIn,vec2i(atlas*SP_GATHER+t),0).r*weight;' : 'let ao=0.0;'}
 return SpNeighbour(vec4f(kept.rgb*weight,${guided ? 'select(weight,pair.w,hole)' : 'weight'}),ao);
}`

/** What a neighbour's probe gives a texel, weighed by its depth and by the angle to the texel's hit, or, relaxed for a probe that moves, by
 *  how far it stands on the probe's own surface. */
const spatialNeighbour = (extraAo: boolean, amortized: boolean, guided: boolean) =>
  SP_NEIGHBOUR_PAIRS + spPairOfWgsl(amortized) + spGatherNeighbourWgsl(extraAo, guided)

/** The probes of the atlas the workgroup `wg`'s eight by eight texels lie in (`spGroupProbes`): the first, and how many along each axis —
 *  `groupSpan(SP_GATHER)` at most. What the spatial filter makes once a probe of its workgroup read (its pairs, `spFillPairs`). */
const SP_GROUP_PROBES = wgslBlock(
  'SP_GROUP_PROBES',
  [],
  `struct SpGroupProbes{first:vec2u,span:vec2u,}
fn spGroupProbes(wg:vec2u)->SpGroupProbes{
 let first=(wg*8u)/SP_GATHER;
 return SpGroupProbes(first,(wg*8u+vec2u(7u))/SP_GATHER-first+vec2u(1u));
}`,
)

/** Where rays are guided, what a neighbour does not give a texel stays with the texel: the two exchange a share of their difference, the same
 *  both ways, so the probes' light together is kept whichever texel a ray fell in. A mean over the weights taken alone made light: a texel a
 *  heavy ray fell in, its neighbours refused by the angle to its near hit, kept it whole, while the same texel empty at another image took
 *  its neighbours' by their weight (#1663: a small lamp before a wall lit it half as much again). A probe that takes its neighbours whatever the angle
 *  weighs them alike whether a ray fell or not: the mean holds. */
const KEEPS_REFUSED = (extraAo: boolean) => `  if(!relax&&ownHit>=0.0){
   let refused=5.0-total.w;
   total+=vec4f(own.rgb,1.0)*refused;
${extraAo ? '   totalAo+=textureLoad(aoIn,vec2i(id),0).r*refused;\n' : ''}  }
`

/** The kernel: the pairs of the probes its workgroup holds made once (\`spFillPairs\`), then each texel's own light and its neighbours'
 *  summed, quantized with a dither (\`spFilterTexel\`). */
const spatialKernel = (
  extraAo: boolean,
  amortized: boolean,
  guided: boolean,
) => `/** The pairs of the probes the workgroup holds (\`spPairOf\`), each probe's \`SP_NEIGHBOUR_COUNT\` in a row, the probes row by row from the first. */
var<workgroup> spPairs:array<vec4f,SP_GROUP_PAIRS>;
const SP_NEIGHBOUR_COUNT:u32=12u;
/** Each lane of the workgroup \`wg\` makes its share of the pairs of its probes. */
fn spFillPairs(wg:vec2u,lane:u32){
 let probes=spGroupProbes(wg);
 for(var pair=lane;pair<probes.span.x*probes.span.y*SP_NEIGHBOUR_COUNT;pair+=64u){
  let p=pair/SP_NEIGHBOUR_COUNT;
  spPairs[pair]=spPairOf(probes.first+vec2u(p%probes.span.x,p/probes.span.x),pair%SP_NEIGHBOUR_COUNT);
 }
}
/** The texel \`id\` of the workgroup \`wg\` filtered, its probe's pairs made. */
fn spFilterTexel(id:vec2u,wg:vec2u){
 let atlas=id/SP_GATHER;
 if(atlas.x>=sp.grid.x||atlas.y>=sp.grid.z){return;}
 let t=id%SP_GATHER;
 let index=spIndexOf(atlas);
 let own=textureLoad(gatherIn,vec2i(id),0);
 let probe=spProbeOrDead(atlas);
 var out=vec4f(0.0,0.0,0.0,own.w);
 var occlusion=1.0;
 let ownHit=spHitFromCode(own.w);
 if(probe.depth>0.0){
  let tile=spProbeTile(index,probePixels[index]);
  let direction=equalAreaDecode((vec2f(t)+blueNoiseVec2(tile,sp.mode.w))/f32(SP_GATHER));
  let moving=probeMoving[index]>0.01;
  let relax=${disoccluded(amortized)}||moving;
  // A probe that moves takes its neighbours whatever their hits' angle, eight more of them, but on its own surface alone (\`spPairWeight\`).
  let probes=spGroupProbes(wg);
  let row=((atlas.y-probes.first.y)*probes.span.x+atlas.x-probes.first.x)*SP_NEIGHBOUR_COUNT;
  var total=select(vec4f(0.0),vec4f(own.rgb,1.0),ownHit>=0.0);
  var totalAo=${extraAo ? 'select(0.0,textureLoad(aoIn,vec2i(id),0).r,ownHit>=0.0)' : '0.0'};
  for(var k=0u;k<select(4u,12u,moving);k++){
   let near=spGatherNeighbour(vec2i(tile)+SP_NEIGHBOUR_OFFSETS[k],t,probe,direction,${guided ? 'select(ownHit,SP_NO_HIT,own.w==SP_ASKED_CODE)' : 'ownHit'},relax,spPairs[row+k]);
   total+=near.light;
   totalAo+=near.ao;
  }
${guided ? KEEPS_REFUSED(extraAo) : ''}  let dither=blueNoiseScalar(id,sp.size.w%SP_TILE_JITTERS+spatialPass.x+11u);
  out=vec4f(spQuantize(select(vec3f(0.0),total.rgb/total.w,total.w>0.0),dither),own.w);
  occlusion=select(0.0,totalAo/total.w,total.w>0.0);
 }
 textureStore(gatherOut,vec2i(id),out);
${extraAo ? ' textureStore(aoOut,vec2i(id),vec4f(spExtraAoFiltered(occlusion),0.0,0.0,0.0));' : ''}
}
@compute @workgroup_size(8,8)
fn spatialFilter(@builtin(global_invocation_id) id:vec3u,@builtin(workgroup_id) wg:vec3u,@builtin(local_invocation_index) lane:u32){
 spFillPairs(wg.xy,lane);
 workgroupBarrier();
 spFilterTexel(id.xy,wg.xy);
}`

/**
 * THE SPATIAL FILTER, one pass of it: each texel of a probe's octahedron averages the same texel of the four
 * probes next to it — the uniform probes of the tiles at its left, right, above and below — and its
 * own. A neighbour weighs by how near its depth the probe's lies (`exp2(-scale · (Δdepth / depth)²)`, so
 * that a probe on another surface weighs nothing) and by the angle its ray makes with the probe's (the polynomial arc cosine, `fastAcos`): the neighbour's
 * hit, from the neighbour, along the texel's direction, seen from the probe, against the direction itself
 * — one minus the angle over `viewProbeSpatialFilterMaxHitAngle` —, the neighbour's distance held to the probe's own,
 * so that a contact shadow keeps its edge and a long distance is not mistaken for a wall. A probe flagged as
 * disoccluded (`screenData`) takes its neighbours' light whatever the angle: what its pixels hold of
 * history is too short to wait for. A probe over a hundredth of its rays moving (`probeMoving`) filters
 * strongly, its history being short too: eight probes more — the four diagonal and the four two tiles off — and no angle test, but on
 * its own surface alone (`spSameSurface`: the neighbour's distance to its plane over its depth and the angle between their normals, the
 * young history's one edge weight, `edgeWeight`, nothing past a radian), unless it has backface diffuse light: weighed by their depth
 * alone, a moving car's rear face took the light of the road under its rear bumper, at its depth, in its shadow, whose rays toward the
 * eye meet the underbody. On its surface as the image shows it, too (`spSeenOnSurface`, #1598): the plane weighs a distance over the depth,
 * and a car's wheel 47 cm behind its rear face at 47 m weighed a fifth of the face's own — at each of the three passes, with nothing to
 * offset it where the face's own probes stand alone, its adaptive ones being no probe's neighbours: the face's light was its wheel's nook's
 * by 0.82 a pass, 0.55 after three, dark slate where the truth is grey. A probe under that hundredth, disoccluded or not, weighs its neighbours as before.
 * What two probes give each other alone — the neighbour's record, its depth's weight and, relaxed, its surface's and its way's — is made once
 * for each pair of the probes a workgroup's texels lie in (`spFillPairs`, in workgroup memory), not at every texel: the angle to a neighbour's
 * hit, the texel's, stays the texel's. A texel that received no ray (a distance
 * of `-1`) gives none and takes none; the distance is the composite's code (`spHitCode`), carried through the passes. The light a pass writes is
 * as an 11-11-10 target holds it (`spQuantize`), dithered by the blue noise of the texel at the frame, the pass's rank and eleven. With the extra
 * ambient occlusion the same weights average it (`aoIn`, `aoOut`): `ao` is the weighted occlusion of the neighbour, its weight in `w` of the
 * light's.
 */
const spSpatial = (extraAo: boolean, amortized: boolean, guided: boolean) =>
  wgslBlock(
    `SP_SPATIAL(${extraAo}${amortized ? ', amortized' : ''}${guided ? ', guided' : ''})`,
    [
      SP_NEIGHBOURS,
      SP_QUANTIZE,
      fastAcos,
      edgeWeight,
      spWay,
      SP_GROUP_PROBES,
      ...(guided ? [SP_ASKED_HIT] : []),
    ],
    [
      spatialDeclarations(extraAo),
      spatialNeighbour(extraAo, amortized, guided),
      spatialKernel(extraAo, amortized, guided),
    ].join('\n'),
  )

/** @internal The most probes of the atlas along an axis the eight texels of a workgroup's side lie in, for probes of `gather` texels a side: one
 *  where the side or the gather holds the other a whole number of times, past it where a side straddles two probes (the pairs a workgroup
 *  makes, `spFillPairs`). */
export function groupSpan(gather: number) {
  let most = 1
  for (let side = 0; side < 8 * gather; side += 8)
    most = Math.max(most, Math.floor((side + 7) / gather) - Math.floor(side / gather) + 1)
  return most
}

/** The spatial filter's program over `gather × gather` texels a probe and `samples` of a tile; with the extra ambient occlusion where `extraAo`. */
export const spatialFilterShader = (
  gather: number,
  samples: readonly [number, number],
  extraAo = false,
  amortized = false,
  guided = false,
) =>
  wgslProgram(
    `${spParams(B.params)}
${wgslConsts({ SP_GATHER: gather, SP_GROUP_PAIRS: groupSpan(gather) ** 2 * 12 })}`,
    [
      spCommon(samples),
      spProbes(B.info, B.normal, B.counts),
      blueNoiseWgsl(0, B.blue),
      spSpatial(extraAo, amortized, guided),
    ],
  )
