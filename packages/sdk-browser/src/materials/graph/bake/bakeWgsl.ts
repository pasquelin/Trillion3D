import { wgslBlock, wgslFn, wgslStruct } from '../../../../../math/src/wgsl/decl.ts'
import { wgslF32 } from '../../../../../math/src/wgsl/number.ts'
import { MAX_UV_SETS } from '../../../../../sdk-core/src/page/format.ts'
import {
  GRAPH_OUTPUTS,
  type GraphOutput,
} from '../../../../../sdk-core/src/world/material/graph/outputs.ts'
import { NOISE_WGSL, VECTOR_NOISE_WGSL } from '../noiseWgsl.ts'
import { GRAPH_CONTEXT, NEIGHBOURS_WGSL, sampleLevelWgsl } from '../programText.ts'
import { GRAPH_INSTANCE_WGSL } from '../instanceWgsl.ts'

/**
 * WHAT THE HLOD BAKE READS A GRAPH THROUGH, written once here and printed whole into the compiler's
 * bake (`hlod/flatten/bake/gpu/graph_context.wgsl`, `scripts/build/shared-rules/bakeGraph.ts`): a
 * graph is compiled for the bake as the runtime compiles it (`compileGraph`), its texture reads and
 * its context given by these declarations, so the bake evaluates the very functions a page draws
 * the graph with — one evaluator, never a second interpretation. Unreal's material baking does the
 * same: the material's own shader rendered into a target in the mesh's texture space
 * (`MaterialBakingModule.cpp`, `ExportMaterialProxy.h`).
 *
 * The bake gives each point of a surface as a `BakePoint` — its first two texture sets, its place
 * in the world, its vertex normal and its vertex colour — and reads the outputs as a `BakeShade`,
 * each the output's fallback where the graph does not wire it (`bakeDefault`). What depends on the
 * view or the time is frozen, as Unreal's material baking freezes it: the time at zero (the bake's
 * view family has a zero game time), the camera at the world's origin (`MaterialRenderItem.cpp`'s
 * `ViewOrigin`, zero) and the view direction the vertex normal
 * (`FExportMaterialCompiler::CameraVector` returns the vertex normal) — the context's
 * `viewForward` the normal turned back, which the camera vector reads first —, the pixel normal the
 * vertex normal (`PixelNormalWS`), the object's position the world's origin, what a copy of a
 * model's instances carries none — a random number of 0 and no fade (`GRAPH_INSTANCE_WGSL` at its
 * zeros), as Unreal's bake renders a mesh that is no instance. The bake's own WGSL
 * supplies three functions these call: `graph_texture` and
 * `graph_texture_size`, a texture slot of the graph read over a footprint and its finest level's
 * size, and `bake_word`, a record of the graph's values.
 */

/** The outputs a bake reads, in the order of `BakeShade`'s fields. */
export const BAKED_OUTPUTS = [
  'baseColor',
  'metallic',
  'specular',
  'roughness',
  'emissive',
  'opacity',
  'opacityMask',
  'normal',
  'ambientOcclusion',
] as const satisfies readonly GraphOutput[]

/** The WGSL type of a baked output. */
const typeOf = (name: (typeof BAKED_OUTPUTS)[number]) =>
  GRAPH_OUTPUTS[name].type === 'f1' ? 'f32' : 'vec3f'

/** A baked output's fallback as a WGSL literal. */
const fallbackOf = (name: (typeof BAKED_OUTPUTS)[number]) => {
  const values = GRAPH_OUTPUTS[name].fallback.map(wgslF32)
  return values.length === 1 ? values[0] : `vec3f(${values.join(',')})`
}

/** A point of a surface as the bake gives it. */
const BAKE_POINT = wgslStruct(
  'BakePoint',
  [],
  'struct BakePoint{uv0:vec2f,uv1:vec2f,world:vec3f,normal:vec3f,colour:vec4f,}',
)

/** The outputs of a graph at a point, as the bake reads them. */
const BAKE_SHADE = wgslStruct(
  'BakeShade',
  [],
  `struct BakeShade{${BAKED_OUTPUTS.map((name) => `${name}:${typeOf(name)},`).join('')}}`,
)

/** Every output at its fallback: what a graph that wires none of them gives. */
const BAKE_DEFAULT = wgslFn(
  'bakeDefault',
  [BAKE_SHADE],
  `fn bakeDefault()->BakeShade{return BakeShade(${BAKED_OUTPUTS.map(fallbackOf).join(',')});}`,
)

/** The context of a point: its texture sets — the first, and the second standing for every set past
 *  it —, its place, its normals and its colour, the view and the time frozen: the camera at the
 *  origin, looking along the normal turned back, so the camera vector is the normal. */
const BAKE_CONTEXT = wgslFn(
  'bakeContext',
  [GRAPH_CONTEXT, BAKE_POINT],
  `fn bakeContext(p:BakePoint)->MgContext{
 var c:MgContext;
 c.uvs[0]=p.uv0;
 for(var i=1u;i<${MAX_UV_SETS}u;i++){c.uvs[i]=p.uv1;}
 c.world=p.world;
 c.eye=vec3f(0.0);
 c.origin=vec3f(0.0);
 c.vertexNormal=p.normal;
 c.pixelNormal=p.normal;
 c.vertexColor=p.colour;
 c.viewForward=-p.normal;
 c.time=0.0;
 c.realTime=0.0;
 return c;
}`,
)

/** The colour read a graph compiled for the bake calls (`CompileOptions.sample`): a slot of its
 *  textures, read by the bake over the footprint given. */
export const BAKE_SAMPLE_WGSL = wgslBlock(
  'BAKE_SAMPLE_WGSL',
  [],
  `struct BakeSlot{size:vec2f,}
fn colorSlot(slot:u32)->BakeSlot{return BakeSlot(graph_texture_size(slot));}
fn colorSample(slot:u32,uv:vec2f,dx:vec2f,dy:vec2f,sampled:bool)->vec4f{return graph_texture(slot,uv,dx,dy);}`,
)

/** Every declaration a graph compiled for the bake reads beside its own block, written once in the
 *  bake's program: the context, what a copy carries (none), the neighbours a footprint is found at,
 *  the colour read, the read of a level, the noise and the vector noise, and the point, the outputs
 *  and the context the bake gives. */
export const BAKE_PRELUDE = [
  GRAPH_CONTEXT,
  GRAPH_INSTANCE_WGSL,
  NEIGHBOURS_WGSL,
  BAKE_SAMPLE_WGSL,
  sampleLevelWgsl(BAKE_SAMPLE_WGSL),
  NOISE_WGSL,
  VECTOR_NOISE_WGSL,
  BAKE_POINT,
  BAKE_SHADE,
  BAKE_DEFAULT,
  BAKE_CONTEXT,
] as const
