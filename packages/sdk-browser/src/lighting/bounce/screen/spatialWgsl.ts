import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { wgslConsts } from '../../../../../math/src/wgsl/consts.ts'
import { fastAcos } from '../../../../../math/src/wgsl/geometry.ts'
import { edgeWeight } from '../../../../../math/src/wgsl/youngHistory.ts'
import { blueNoiseWgsl } from '../../../gpu/noise/blueNoiseWgsl.ts'
import { spCommon, spParams } from './commonWgsl.ts'
import { SP_QUANTIZE } from './gatherWgsl.ts'
import { spProbes, spWay } from './probesWgsl.ts'
import {
  SCREEN_PROBE_FORMATS as F,
  PROBE_PIXEL_BINDINGS,
  bindingTable,
} from './screenProbeLayout.ts'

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

/** What a neighbour's probe gives a texel, weighed by its depth and by the angle to the texel's hit, or, relaxed for a probe that moves, by
 *  how far it stands on the probe's own surface. */
const spatialNeighbour = (
  extraAo: boolean,
) => `/** The weight of a neighbour's probe by how near its depth lies to the probe's: nothing for a probe on no lit surface. */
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
/** What a neighbour gives a texel: its weighted light, its weight in \`light.w\`, and its weighted extra ambient occlusion. */
struct SpNeighbour{light:vec4f,ao:f32,}
/** The weighted light of texel \`t\` of the probe of tile \`tile\` for the probe \`own\` at the pixel \`pixel\` (\`hit\` its own hit distance there),
 *  none for a neighbour that gives none: by the angle to the neighbour's hit, or, \`relax\`ed, whatever the angle — by how far it stands on
 *  the probe's surface where \`surface\` (\`spSameSurface\`), none behind a step of that surface as the image shows it (\`spSeenOnSurface\`). */
fn spGatherNeighbour(tile:vec2i,t:vec2u,own:SpProbe,pixel:vec2u,direction:vec3f,hit:f32,relax:bool,surface:bool)->SpNeighbour{
 let none=SpNeighbour(vec4f(0.0),0.0);
 if(any(tile<vec2i(0))||any(tile>=vec2i(sp.grid.xy))){return none;}
 let atlas=vec2u(tile);
 let probe=spReadProbe(atlas);
 let position=spFilterPosition(probe.depth,own.depth);
 if(position<=0.0){return none;}
 let kept=textureLoad(gatherIn,vec2i(atlas*SP_GATHER+t),0);
 let keptHit=spHitFromCode(kept.w);
 if(keptHit<0.0){return none;}
 var angleWeight=1.0;
 if(!relax){
  let reach=select(keptHit,min(keptHit,hit),hit>=0.0);
  let toHit=probe.P+direction*reach-own.P;
  let angle=fastAcos(dot(toHit,direction)/max(length(toHit),1e-6));
  angleWeight=1.0-saturate(angle/sp.spatial.y);
 }else if(surface){
  angleWeight=spSameSurface(own,probe);
  if(angleWeight>0.0&&!spSeenOnSurface(own,pixel,probe,spPixelOf(atlas))){angleWeight=0.0;}
 }
 let weight=position*angleWeight;
 ${extraAo ? 'let ao=textureLoad(aoIn,vec2i(atlas*SP_GATHER+t),0).r*weight;' : 'let ao=0.0;'}
 return SpNeighbour(vec4f(kept.rgb*weight,weight),ao);
}`

/** The kernel: the texel's own light and its neighbours' summed, quantized with a dither. */
const spatialKernel = (extraAo: boolean) => `@compute @workgroup_size(8,8)
fn spatialFilter(@builtin(global_invocation_id) id:vec3u){
 let atlas=id.xy/SP_GATHER;
 if(atlas.x>=sp.grid.x||atlas.y>=sp.grid.z){return;}
 let t=id.xy%SP_GATHER;
 let index=spIndexOf(atlas);
 let own=textureLoad(gatherIn,vec2i(id.xy),0);
 let probe=spProbeOrDead(atlas);
 var out=vec4f(0.0,0.0,0.0,own.w);
 var occlusion=1.0;
 let ownHit=spHitFromCode(own.w);
 if(probe.depth>0.0){
  let tile=spProbeTile(index,probePixels[index]);
  let pixel=spPixelOf(atlas);
  let direction=equalAreaDecode((vec2f(t)+blueNoiseVec2(tile,sp.mode.w))/f32(SP_GATHER));
  let moving=probeMoving[index]>0.01;
  let relax=disocclusion[index]!=0u||moving;
  // A probe that moves takes its neighbours whatever their hits' angle, eight more of them, but on its own surface alone: weighed by
  // their depth alone, a moving car's rear face took the light of the road under its rear bumper, at its depth, in its shadow, whose
  // rays toward the eye meet the underbody. A probe with backface diffuse light, whose normal says little of the light it gathers,
  // keeps them all.
  let surface=moving&&!probe.foliage;
  var total=select(vec4f(0.0),vec4f(own.rgb,1.0),ownHit>=0.0);
  var totalAo=${extraAo ? 'select(0.0,textureLoad(aoIn,vec2i(id.xy),0).r,ownHit>=0.0)' : '0.0'};
  for(var k=0u;k<select(4u,12u,moving);k++){
   let near=spGatherNeighbour(vec2i(tile)+SP_NEIGHBOUR_OFFSETS[k],t,probe,pixel,direction,ownHit,relax,surface);
   total+=near.light;
   totalAo+=near.ao;
  }
  let dither=blueNoiseScalar(id.xy,sp.size.w%SP_TILE_JITTERS+spatialPass.x+11u);
  out=vec4f(spQuantize(select(vec3f(0.0),total.rgb/total.w,total.w>0.0),dither),own.w);
  occlusion=select(0.0,totalAo/total.w,total.w>0.0);
 }
 textureStore(gatherOut,vec2i(id.xy),out);
${extraAo ? ' textureStore(aoOut,vec2i(id.xy),vec4f(spExtraAoFiltered(occlusion),0.0,0.0,0.0));' : ''}
}`

/**
 * THE SPATIAL FILTER, one pass of it: each texel of a probe's octahedron averages the same texel of the four
 * probes next to it — the uniform probes of the tiles at its left, right, above and below — and its
 * own. A neighbour weighs by how near its depth the probe's lies (`exp2(-scale · (Δdepth / depth)²)`, so
 * that a probe on another surface weighs nothing) and by the angle its ray makes with the probe's (the polynomial arc cosine, `fastAcos`): the neighbour's
 * hit, from the neighbour, along the texel's direction, seen from the probe, against the direction itself
 * — one minus the angle over `screenProbeSpatialFilterMaxHitAngle` —, the neighbour's distance held to the probe's own,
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
 * by 0.82 a pass, 0.55 after three, dark slate where the truth is grey. A probe under that hundredth, disoccluded or not, weighs its neighbours as before. A texel that received no ray (a distance
 * of `-1`) gives none and takes none; the distance is the composite's code (`spHitCode`), carried through the passes. The light a pass writes is
 * as an 11-11-10 target holds it (`spQuantize`), dithered by the blue noise of the texel at the frame, the pass's rank and eleven. With the extra
 * ambient occlusion the same weights average it (`aoIn`, `aoOut`): `ao` is the weighted occlusion of the neighbour, its weight in `w` of the
 * light's.
 */
const spSpatial = (extraAo: boolean) =>
  wgslBlock(
    `SP_SPATIAL(${extraAo})`,
    [SP_NEIGHBOURS, SP_QUANTIZE, fastAcos, edgeWeight, spWay],
    [spatialDeclarations(extraAo), spatialNeighbour(extraAo), spatialKernel(extraAo)].join('\n'),
  )

/** The spatial filter's program over `gather × gather` texels a probe and `samples` of a tile; with the extra ambient occlusion where `extraAo`. */
export const spatialFilterShader = (
  gather: number,
  samples: readonly [number, number],
  extraAo = false,
) =>
  wgslProgram(
    `${spParams(B.params)}
${wgslConsts({ SP_GATHER: gather })}`,
    [
      spCommon(samples),
      spProbes(B.info, B.normal, B.counts),
      blueNoiseWgsl(0, B.blue),
      spSpatial(extraAo),
    ],
  )
