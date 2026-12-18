import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import type { CallGraph } from '../../../../../sdk-core/src/world/material/graph/calls.ts'
import type { Pin } from '../../../../../sdk-core/src/world/material/graph/graph.ts'
import { outputMasks } from '../../../../../sdk-core/src/world/material/graph/nodeSpecs.ts'
import { flattenNodes } from '../../../../../sdk-core/src/world/material/graph/flatten.ts'
import { graphError } from '../../../../../sdk-core/src/world/material/graph/valueType.ts'
import type { Texture } from '../../../../../sdk-core/src/world/texture/texture.ts'
import type { MaterialGraph } from '../../../../../sdk-core/src/world/material/graph/api.ts'
import { compileGraph, type CompiledGraph } from '../compile.ts'
import { placedError } from '../compileOnce.ts'

/** The most textures a preview reads: one binding each, and one sampler each, under the sixteen of
 *  each a stage is guaranteed. */
export const PREVIEW_TEXTURES = 8

/** The bindings of a preview's program: the pixels written, the frame, the values, then the
 *  textures and their samplers. */
export const PREVIEW_BINDING = {
  out: 0,
  frame: 1,
  values: 2,
  texture: 3,
  sampler: 3 + PREVIEW_TEXTURES,
} as const

const ranks = Array.from({ length: PREVIEW_TEXTURES }, (_, at) => at)
const switched = (read: (at: number) => string, otherwise: string) =>
  `switch slot{${ranks.map((at) => `case ${at}u:{return ${read(at)};}`).join('')}default:{return ${otherwise};}}`

/** The colour read of a preview (`colorSample`, `colorSlot`): the texture of its rank, bound alone
 *  with its sampler and its mips, read at the footprint given. */
const PREVIEW_SAMPLE_WGSL = wgslBlock(
  'PREVIEW_SAMPLE_WGSL',
  [],
  `struct PreviewSlot{size:vec2f,}
${ranks
  .map(
    (at) =>
      `@group(0)@binding(${PREVIEW_BINDING.texture + at}) var previewTexture${at}:texture_2d<f32>;
@group(0)@binding(${PREVIEW_BINDING.sampler + at}) var previewSampler${at}:sampler;`,
  )
  .join('\n')}
fn colorSlot(slot:u32)->PreviewSlot{${switched((at) => `PreviewSlot(vec2f(textureDimensions(previewTexture${at})))`, 'PreviewSlot(vec2f(1.0))')}}
fn colorSample(slot:u32,uv:vec2f,dx:vec2f,dy:vec2f,sampled:bool)->vec4f{${switched((at) => `textureSampleGrad(previewTexture${at},previewSampler${at},uv,dx,dy)`, 'vec4f(0.0)')}}`,
)

/** The program's own text: the point of each pixel, a unit square facing the camera, and the
 *  node's value there written as a colour. */
const previewMain = (
  emissive: string,
  values: string,
) => `struct PreviewFrame{size:vec2u,time:f32,realTime:f32,}
@group(0)@binding(${PREVIEW_BINDING.out}) var<storage,read_write> previewOut:array<vec4f>;
@group(0)@binding(${PREVIEW_BINDING.frame}) var<uniform> previewFrame:PreviewFrame;
@group(0)@binding(${PREVIEW_BINDING.values}) var<storage,read> previewValues:${values};
fn previewContext(p:vec2f)->MgContext{
 let uv=p/vec2f(previewFrame.size);
 var c:MgContext;
 for(var i=0u;i<8u;i++){c.uvs[i]=uv;}
 c.world=vec3f(uv.x,1.0-uv.y,0.0);
 c.eye=vec3f(0.5,0.5,1.0);
 c.vertexNormal=vec3f(0.0,0.0,1.0);
 c.pixelNormal=vec3f(0.0,0.0,1.0);
 c.vertexColor=vec4f(1.0);
 c.viewFocal=f32(previewFrame.size.y);
 c.time=previewFrame.time;
 c.realTime=previewFrame.realTime;
 return c;
}
fn previewPixel(id:vec2u)->vec4f{
 let p=vec2f(id)+0.5;
 mgNeighbour[0]=previewContext(p+vec2f(1.0,0.0));
 mgNeighbour[1]=previewContext(p+vec2f(0.0,1.0));
 return vec4f(${emissive}(previewContext(p),previewValues),1.0);
}
@compute @workgroup_size(8,8) fn previewMain(@builtin(global_invocation_id) id:vec3u){
 if(id.x>=previewFrame.size.x||id.y>=previewFrame.size.y){return;}
 previewOut[id.y*previewFrame.size.x+id.x]=previewPixel(id.xy);
}`

/** A preview's program: its text, the textures it binds by rank, and its values' bytes. */
export interface PreviewProgram {
  readonly code: string
  readonly textures: readonly Texture[]
  readonly values: ArrayBuffer
  readonly compiled: CompiledGraph
}

/** Whether the value of `node` is a texture object: previewed as the texture read at the pixel. */
const isTextureObject = ({ kind, props }: MaterialGraph['nodes'][number]) =>
  kind === 'textureObject' ||
  kind === 'textureParameter' ||
  (kind === 'functionInput' && props.type === 'texture')

/** Refuses a wire that names no output of `graph`. */
function assertPin(graph: CallGraph, pin: Pin) {
  const node = graph.nodes[pin?.node]
  if (!node || !Number.isInteger(pin.output) || pin.output < 0)
    throw graphError('a preview names a node of the graph', { pin })
  if (pin.output >= outputMasks(node.kind, node.props).length)
    throw graphError('a preview names an output the node has', { pin })
}

/** The texts made, by compiled program: a preview asked again writes none. */
const texts = new WeakMap<CompiledGraph, string>()

/**
 * THE PROGRAM OF A NODE'S PREVIEW: the node `pin` names of `graph` — a graph, or a material
 * part, whose inputs read their previews —, its calls flattened, wired into the emission of an
 * unlit surface and compiled as any graph (`compileGraph`: one compile a node and shape), evaluated
 * at each pixel of a unit square: its texture coordinates the pixel's place (u right, v down), its
 * world position (u, 1 − v, 0) facing the camera at (0.5, 0.5, 1), its normal +z, its vertex colour
 * white, the time given. A texture object is shown read; a value of one to four numbers as a
 * colour, a scalar grey, a pair red and green. The values are `graph`'s own (`Slots.fill`); a
 * texture is the texture of its rank. A sparse volume, a scene texture or more than
 * `PREVIEW_TEXTURES` textures have no preview (`INVALID_MATERIAL`).
 */
export function previewProgram(graph: CallGraph, pin: Pin): PreviewProgram {
  assertPin(graph, pin)
  const { graph: flat, origin, map } = flattenNodes(graph, 'surface')
  let shown = map(pin)
  if (isTextureObject(flat.nodes[shown.node])) {
    shown = flat.textureSample(undefined, { texture: shown })
    origin[shown.node] = pin.node
  }
  flat.output('emissive', shown)
  let compiled: CompiledGraph
  try {
    compiled = compileGraph(flat, {
      sample: PREVIEW_SAMPLE_WGSL,
      derivatives: 'neighbours',
      lit: false,
      vertexColor: true,
    })
  } catch (error) {
    throw placedError(error, origin)
  }
  if (compiled.uses.sparseVolumes) throw graphError('a preview reads no sparse volume')
  const valued = graph as MaterialGraph
  const textures = compiled.slots.current(valued)
  if (textures.length > PREVIEW_TEXTURES)
    throw graphError(`a preview reads at most ${PREVIEW_TEXTURES} textures`)
  const values = new ArrayBuffer(compiled.slots.bytes)
  compiled.slots.fill(valued, values, 0, (texture) => textures.indexOf(texture))
  let code = texts.get(compiled)
  if (!code) {
    const main = previewMain(compiled.functions.emissive!, compiled.values)
    texts.set(compiled, (code = wgslProgram(main, [compiled.wgsl])))
  }
  return { code, textures, values, compiled }
}
