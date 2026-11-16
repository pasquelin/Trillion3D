import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
import { wgslF32 } from '../../../../math/src/wgsl/number.ts'
import type { Texture } from '../../../../sdk-core/src/world/texture/texture.ts'
import type { Material } from '../../../../sdk-core/src/world/material/material.ts'
import type { MaterialGraph } from '../../../../sdk-core/src/world/material/graph/api.ts'
import type { CompiledGraph } from '../../materials/graph/compile.ts'
import { compileHeld, compilerAbsent } from '../../materials/graph/graphCompiler.ts'
import { timeReadOf, type GraphClocks } from '../../materials/graph/clocks.ts'
import { fallbackOf } from '../../materials/graph/programText.ts'
import { compileKept, isRefusal, type GraphRefusal } from '../../materials/graph/kept.ts'
import { FULLSCREEN_VERTEX } from '../../gpu/shader/fullscreenTriangle.ts'
import { SHADOW_COLOR_SAMPLE_WGSL, tileDeclarations } from '../../materials/virtual/wgsl.ts'
import { MAP_BINDINGS, MAP_SAMPLER_BINDING } from './mapBindings.ts'
import { packSlotColour, type AtlasFormat } from './renderWgsl.ts'
import type { Derivatives } from '../../materials/graph/state.ts'

/** The bytes before a graph's values in a slot's parameters: the world's time in seconds and the
 *  wall clock's (`GraphClocks`), and padding. */
const HEAD_BYTES = 16

/** A material's graph compiled for the atlas: what its program is made of and how its parameters
 *  are written. */
export interface GraphSlot {
  readonly compiled: CompiledGraph
  /** The bytes of a slot's parameters. */
  readonly bytes: number
  /** The clocks the graph reads (`timeReadOf`), 0 for none: its slot is drawn again at each image,
   *  and asks one where a clock moved (`clockMoves`). */
  readonly animated: number
  /** Whether the graph reads a texture: its program binds the colour atlas. */
  readonly textured: boolean
}

/** The slot `graph` compiles to with the footprints `derivatives` give (`compiledSlotOf`). */
function compileSlot(graph: MaterialGraph, derivatives: Derivatives): GraphSlot {
  const compiled = compileHeld(graph, { sample: SHADOW_COLOR_SAMPLE_WGSL, derivatives })
  return {
    compiled,
    bytes: HEAD_BYTES + compiled.slots.bytes,
    animated: timeReadOf(compiled.uses),
    textured: compiled.uses.textures,
  }
}

/** The compiles of the atlas's slots and of the pass apart from it: one function each, handed the
 *  graph (`compileKept`), so an ask at each image makes no closure. */
const compileAtlasSlot = (graph: MaterialGraph) => compileSlot(graph, 'screen')
const compileStandaloneSlot = (graph: MaterialGraph) => compileSlot(graph, 'neighbours')

/** The graph of `material` compiled under the name `key` by `make`, once for each shape of the graph (a light function has no
 *  world position, so the compile refuses a node that reads one); none for a material with no graph; a refusal, naming the
 *  node, for a graph that does not compile — named by the frame that asks it (`nameRefusal`, `frame.ts`), not with the
 *  surfaces'. */
function compiledSlotOf(
  material: Material,
  key: string,
  make: (graph: MaterialGraph) => GraphSlot,
): GraphSlot | GraphRefusal | undefined {
  const graph = material.graph as MaterialGraph | undefined
  if (!graph) return undefined
  return compileKept(graph, key, make, false)
}

/** The graph of `material`, compiled for the atlas: a fragment program, whose texture reads take the screen's derivatives. */
export const graphSlotOf = (material: Material) =>
  compiledSlotOf(material, 'atlas', compileAtlasSlot)

/** The graph of `material`, compiled for the pass that evaluates it at a point apart from the atlas (`standaloneMaskWgsl.ts`):
 *  a compute program, whose texture reads find their footprint at the points beside (`mgNeighbour`). */
const graphStandaloneOf = (material: Material) =>
  compiledSlotOf(material, 'standalone', compileStandaloneSlot)

/** A compiled slot, none where there is no graph or it is refused. */
const usable = (slot: GraphSlot | GraphRefusal | undefined) =>
  slot && !isRefusal(slot) ? slot : undefined

/** Whether `material`'s graph waits for the material graph's compiler, absent (`compilerAbsent`):
 *  none of its slots is compiled (`compileKept`), nor drawn, until it arrived — what tells a slot
 *  drawn later from one drawn from its parameters. */
export const graphWaits = (material: Material) => !!material.graph && compilerAbsent()

/** The compiled slot of `material`, none where it has no graph, its graph is refused or waits for
 *  the compiler (`compileKept`). */
export const usableGraphSlot = (material: Material) => usable(graphSlotOf(material))

/** The compiled slot of `material` for the pass apart from the atlas, none where it has no graph,
 *  its graph is refused or waits for the compiler (`compileKept`). */
export const usableGraphStandalone = (material: Material) => usable(graphStandaloneOf(material))

const NO_TEXTURES: readonly Texture[] = []

/** The list of a material's emissive map alone, one a map: made once, read at every image. */
const mapAlone = new WeakMap<Texture, readonly Texture[]>()

/** The list each material's graph reads its textures into (`lightFunctionTextures`): one a
 *  material, refilled at every image. */
const graphTextures = new WeakMap<Material, Texture[]>()

/** The textures a material's slot reads: those of its graph, else its emissive map. The list is
 *  the material's own, refilled at each call: read before the next call for the same material. */
export function lightFunctionTextures(material: Material): readonly Texture[] {
  const slot = usableGraphSlot(material)
  if (slot) {
    let held = graphTextures.get(material)
    if (!held) graphTextures.set(material, (held = []))
    return slot.compiled.slots.current(material.graph as MaterialGraph, held)
  }
  const map = material.emissiveMap as Texture | null | undefined
  if (!map) return NO_TEXTURES
  let alone = mapAlone.get(map)
  if (!alone) mapAlone.set(map, (alone = [map]))
  return alone
}

/**
 * The program that draws one slot of the atlas from a graph: the graph's emission (`mgEmissive`,
 * black where the graph wires none) at each texel of the slot of `slot` texels a side, its
 * coordinate from 0 at the slot's first to 1 at its last in every texture coordinate set. The
 * result is kept as `lightFunctionRenderWgsl` keeps it.
 */
export function graphSlotWgsl(slot: number, format: AtlasFormat, g: GraphSlot) {
  const emission = g.compiled.functions.emissive
  const colour = emission ? `${emission}(ctx,given.values)` : fallbackOf('emissive').code
  const text = `struct Given{head:vec4f,values:MgValues,}
@group(0) @binding(0) var<uniform> given:Given;
${g.textured ? `${tileDeclarations(MAP_BINDINGS, 'color')}\n@group(0) @binding(${MAP_SAMPLER_BINDING}) var mapsSampler:sampler;` : ''}
@fragment fn slotTexel(@builtin(position) at:vec4f)->@location(0) vec4u{
 let size=${wgslF32(slot)};
 let corner=floor(at.xy/size)*size;
 let uv=(at.xy-corner-vec2f(0.5))/(size-1.0);
 var ctx:MgContext;
 ctx.uvs=array<vec2f,8>(uv,uv,uv,uv,uv,uv,uv,uv);
 ctx.time=given.head.x;
 ctx.realTime=given.head.y;
 let graph_colour=${colour};
 ${packSlotColour(format, 'graph_colour')}
}`
  return wgslProgram(text, [g.compiled.wgsl, FULLSCREEN_VERTEX])
}

/** The clocks' view over each buffer a slot's parameters are written into: its writer's, held for its life. */
const heads = new WeakMap<ArrayBuffer, Float32Array<ArrayBuffer>>()

/** Writes a slot's parameters into `out` at `offset`:the world's time and the wall clock's, then
 *  the graph's values, each texture at the slot `slotOf` gives it. False while a texture has none. */
export function writeGraphSlot(
  g: GraphSlot,
  material: Material,
  out: ArrayBuffer,
  clocks: GraphClocks,
  slotOf: (texture: Texture) => number | undefined,
) {
  let head = heads.get(out)
  if (!head) heads.set(out, (head = new Float32Array(out, 0, 2)))
  head[0] = clocks.time
  head[1] = clocks.realTime
  return g.compiled.slots.fill(material.graph as MaterialGraph, out, HEAD_BYTES, slotOf)
}
