import { wgslModule } from '../../../../../math/src/wgsl/assemble.ts'
import {
  GRAPH_WRAPS,
  type GraphBakeWire,
  type GraphMaterial,
  type GraphTextureFile,
  type GraphTextureWire,
  type GraphVariantWire,
} from '../../../../../sdk-core/src/contracts/graphBakeAbi.ts'
import { AFFINE } from '../../../../../sdk-core/src/texture/contract.ts'
import { MaterialGraph } from '../../../../../sdk-core/src/world/material/graph/api.ts'
import type { GraphData, Pin } from '../../../../../sdk-core/src/world/material/graph/graph.ts'
import type {
  GraphBlend,
  GraphOutput,
} from '../../../../../sdk-core/src/world/material/graph/outputs.ts'
import {
  CLOSURE_OUTPUTS,
  type ClosureOutput,
} from '../../../../../sdk-core/src/world/material/graph/closures.ts'
import { graphError } from '../../../../../sdk-core/src/world/material/graph/valueType.ts'
import { Texture } from '../../../../../sdk-core/src/world/texture/texture.ts'
import { compileGraph, type CompiledGraph } from '../compile.ts'
import { isGraphError } from '../graphCheck.ts'
import { blendFieldOf } from '../closureBlend.ts'
import { heldOutputs, outputCall, type OutputCall } from '../outputsOf.ts'
import { fallbackOf } from '../program.ts'
import { BAKED_OUTPUTS, BAKE_PRELUDE, BAKE_SAMPLE_WGSL } from './bakeWgsl.ts'
import { frozenNodes } from './frozen.ts'

/** The kinds of node that hold a texture of their own. */
const TEXTURE_KINDS = new Set(['textureObject', 'textureParameter', 'textureSample'])

/** The outputs the bake reads, as a set. */
const BAKED = new Set<string>(BAKED_OUTPUTS)

/** The prelude's text: what every graph's block of a bake stands on (`ownText`). */
const PRELUDE_TEXT = wgslModule(...BAKE_PRELUDE)

/** The wires of `attributes`, a slab's, to the outputs the bake reads alone. */
function bakedAttributes(attributes: Partial<Record<ClosureOutput, Pin>>) {
  const baked: Partial<Record<ClosureOutput, Pin>> = {}
  for (const [name, pin] of Object.entries(attributes) as [ClosureOutput, Pin][])
    if (BAKED.has(name)) baked[name] = pin
  return baked
}

/** A copy of the graph `given` holds wired to the outputs the bake reads alone (`BAKED_OUTPUTS`),
 *  on the graph and on each slab of its closure tree — what its compile, its values, its texture
 *  slots, what it uses and the nodes it freezes then hold: an offset of its vertices, a slab's
 *  anisotropy, tangent, coat, cloth or subsurface colour read nothing of the bake, the one closure
 *  its tree folds into blending none of them (`closureBlend.ts`), as Unreal's fully simplified
 *  material keeps none of them —, every texture node holding a texture: its own, or a new one,
 *  which a saved graph's nodes hold none of. */
function bakedGraph(given: MaterialGraph | GraphData): MaterialGraph {
  const graph = given instanceof MaterialGraph ? given.clone() : MaterialGraph.fromJSON(given)
  if (graph.domain !== 'surface') throw graphError(`a ${graph.domain} graph draws no surface`)
  for (const name of Object.keys(graph.outputs) as GraphOutput[])
    if (!BAKED.has(name)) delete graph.outputs[name]
  for (const [rank, node] of graph.closureNodes.entries())
    if (node.kind === 'slab')
      graph.closureNodes[rank] = { ...node, attributes: bakedAttributes(node.attributes) }
  // The program is another: signed again (`signature`).
  graph.shape++
  for (const node of graph.nodes)
    if (TEXTURE_KINDS.has(node.kind) && !graph.textures.has(node.id))
      graph.textures.set(node.id, new Texture())
  return graph
}

/** The block of `compiled` alone: the graph refused where it stands on a declaration the bake's
 *  prelude does not hold, which two graphs of one bake would both declare. */
function ownText(compiled: CompiledGraph) {
  const own = compiled.wgsl.text
  if (wgslModule(...BAKE_PRELUDE, compiled.wgsl) !== `${PRELUDE_TEXT}\n${own}`)
    throw graphError('a graph compiled for the bake reads a declaration its prelude does not hold')
  return own
}

/** The call of each output `compiled` gives the bake, and the line that computes what they read
 *  first: the graph's own functions; for a graph of closures — compiled into one closure, as
 *  Unreal bakes Substrate's fully simplified material (`variantOf`) — that closure's, as the
 *  runtime reads its first closure (`shadeClosuresWgsl.ts`'s `closureCall`): where it is blended
 *  from several slabs, the fields its blend computes once (`blendFieldOf`), its other outputs its
 *  first slab's, the outputs no closure carries (the opacity, the mask) the graph's. */
function bakedCall(compiled: CompiledGraph): { blend: string; call: OutputCall } {
  const graphCall = outputCall(compiled, 'c,g')
  const closures = compiled.closures
  if (!closures) return { blend: '', call: graphCall }
  const [closure] = closures.flat.closures
  const slab = closures.slabs.get(closure.members[0].slab) ?? {}
  const blended = closure.members.length > 1
  const blend = blended ? `\n let mgBlend=${closures.blends.get(closure.root)}(c,g);` : ''
  const call: OutputCall = (name) => {
    const field = blended ? blendFieldOf(name) : undefined
    if (field) return `mgBlend.${field}`
    if (!(CLOSURE_OUTPUTS as readonly string[]).includes(name)) return graphCall(name)
    const fn = slab[name as ClosureOutput]
    return fn ? `${fn}(c,g)` : fallbackOf(name).code
  }
  return { blend, call }
}

/** The functions the bake calls at a point: `entry`, the values read from the bake's records from
 *  `at` on, the neighbours a footprint is found at, then each output as the runtime's passes hold
 *  it (`heldOutputs`: the colours, the opacity and the scalars saturated, the emission not below
 *  zero), its fallback where the graph does not wire it, the mask and the normal as they are; and
 *  the same name ending in `_mask`, the mask alone, which the bake's cut-out test reads as the
 *  engine's rasters evaluate it apart (`maskProgram.ts`). */
function entryText(compiled: CompiledGraph, entry: string) {
  const vectors = Math.max(compiled.slots.vectors.length, 1)
  const { blend, call } = bakedCall(compiled)
  const held = heldOutputs(compiled, call)
  const shade: Record<(typeof BAKED_OUTPUTS)[number], string> = {
    baseColor: held.rgb,
    metallic: held.metallic,
    specular: held.specular,
    roughness: held.roughness,
    emissive: held.emissive,
    opacity: held.opacity,
    opacityMask: call('opacityMask'),
    normal: call('normal'),
    ambientOcclusion: held.occlusion,
  }
  const head = (name: string, type: string) =>
    `fn ${name}(here:BakePoint,right:BakePoint,below:BakePoint,at:u32)->${type}{
 var g:${compiled.values};
 for(var i=0u;i<${vectors}u;i++){g.v[i]=bitcast<vec4f>(bake_word(at+i));}
 for(var i=0u;i<${compiled.slots.textureRows}u;i++){g.t[i]=bake_word(at+${vectors}u+i);}
 mgNeighbour[0]=bakeContext(right);
 mgNeighbour[1]=bakeContext(below);
 let c=bakeContext(here);`
  return `${head(entry, 'BakeShade')}${blend}
 return BakeShade(${BAKED_OUTPUTS.map((name) => shade[name]).join(',')});
}
${head(`${entry}_mask`, 'f32')}
 return ${shade.opacityMask};
}`
}

/** The node whose texture a slot of `compiled` reads: a parameter's first node of its name, else
 *  the node holding the slot's texture. */
function nodeOfSlot(graph: MaterialGraph, slot: CompiledGraph['slots']['textures'][number]) {
  if (slot.name !== undefined)
    return graph.nodes.find((n) => TEXTURE_KINDS.has(n.kind) && n.props.name === slot.name)?.id
  const read = graph.textures.get(slot.node!)
  for (const [node, texture] of graph.textures) if (texture === read) return node
  return undefined
}

/** The texture a slot reads as the bake reads it: the image `file` names, read as `texture` — the
 *  one the slot's node holds, or its parameter's value — is read, under what `file` names over
 *  its settings: its colour space, its wraps, its rows from the last or not, its UV transform.
 *  Settings the engine does not read — a colour space or a wrap it has not, a flag that is no
 *  boolean, a placement that is no finite number — refuse the graph, naming the node `node`: its
 *  material bakes as its glTF holds it and the job goes on. */
function textureOf(
  texture: Texture,
  file: GraphTextureFile | undefined,
  node: number,
): GraphTextureWire {
  const wraps = GRAPH_WRAPS as readonly unknown[]
  if (typeof file?.image !== 'string' || !file.image)
    throw graphError('a texture node names no image', { node })
  const read = texture.clone()
  const { colorSpace, wrapS, wrapT, flipY, repeat, offset, rotation, repeatFirst } = file
  if (colorSpace !== undefined) read.colorSpace = colorSpace
  if (wrapS !== undefined) read.wrapS = wrapS
  if (wrapT !== undefined) read.wrapT = wrapT
  if (flipY !== undefined) read.flipY = flipY
  if (repeatFirst !== undefined) read.repeatFirst = repeatFirst
  if (rotation !== undefined) read.rotation = rotation
  if (repeat) read.repeat.set(repeat[0], repeat[1])
  if (offset) read.offset.set(offset[0], offset[1])
  if (read.colorSpace !== 'srgb' && read.colorSpace !== 'linear')
    throw graphError(`a texture's colour space is srgb or linear, got ${String(read.colorSpace)}`, {
      node,
    })
  if (!wraps.includes(read.wrapS) || !wraps.includes(read.wrapT))
    throw graphError(`a texture wraps by ${GRAPH_WRAPS.join(', ')}`, { node })
  if (typeof read.flipY !== 'boolean' || typeof read.repeatFirst !== 'boolean')
    throw graphError("a texture's flipY and repeatFirst are booleans", { node })
  // A zero written without its sign: one translation for one placement.
  const transform = AFFINE.map((entry) => read.transform[entry] + 0)
  if (!transform.every(Number.isFinite))
    throw graphError("a texture's repeat, offset and rotation are finite numbers", { node })
  return {
    image: file.image,
    srgb: read.colorSpace === 'srgb',
    wrapS: read.wrapS,
    wrapT: read.wrapT,
    flipY: read.flipY,
    transform,
  }
}

/** The files each texture slot of `compiled` reads, in the order of its slots. */
function texturesOf(
  graph: MaterialGraph,
  compiled: CompiledGraph,
  files: GraphMaterial['textures'],
) {
  const textures = compiled.slots.current(graph)
  return compiled.slots.textures
    .filter((slot) => slot.source === undefined)
    .map((slot, rank) => {
      const node = nodeOfSlot(graph, slot)
      if (node === undefined) throw graphError('a texture of a material function is not baked')
      return textureOf(textures[rank], files?.[node], node)
    })
}

/** Whether the look of a graph needs the mesh wearing it to bake: an output the bake reads reads a
 *  place, a normal, a vertex colour or a texture set past the first — the camera, frozen along the
 *  normal, among them —, which a full-frame square of its texture coordinates does not hold. */
const readsMesh = ({ uses }: CompiledGraph, frozen: readonly { kind: string }[]) =>
  uses.position ||
  uses.normal ||
  uses.colour ||
  (uses.sets & ~1) !== 0 ||
  frozen.some(({ kind }) => kind !== 'time')

/** The words of the values `compiled` reads, its texture slots by their rank. */
function valueWords(graph: MaterialGraph, compiled: CompiledGraph) {
  const bytes = new ArrayBuffer(compiled.slots.bytes)
  const textures = compiled.slots.current(graph)
  compiled.slots.fill(graph, bytes, 0, (texture) => textures.indexOf(texture))
  return [...new Uint32Array(bytes)]
}

/** `graph` compiled for the bake as the runtime compiles it for a surface read under `blend`
 *  (`compileGraph`, `surfaceProgram.ts`'s `programOf`): the transparent pass's compile — its
 *  opacity read — for a blended one, the opaque passes' otherwise, its texture reads and context
 *  those of the bake (`bakeWgsl.ts`), its footprints found at the neighbouring texels, a tree of
 *  closures folded into the one closure a pixel of one closure keeps (`closureLimit`), as Unreal
 *  bakes Substrate's fully simplified material; as the bake reads it (`GraphVariantWire`): its
 *  block and the function the bake calls (`entryText`). */
function variantOf(
  graph: MaterialGraph,
  blend: GraphBlend,
  files: GraphMaterial['textures'],
): GraphVariantWire {
  const compiled = compileGraph(graph, {
    sample: BAKE_SAMPLE_WGSL,
    derivatives: 'neighbours',
    blend,
    translucent: blend === 'blend',
    named: true,
    closureLimit: 1,
  })
  if (compiled.uses.sparseVolumes) throw graphError('a bake reads no sparse volume')
  const frozen = frozenNodes(
    graph,
    BAKED_OUTPUTS.filter((name) => compiled.functions[name]),
  )
  const entry = `bake${compiled.suffix}`
  return {
    code: `${ownText(compiled)}\n${entryText(compiled, entry)}`,
    entry,
    values: valueWords(graph, compiled),
    textures: texturesOf(graph, compiled, files),
    mesh: readsMesh(compiled, frozen),
    frozen,
  }
}

/**
 * A GRAPH AS THE HLOD BAKE READS IT (`GraphBakeWire`): `material`'s graph, its outputs the bake
 * reads alone, compiled as the runtime compiles it for each pass that may draw a surface wearing it
 * (`variantOf`) — the opaque passes', masked where it wires a mask (`surfaceProgram.ts`'s
 * `blendOf`), and the transparent pass's for a blended surface —: each one's block and the
 * function the bake calls (`entryText`), with its values' words, the file each texture slot reads
 * and the nodes the bake freezes (`frozenNodes`), beside the material's own clip value where it
 * names one (`opacityMaskClipValue`), which its mask is cut at as the runtime cuts it
 * (`maskClipValue`). The compiler picks the one the surface's glTF material says the runtime draws
 * it by. A graph the runtime refuses — a node that does not compile, a texture naming no image —
 * is its refusal, with its node: the compiler bakes its material as the glTF holds it and tells,
 * naming the actors wearing it.
 */
export function bakeGraph(material: GraphMaterial): GraphBakeWire {
  try {
    const clip = material.opacityMaskClipValue
    if (clip !== undefined && !Number.isFinite(clip))
      throw graphError("a material's opacityMaskClipValue is a finite number")
    const graph = bakedGraph(material.graph)
    const masked = graph.outputs.opacityMask !== undefined
    return {
      masked,
      ...(clip !== undefined && { clip }),
      drawn: variantOf(graph, masked ? 'mask' : 'opaque', material.textures),
      blended: variantOf(graph, 'blend', material.textures),
    }
  } catch (error) {
    if (!isGraphError(error)) throw error
    const node = error.details.node
    return {
      refused: { ...(typeof node === 'number' && { node }), message: error.message },
    }
  }
}
