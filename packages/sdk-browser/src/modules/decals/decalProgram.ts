import type { MaterialGraph } from '../../../../sdk-core/src/world/material/graph/api.ts'
import type { DecalBlend } from '../../../../sdk-core/src/world/material/decalMaterial.ts'
import type { ResolvedDecal } from '../../../../sdk-core/src/scene/decal/contracts.ts'
import type { CompiledGraph } from '../../materials/graph/compile.ts'
import { compileHeld, compilerAbsent } from '../../materials/graph/graphCompiler.ts'
import { compileKept, isRefusal, type GraphRefusal } from '../../materials/graph/kept.ts'
import { timeReadOf } from '../../materials/graph/clocks.ts'
import { DECAL_COLOR_SAMPLE, DECAL_GIVEN, decalWgsl } from './decalWgsl.ts'

/** The targets of the surfaces a decal writes, each a channel of one of the two it is drawn on:
 *  the base colour (the first's colour), the metalness (its alpha), the normal (the second's
 *  colour) and the roughness (its alpha); and whether it adds an emission to the lit image. */
export interface DecalWrites {
  readonly base: boolean
  readonly metal: boolean
  readonly normal: boolean
  readonly rough: boolean
  readonly emissive: boolean
}

/** A decal's program: its text, what it writes, the bytes of its uniform, and whether it follows
 *  the clock or reads a texture. */
export interface DecalProgram {
  /** Tells one program from another: the module's text. */
  readonly key: string
  readonly wgsl: string
  /** The graph compiled, none for a plain decal. */
  readonly graph: CompiledGraph | undefined
  readonly writes: DecalWrites
  /** The bytes of a decal's uniform: `DECAL_GIVEN`, then the graph's values. */
  readonly bytes: number
  /** The clocks the graph reads (`timeReadOf`), 0 for none: the image is drawn again at each frame
   *  where one moved (`clockMoves`). */
  readonly animated: number
  /** Whether the graph reads a texture: the pass binds the colour atlas. */
  readonly textured: boolean
}

/** The colour masks (`GPUColorWrite`) of the two surface targets for `writes`. */
export const decalMasks = ({ base, metal, normal, rough }: DecalWrites) =>
  [(base ? 7 : 0) | (metal ? 8 : 0), (normal ? 7 : 0) | (rough ? 8 : 0)] as const

/** The program of a plain decal of `blend`: its colour laid, its emission added where it has one
 *  (`emissive`, a fact of the decal, not of the program). */
const plain = (blend: DecalBlend): DecalProgram => {
  const wgsl = decalWgsl(undefined, blend === 'alphaComposite')
  return {
    key: wgsl,
    wgsl,
    graph: undefined,
    writes: { base: true, metal: false, normal: false, rough: false, emissive: true },
    bytes: DECAL_GIVEN.words * 4,
    animated: 0,
    textured: false,
  }
}
/** The plain programs, made at their first ask. */
const PLAIN: Partial<Record<DecalBlend, DecalProgram>> = {}

/** The program of `graph` laid by `blend`: the outputs it wires and its blend reads are written
 *  (`outputActive`, the decal's rule: a premultiplied decal writes no normal). */
function programOfGraph(graph: MaterialGraph, blend: DecalBlend): DecalProgram {
  const compiled = compileHeld(graph, {
    sample: DECAL_COLOR_SAMPLE,
    derivatives: 'screen',
    blend: blend === 'alphaComposite' ? 'alphaComposite' : 'blend',
  })
  const f = compiled.functions
  const wgsl = decalWgsl(compiled, blend === 'alphaComposite')
  return {
    key: wgsl,
    wgsl,
    graph: compiled,
    writes: {
      base: !!f.baseColor,
      metal: !!f.metallic,
      normal: !!f.normal,
      rough: !!f.roughness,
      emissive: !!f.emissive,
    },
    bytes: DECAL_GIVEN.words * 4 + compiled.slots.bytes,
    animated: timeReadOf(compiled.uses),
    textured: compiled.uses.textures,
  }
}

/** @internal The program of `decal`, kept while its graph keeps its shape; a refusal, naming the
 *  node, for a graph that does not compile (named with the others by `takeGraphRefusals`). */
export function decalProgramOf(decal: Pick<ResolvedDecal, 'graph' | 'blend'>) {
  const { graph, blend } = decal
  if (!graph) return (PLAIN[blend] ??= plain(blend))
  return compileKept(graph, `decal:${blend}`, () => programOfGraph(graph, blend))
}

/** The program of `decal` where it compiles, else none: none either while the material graph's
 *  compiler its graph is compiled by is on its way (`compilerAbsent`), the decal not laid until it
 *  arrived. */
export function usableDecalProgram(decal: Pick<ResolvedDecal, 'graph' | 'blend'>) {
  if (decal.graph && compilerAbsent()) return undefined
  const made: DecalProgram | GraphRefusal = decalProgramOf(decal)
  return isRefusal(made) ? undefined : made
}
