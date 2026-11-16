import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
import type { Material } from '../../../../sdk-core/src/world/material/material.ts'
import type { MaterialGraph } from '../../../../sdk-core/src/world/material/graph/api.ts'
import { graphError } from '../../../../sdk-core/src/world/material/graph/valueType.ts'
import type { CompiledGraph } from '../../materials/graph/compile.ts'
import { compileHeld, compilerAbsent } from '../../materials/graph/graphCompiler.ts'
import { compileKept, isRefusal, type GraphRefusal } from '../../materials/graph/kept.ts'
import { GRAPH_CONTEXT, outputCall } from '../../materials/graph/programText.ts'
import { FULLSCREEN_VERTEX } from '../../gpu/shader/fullscreenTriangle.ts'
import { SHADOW_COLOR_SAMPLE_WGSL } from '../../materials/virtual/wgsl.ts'
import { POST_BINDINGS as B, POST_GIVEN } from './postLayout.ts'
import { POST_MATERIAL_ENTRY, POST_SCENE_WGSL } from './postWgsl.ts'

/** A post-process material compiled: the text of its program and the layout of the values its graph reads — what it reads with them, the clocks among them (`timeReadOf`). */
export interface PostProgram {
  readonly wgsl: string
  /** The graph, none for a material with no graph (it gives its plain colour and opacity). */
  readonly graph: CompiledGraph | undefined
  /** The bytes of the material's uniform (`POST_GIVEN`, then the graph's values). */
  readonly bytes: number
}

/** What the fragment stage computes for a pixel, from the material's colour and opacity: the graph's outputs, or the plain ones. */
function bodyOf(graph: CompiledGraph | undefined) {
  if (!graph) return 'let raw=given.plain.rgb;\n let opacity=given.plain.a;'
  const outputs = { functions: graph.functions }
  return `let raw=${outputCall(outputs, 'emissive', 'given.values')};\n let opacity=${outputCall(outputs, 'opacity', 'given.values')};`
}

/** The module of a post-process material: the frame's scene reads and the fragment stage, which
 *  draws the pixel the material gives where its stencil test passes (the pixel it replaces where
 *  it does not) and meets it by the blend the material's flags say. The pixel's place is across
 *  the image written (`view.custom.zw` where it is not the image read, `PostViewInput.output`),
 *  the pixel it replaces the one of the image read at that place. */
function moduleOf(graph: CompiledGraph | undefined) {
  const values = graph ? `,values:${graph.values}` : ''
  const text = `struct PpGiven{head:vec4f,plain:vec4f,flags:vec4u${values},}
@group(0) @binding(${B.given}) var<uniform> given:PpGiven;
@fragment fn ${POST_MATERIAL_ENTRY}(@builtin(position) at:vec4f)->@location(0) vec4f{
 let uv=at.xy/select(view.image.xy,view.custom.zw,view.custom.z>0.0);
 let before=textureLoad(ppInput,vec2i(ppUv(uv,view.image)*view.image.zw),0);
 if(given.flags.y!=0u){
  let held=textureLoad(ppCustomStencil,vec2i(ppUv(uv,ppCustomArea())*view.custom.xy),0).g;
  if(!ppStencilPasses(held,given.flags.z,given.flags.w)){return before;}
 }
 var ctx:MgContext;
 ctx.uvs=array<vec2f,8>(uv,uv,uv,uv,uv,uv,uv,uv);
 ctx.vertexColor=vec4f(1.0);
 ctx.time=given.head.x;
 ctx.realTime=given.head.y;
 ${bodyOf(graph)}
 let finite=select(vec3f(0.0),raw,raw==raw);
 let lit=finite*view.head.x;
 switch given.flags.x {
  case 0u:{return vec4f(lit,opacity);}
  case 1u:{return vec4f(lit*opacity+before.rgb*(1.0-opacity),before.a);}
  case 2u:{return vec4f(lit+before.rgb,before.a);}
  case 3u:{return vec4f(finite*before.rgb,before.a);}
  case 4u:{return vec4f(lit+before.rgb*(1.0-opacity),opacity+before.a*(1.0-opacity));}
  case 5u:{return vec4f(before.rgb*(1.0-opacity),before.a*(1.0-opacity));}
  default:{return vec4f(lit,before.a);}
 }
}`
  return wgslProgram(text, [
    GRAPH_CONTEXT,
    POST_SCENE_WGSL,
    FULLSCREEN_VERTEX,
    ...(graph ? [graph.wgsl] : []),
  ])
}

/** The program of a material with no graph: one for all of them. */
const PLAIN: PostProgram = {
  wgsl: moduleOf(undefined),
  graph: undefined,
  bytes: POST_GIVEN.words * 4,
}

/** The program of `graph`, refused (naming the node or the read) where a pass of the image cannot evaluate it: a graph that reads a
 *  texture needs the material atlas, which this pass does not bind. */
function programOfGraph(graph: MaterialGraph): PostProgram {
  const compiled = compileHeld(graph, {
    sample: SHADOW_COLOR_SAMPLE_WGSL,
    derivatives: 'screen',
    vertexColor: true,
  })
  if (compiled.uses.textures || compiled.uses.sparseVolumes)
    throw graphError('a post-process material does not read a texture')
  const wgsl = moduleOf(compiled)
  return {
    wgsl,
    graph: compiled,
    bytes: POST_GIVEN.words * 4 + compiled.slots.bytes,
  }
}

/** @internal The program of `material`, kept while its graph keeps its shape; none for a material that is not drawable (a refusal, named with the
 *  others by `takeGraphRefusals`). */
export function postProgramOf(material: Material): PostProgram | GraphRefusal {
  const graph = material.graph as MaterialGraph | undefined
  return graph ? compileKept(graph, 'postProcess', () => programOfGraph(graph)) : PLAIN
}

/** The program of `material` where it is drawable, else none: none either while the material graph's
 *  compiler its graph is compiled by is on its way (`compilerAbsent`), the material left out until it
 *  arrived, as until its pipeline lands. */
export function usablePostProgram(material: Material) {
  if (material.graph && compilerAbsent()) return undefined
  const made = postProgramOf(material)
  return isRefusal(made) ? undefined : made
}
