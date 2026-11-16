import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { FLAT_INDEX_WGSL, WORKGROUP_THREADS_WGSL } from '../../../gpu/dispatch/grid.ts'
import { listWgsl } from '../../../gpu/dispatch/list.ts'

/** The mark the hit word (`spHitWord`) of a ray holds when the traced stage (`traceTracedWgsl.ts`) left it to the radiance cache: `SP_FAR_PENDING`, all its bits set — a
 *  value no distance word holds, its exponent whole —, until `traceFar` answers it. */
export const SP_FAR_PENDING = wgslBlock(
  'SP_FAR_PENDING',
  [],
  'const SP_FAR_PENDING:u32=0xffffffffu;',
)

/** The bit of a ray's hit word (`spHitWord`: the distance in the bits under the sign, the moving flag in the lowest) that says a hit of the meshes' fields answered the ray (`traceMeshWgsl.ts`): the scene stage leaves it. */
export const SP_MESH_HIT = wgslBlock('SP_MESH_HIT', [], 'const SP_MESH_HIT:u32=0x80000000u;')

/** The width of the cone of a ray of the scene stage (`spRayCone`): the texels a side of the grid the ray's trace texel is a texel of. A program
 *  that names it declares the rays (`spRays`) and `SP_TRACE`. */
export const SP_RAY_CONE = wgslBlock(
  'SP_RAY_CONE',
  [],
  `fn spRayCone(atlas:vec2u,t:vec2u)->f32{
 if(!spFlag(SP_FLAG_IMPORTANCE)){return f32(SP_TRACE);}
 return f32(spRayMip(spRayLevel(spRayWordAt(vec2i(atlas*SP_TRACE+t))),SP_TRACE));
}`,
)

/** The ray a thread of a list stands for (`spListedRays`). */
const SP_LISTED = wgslBlock(
  'SP_LISTED',
  [],
  'struct SpListed{ok:bool,at:vec2u,atlas:vec2u,probe:SpProbe,}',
)

/**
 * A LIST OF RAYS as a stage is dispatched over it, a `list` (the rays the screen left, `sceneRays`, at `binding` of group 0; the scene stage's, the meshes' stage's before it
 * reads the first compaction's, `meshRays`, `TRACE_MESH_LIST`): the function of its name (`spListed` for the rays the screen left) is the ray a thread stands for, its texel (the entry), its probe's atlas coordinate and
 * record, `ok` false for a thread past the list or whose probe stands on no lit surface. A program that names it declares the probes' records (`spProbeRecords`) and `SP_TRACE`.
 */
export const spListedRays = (
  binding: number,
  list = { name: 'sceneRays', group: 0, fn: 'spListed' },
) =>
  wgslBlock(
    `spListedRays(${binding}, ${list.name}, ${list.group}, ${list.fn})`,
    [
      listWgsl({ name: list.name, group: list.group, binding, entry: 'u32', append: false }),
      FLAT_INDEX_WGSL,
      WORKGROUP_THREADS_WGSL,
      SP_LISTED,
    ],
    `fn ${list.fn}(id:vec3u,groups:vec3u)->SpListed{
 var out=SpListed(false,vec2u(0u),vec2u(0u),SpProbe(vec3f(0.0),0.0,vec3f(0.0),0.0,false,false));
 let rank=flatIndex(id,groups,WORKGROUP_THREADS);
 if(rank>=${list.name}.count){return out;}
 let entry=${list.name}.entries[rank];
 out.at=vec2u(entry&0xffffu,entry>>16u);
 out.atlas=out.at/SP_TRACE;
 out.probe=spReadProbe(out.atlas);
 out.ok=out.probe.depth>0.0;
 return out;
}`,
  )
