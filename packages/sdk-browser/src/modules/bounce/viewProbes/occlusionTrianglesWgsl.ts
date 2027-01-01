import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { wgslConsts } from '../../../../../math/src/wgsl/consts.ts'
import { wgslF32 } from '../../../../../math/src/wgsl/number.ts'
import { frameAround, outOfFrame } from '../../../../../math/src/wgsl/basis.ts'
import { sampleCosineHemisphere } from '../../../../../math/src/wgsl/sampling.ts'
import { dagReadLayoutEntries } from '../../../geometry/dag/shader/bindings.ts'
import { computeBufferEntry } from '../../../gpu/core/computeBindings.ts'
import { blueNoiseWgsl } from '../../../gpu/noise/blueNoiseWgsl.ts'
import { overflowTilesBlock } from '../../../visibility/closureTiles/closureTilesWgsl.ts'
import {
  NO_SCENE_MASKS,
  type SceneMaskPrograms,
} from '../../../lighting/rays/sceneTrace/sceneMaskPrograms.ts'
import {
  sceneMaskedLayoutEntries,
  sceneMaskWgsl,
} from '../../../lighting/rays/sceneTrace/sceneMaskWgsl.ts'
import { sceneTraceWgsl } from '../../../lighting/rays/sceneTrace/sceneTraceWgsl.ts'
import { spCommon, spParams } from '../../../lighting/bounce/screen/commonWgsl.ts'
import { SP_BENT_WGSL } from '../../../lighting/bounce/screen/historyWgsl.ts'
import { SP_OCCLUSION_CELLS, type OcclusionShape } from './occlusionWgsl.ts'
import { spOcclusionTileList } from './tileListWgsl.ts'
import { spSurface } from './probesWgsl.ts'
import {
  VIEW_PROBE_FORMATS as F,
  bindingTable,
} from '../../../lighting/bounce/screen/viewProbeLayout.ts'
import { SP_FIXED_CAST } from './traceWgsl.ts'

/** The bindings of the occlusion cast through the scene's triangles in group 0, clear of the cut's tables (1, 6, 7, 9): the view probes' parameters, the image's
 *  normals and flags, the blue noise and the occlusion written (as `F.occlusion` says; with the bent normal, as `F.bentOcclusion`). */
export const OCCLUSION_TRIANGLES_BINDINGS = bindingTable({
  params: [20, 'uniform'],
  normals: [21, 'float'],
  flags: [22, 'uint'],
  blue: [23, 'float'],
  occlusion: [24, { store: F.occlusion }],
})
const B = OCCLUSION_TRIANGLES_BINDINGS.at
/** The binding of the closure's region of the closure tiles' list (`closureRegionOf`) in the group of the pass over the overflow tiles of a closure past the first. */
export const OCCLUSION_TRIANGLES_OVERFLOW_BINDING = 25
/** The binding of the list of the occlusion's tiles the placement fills (`spListOcclusionTiles`), which the first closure's pass runs over. */
export const OCCLUSION_TRIANGLES_LISTED_BINDING = 26
/** The scene trace's group and its first binding in it. */
export const OCCLUSION_TRIANGLES_SCENE = { group: 2, first: 0 } as const
/** The entry point of the program. */
export const OCCLUSION_TRIANGLES_ENTRY = 'occlusionTriangles'

/** The layout of the group 0 of the pass: its bindings, with the bent normal's word where the occlusion keeps it, and the cut's tables. */
export const occlusionTrianglesEntries = (bentNormal: boolean, overflow = false) => [
  ...OCCLUSION_TRIANGLES_BINDINGS.entries.map((entry) =>
    entry.binding === B.occlusion && bentNormal
      ? { ...entry, storageTexture: { ...entry.storageTexture!, format: F.bentOcclusion } }
      : entry,
  ),
  ...dagReadLayoutEntries(),
  computeBufferEntry(
    overflow ? OCCLUSION_TRIANGLES_OVERFLOW_BINDING : OCCLUSION_TRIANGLES_LISTED_BINDING,
    'read-only-storage',
  ),
]
/** The layout of its scene trace group. */
export const occlusionTrianglesSceneEntries = () =>
  sceneMaskedLayoutEntries(OCCLUSION_TRIANGLES_SCENE.first)

/**
 * THE NEAR OCCLUSION CAST THROUGH THE SCENE'S TRIANGLES (`occlusionTriangles`, `viewProbeNearOcclusionHardwareRayTracing`), a thread a texel of the
 * occlusion as the pass of the horizon search is (`spOcclusionPixel`): a pixel that is a lit surface casts `rays` rays — cosine distributed over its
 * hemisphere by the texel's blue noise (as the horizon search's, not the pixel's it stands for) at the probes' gather state frame times the count plus the ray's rank — from its point moved off along its normal by
 * the setting's metres, as far as two tiles of pixels of the image's width at its depth (`spFixedWide`), the translucent primitives passed and the first hit of any
 * primitive ending the search. The amount is the share of the rays left open, the direction of the open sky their mean, as long as the amount, as the stochastic
 * hemisphere's is: the word the pass of the horizon search writes, which the next passes read as theirs.
 */
const occlusionTrianglesKernel = (
  shape: OcclusionShape,
  rays: number,
  bias: number,
  overflow: boolean,
) => `@group(0) @binding(${B.occlusion}) var occlusion:texture_storage_2d<${shape.bentNormal ? F.bentOcclusion : F.occlusion},write>;
const SP_RAYS:u32=${rays}u;
const SP_NORMAL_BIAS:f32=${wgslF32(bias)};
@compute @workgroup_size(8,8)
${
  overflow
    ? `fn ${OCCLUSION_TRIANGLES_ENTRY}(@builtin(workgroup_id) group:vec3u,@builtin(local_invocation_id) local:vec3u){
 // A closure tile of the side of a workgroup in pixels: the texels of its pixels are the first threads of the workgroup, the side over the reduction along each way.
 let entry=overflowTileAt(group);
 if(entry.z==0u||any(local.xy>=vec2u(8u/SP_OCCLUSION_DOWNSAMPLE))){return;}
 let id=vec3u(entry.xy*(8u/SP_OCCLUSION_DOWNSAMPLE)+local.xy,0u);`
    : `fn ${OCCLUSION_TRIANGLES_ENTRY}(@builtin(workgroup_id) group:vec3u,@builtin(num_workgroups) groups:vec3u,@builtin(local_invocation_id) local:vec3u){
 // A tile of the occlusion the placement listed (\`spListedOcclusionTile\`): eight by eight texels, a thread each.
 let listed=spListedOcclusionTile(group,groups);
 if(listed.z==0u){return;}
 let id=vec3u(listed.xy*8u+local.xy,0u);`
}
 if(any(id.xy*SP_OCCLUSION_DOWNSAMPLE>=sp.size.xy)){return;}
 let pixel=spOcclusionPixel(id.xy);
 let s=spSurfaceAt(pixel);
 var open=0.0;
 var bent=vec3f(0.0);
 var stored=vec3f(0.0,0.0,1.0);
 var amount=0.0;
 if(s.lit){
  let frame=frameAround(s.N);
  let reach=spFixedWide(s.P,2.0*f32(sp.size.z));
  let origin=s.P+s.N*SP_NORMAL_BIAS-view.display.yzw;
  for(var n=0u;n<SP_RAYS;n++){
   let d=outOfFrame(sampleCosineHemisphere(blueNoiseVec2(id.xy,sp.frames.x*SP_RAYS+n)),frame);
   let hit=stTrace(StRay(origin,d,0.0,reach,ST_SKIP_TRANSLUCENT|ST_ANY_HIT));
   if(!hit.hit){
    open+=1.0;
    bent+=d;
   }
  }
  amount=open/f32(SP_RAYS);
  let norm=length(bent);
  stored=select(s.N*amount,bent*(amount/norm),norm>0.0);
 }
 ${shape.bentNormal ? 'textureStore(occlusion,vec2i(id.xy),vec4u(spBentPack(stored),0u,0u,0u));' : 'textureStore(occlusion,vec2i(id.xy),vec4f(round(saturate(amount)*255.0)/255.0,0.0,0.0,0.0));'}
}`

/** The program of the pass over the occlusion's `shape`, `samples` of a probe's tile, casting `rays` rays a pixel that cut the surfaces by the graph masks `programs`; with `overflow`, over the overflow tiles of a closure past
 *  the first (dispatched over the closure tiles, not the view), the closure's region of the closure tiles' list bound at `OCCLUSION_TRIANGLES_OVERFLOW_BINDING`;
 *  else over the tiles of the occlusion the placement listed (`spListOcclusionTiles`), bound at `OCCLUSION_TRIANGLES_LISTED_BINDING`. */
export const occlusionTrianglesProgram = (
  shape: OcclusionShape,
  samples: readonly [number, number],
  rays: number,
  bias: number,
  programs: SceneMaskPrograms = NO_SCENE_MASKS,
  overflow = false,
) =>
  wgslProgram(
    `${spParams(B.params)}
${wgslConsts({ SP_OCCLUSION_DOWNSAMPLE: shape.downsample })}
${occlusionTrianglesKernel(shape, rays, bias, overflow)}`,
    [
      overflow
        ? overflowTilesBlock(OCCLUSION_TRIANGLES_OVERFLOW_BINDING)
        : spOcclusionTileList(OCCLUSION_TRIANGLES_LISTED_BINDING),
      spCommon(samples),
      spSurface(B.normals, B.flags),
      blueNoiseWgsl(0, B.blue),
      SP_FIXED_CAST,
      frameAround,
      outOfFrame,
      sampleCosineHemisphere,
      SP_OCCLUSION_CELLS,
      ...(shape.bentNormal ? [SP_BENT_WGSL] : []),
      sceneTraceWgsl(OCCLUSION_TRIANGLES_SCENE.group, OCCLUSION_TRIANGLES_SCENE.first, programs),
      sceneMaskWgsl(OCCLUSION_TRIANGLES_SCENE.group, OCCLUSION_TRIANGLES_SCENE.first, programs),
    ],
  )
