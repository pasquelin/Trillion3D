import { wgslBlock, type WgslDecl } from '../../../../math/src/wgsl/decl.ts'
import { resized } from '../../../../math/src/sequence/resized.ts'
import { VOLUME_OUTPUT_LIMIT } from '../../../../sdk-core/src/contracts/volumeMaterial.ts'
import type { ResolvedFogVolume } from '../../../../sdk-core/src/scene/volume/contracts.ts'
import type { MaterialGraph } from '../../../../sdk-core/src/world/material/graph/api.ts'
import type { Texture } from '../../../../sdk-core/src/world/texture/texture.ts'
import type { CompiledGraph } from '../../materials/graph/compile.ts'
import { compileHeld } from '../../materials/graph/graphCompiler.ts'
import { outputCall, GRAPH_CONTEXT } from '../../materials/graph/programText.ts'
import { compileKept, isRefusal } from '../../materials/graph/kept.ts'
import { tileDeclarations, SHADOW_COLOR_SAMPLE_WGSL } from '../../materials/virtual/wgsl.ts'
import { FOG_BINDING } from '../../lighting/fog/bindings.ts'

/**
 * THE GRAPHS OF THE VOXELISED OBJECTS (`SceneFogVolume.graph`): an object that wears a graph of the
 * volume domain gives, at the centre of each cell it covers, the albedo (`baseColor`, held to
 * [0, 1]), the extinction (`subsurfaceColor`'s red channel, from 0 to the limit a half float holds)
 * and the emissive light (`emissive`, the same limits) the graph computes, in place of its material's
 * numbers: the outputs the voxelisation of the reference reads. Its context is the cell's centre in
 * the world, the camera, the object's origin and the time; it has no texture coordinate and no
 * normal. A texture it reads is read through the colour atlas, at the footprint of the cell found at
 * the cells beside (`mgNeighbour`).
 *
 * The programs of the objects of an image — the distinct graphs, by the text they compile to — are
 * the functions of one voxelisation program (`voxelGraphWgsl`), made when the set changes
 * (`FogGraphResources.programOf`); an object names its program by its place in the set and its values
 * by their texel in one buffer (`GraphValues`), which the program reads like the material table.
 * An object whose graph does not compile adds what its material gives.
 */
export interface VolumeProgram {
  readonly hash: string
  readonly compiled: CompiledGraph
  readonly graph: MaterialGraph
}

/** The graphs of an image: the programs in the order their objects name them, and whether one reads a texture. */
export interface VoxelGraphSet {
  readonly key: string
  readonly programs: readonly VolumeProgram[]
  readonly textured: boolean
}

/** The colour atlas's resources the voxelisation of the graphs that read a texture binds: its pools, its
 *  page table and the sampler they are read through. */
export interface FogAtlas {
  readonly views: readonly GPUTextureView[]
  readonly pages: GPUBuffer
  readonly sampler: GPUSampler
}

/** The atlas's bindings in the program of the graphs that read a texture. */
const FOG_ATLAS = {
  lanes: [FOG_BINDING.graphPool0, FOG_BINDING.graphPool1, FOG_BINDING.graphPool2],
  pages: FOG_BINDING.graphPages,
}

/** The program `graph` compiles to for the voxelisation (`volumeProgramOf`): one function, handed
 *  the graph, so an ask at each image makes no closure. */
function compileVolume(graph: MaterialGraph): VolumeProgram {
  const compiled = compileHeld(graph, {
    sample: SHADOW_COLOR_SAMPLE_WGSL,
    derivatives: 'neighbours',
    named: true,
  })
  return { hash: compiled.hash, graph, compiled }
}

/** The program a graph compiles to for the voxelisation, once for each shape of the graph; none for
 *  a graph that does not compile (named with the others), nor while the material graph's compiler
 *  is absent (`compileKept`): its object is voxelised without it until it arrived. */
function volumeProgramOf(graph: MaterialGraph): VolumeProgram | undefined {
  const made = compileKept(graph, 'volume', compileVolume)
  return isRefusal(made) ? undefined : made
}

/** Whether two programs are one: the same whole text, no hash standing for it. */
const sameProgram = (a: VolumeProgram, b: VolumeProgram) => a.compiled.key === b.compiled.key

/** No program and no texture: what a list kept from image to image holds where it let one go. */
const NO_PROGRAM = undefined as unknown as VolumeProgram
const NO_TEXTURE = undefined as unknown as Texture

/** Lets go of the first `count` items of `list`, its length and store kept: emptied by
 *  `length = 0`, a list gives its store back, made again by the next image's first write. */
function letGo<T>(list: T[], count: number, none: T) {
  for (let i = 0; i < count; i++) list[i] = none
}

/** The distinct programs `voxelGraphSet` finds, by their text, the first `foundCount`: let go once
 *  it answered, a list written in place by index, so an image whose objects wear the graphs they
 *  wore makes nothing. */
const found: VolumeProgram[] = []
let foundCount = 0

/** `program` among those `found`, where none of them is it already. */
function find(program: VolumeProgram) {
  for (let i = 0; i < foundCount; i++) if (sameProgram(found[i]!, program)) return
  found[foundCount++] = program
}

/** Whether `set` holds the programs `found` holds, the very ones. */
function holdsFound(set: VoxelGraphSet) {
  const { programs } = set
  if (programs.length !== foundCount) return false
  for (let i = 0; i < programs.length; i++) {
    let held = false
    for (let k = 0; k < foundCount && !held; k++) held = found[k] === programs[i]
    if (!held) return false
  }
  return true
}

/** The programs `found` let go, none held past the answer. */
function forgetFound() {
  letGo(found, foundCount, NO_PROGRAM)
  foundCount = 0
}

/** The distinct programs the graphs of `objects` compile to, in a stable order; none where no
 *  object wears a graph that compiles. `before`, the set an image made last, is answered again
 *  where it holds the same programs: an image whose objects wear the graphs they wore makes no
 *  set. */
export function voxelGraphSet(
  objects: readonly ResolvedFogVolume[],
  before?: VoxelGraphSet,
): VoxelGraphSet | undefined {
  for (let i = 0; i < objects.length; i++) {
    const { graph } = objects[i]!
    const program = graph && volumeProgramOf(graph)
    if (program) find(program)
  }
  if (!foundCount) return undefined
  if (before && holdsFound(before)) {
    forgetFound()
    return before
  }
  const programs = found.slice(0, foundCount).sort((a, b) => (a.hash < b.hash ? -1 : 1))
  forgetFound()
  return {
    key: programs.map((p) => p.hash).join(','),
    programs,
    textured: programs.some((p) => p.compiled.uses.textures),
  }
}

/** The context of the cell: its world position, the camera, the object's origin and the clock. */
const CONTEXT = ` var ctx:MgContext;
 ctx.world=position+frame.eye.xyz;ctx.eye=frame.eye.xyz;ctx.origin=object.toWorld[3].xyz+frame.eye.xyz;
 ctx.time=voxelFrame.passes.w;ctx.realTime=voxelFrame.realTime;
`

/** The function of the program `p`: the object's albedo, extinction and emissive light at the cell,
 *  read from the values at texel \`at\`. */
function programWgsl(p: VolumeProgram) {
  const { compiled: c } = p
  const vectors = Math.max(c.slots.vectors.length, 1)
  const neighbours = c.uses.textures
    ? ` mgNeighbour[0]=ctx;mgNeighbour[1]=ctx;
 mgNeighbour[0].world=right+frame.eye.xyz;mgNeighbour[1].world=below+frame.eye.xyz;
`
    : ''
  return `fn fogLoad${c.suffix}(at:u32)->${c.values}{
 var g:${c.values};
 for(var i=0u;i<${vectors}u;i++){g.v[i]=bitcast<vec4f>(voxelGraphValues[at+i]);}
 for(var i=0u;i<${c.slots.textureRows}u;i++){g.t[i]=voxelGraphValues[at+${vectors}u+i];}
 return g;
}
fn fogGraph${c.suffix}(object:FogVoxelObject,at:u32,position:vec3f,right:vec3f,below:vec3f)->FogGraphOut{
 let g=fogLoad${c.suffix}(at);
${CONTEXT}${neighbours} var out:FogGraphOut;
 out.albedo=saturate(${outputCall(p.compiled, 'baseColor', 'g')});
 out.extinction=clamp((${outputCall(p.compiled, 'subsurfaceColor', 'g')}).x,0.0,${VOLUME_OUTPUT_LIMIT}.0);
 out.emissive=clamp(${outputCall(p.compiled, 'emissive', 'g')},vec3f(0.0),vec3f(${VOLUME_OUTPUT_LIMIT}.0));
 return out;
}`
}

/**
 * The declarations of the programs of `set`: the structure of what a graph gives a cell, the
 * functions of each program and `fogGraphAt`, which an object's cell calls (the object's `graph`
 * word names the program by its place in the set, from 1, and its values by their texel). The
 * programs read the values from `voxelGraphValues` (`FOG_BINDING.graphValues`), the textures from
 * the atlas bound where the set reads one (`FOG_ATLAS`, the sampler `mapsSampler`). The voxelisation
 * lists the block with `FogVoxelObject` and the frame declared before it.
 */
export function voxelGraphWgsl(set: VoxelGraphSet): WgslDecl {
  const cases = set.programs
    .map(
      (p, at) =>
        `  case ${at + 1}u:{return fogGraph${p.compiled.suffix}(object,object.graph.y,position,right,below);}`,
    )
    .join('\n')
  const atlas = set.textured
    ? `${tileDeclarations(FOG_ATLAS, 'color')}\n@group(0) @binding(${FOG_BINDING.graphSampler}) var mapsSampler:sampler;\n`
    : ''
  return wgslBlock(
    `fogVoxelGraphs(${set.key})`,
    [GRAPH_CONTEXT, ...set.programs.map((p) => p.compiled.wgsl)],
    `@group(0) @binding(${FOG_BINDING.graphValues}) var<storage,read> voxelGraphValues:array<vec4u>;
${atlas}struct FogGraphOut{albedo:vec3f,extinction:f32,emissive:vec3f,}
${set.programs.map(programWgsl).join('\n')}
fn fogGraphAt(object:FogVoxelObject,position:vec3f,right:vec3f,below:vec3f)->FogGraphOut{
 switch object.graph.x {
${cases}
  default:{return FogGraphOut(vec3f(0.0),0.0,vec3f(0.0));}
 }
}`,
  )
}

/** What the values read of the colour atlas for the textures an object's graph reads: a texture's
 *  slot, and the textures it reads now taken into the atlas at their full detail
 *  (`VoxelGraphMaps`). */
interface GraphMaps {
  slotOf(texture: Texture): number | undefined
  warm(textures: readonly Texture[]): void
}

/** A graph that reads no atlas: no texture has a slot. */
const NO_SLOT = (_texture: Texture): number | undefined => undefined

/**
 * The values of the objects' graphs, as the buffer of the voxelisation reads them: each object's
 * block — the vectors of its parameters, then its texture words, each texel four words — one after
 * the other. `add` writes an object's block and gives its `graph` word: its program's place in the
 * set (from 1, zero where the program is none of the set's) and the block's first texel, in one
 * pair rewritten at each call, read before the next.
 */
export function createGraphValues() {
  let words = new Uint32Array(64)
  let used = 0
  /** The `graph` word `add` gives. */
  const word: [number, number] = [0, 0]
  /** The slot of a texture in the atlas the object being added reads (`add`), zero for none. */
  let slotOf = NO_SLOT
  const slotOrZero = (texture: Texture) => slotOf(texture) ?? 0
  /** The textures the graph of the object being added reads, refilled at each (`current`). */
  const textures: Texture[] = []
  return {
    /** The words written, whole texels: the first `used` of `all`. */
    get all() {
      return words
    },
    get used() {
      return used
    },
    reset() {
      used = 0
    },
    /** `maps`: the atlas the textures the graph reads are taken into and given a slot by, none
     *  where no graph of the set reads one. */
    add(object: ResolvedFogVolume, set: VoxelGraphSet, maps?: GraphMaps): readonly [number, number] {
      const program = object.graph && volumeProgramOf(object.graph)
      const ordinal = program ? placeOf(set, program) : 0
      word[0] = word[1] = 0
      if (!program || !ordinal) return word
      const { slots } = program.compiled
      const size = (slots.bytes / 4) | 0
      words = resized(words, used + size)
      const texel = used / 4
      // The textures the graph reads now, warmed in the atlas; not held past the add, so a graph
      // let go keeps none of them reached, the list's store kept (`letGo`).
      if (maps) maps.warm(slots.current(program.graph, textures))
      letGo(textures, textures.length, NO_TEXTURE)
      slotOf = maps ? maps.slotOf : NO_SLOT
      slots.fill(program.graph, words.buffer, used * 4, slotOrZero)
      used += size
      word[0] = ordinal
      word[1] = texel
      return word
    },
  }
}

/** The place of `program` in `set`, from 1; zero where it is none of the set's. */
function placeOf(set: VoxelGraphSet, program: VolumeProgram) {
  for (let i = 0; i < set.programs.length; i++)
    if (sameProgram(set.programs[i]!, program)) return i + 1
  return 0
}
