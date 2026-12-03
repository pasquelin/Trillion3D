import type { WgslDecl } from '../../../../math/src/wgsl/decl.ts'
import type { GraphOutput } from '../../../../sdk-core/src/world/material/graph/outputs.ts'
import type { CompiledGraph } from './compile.ts'
import { graphError } from '../../../../sdk-core/src/world/material/graph/valueType.ts'
import { sayRefusal } from './graphSaid.ts'
import { refuseGraph } from './kept.ts'
import { outputBlock, valuesBlock } from './programText.ts'
import { valuesStruct } from './valuesStruct.ts'
import { singleSetOf, type Uses } from './uses.ts'
import {
  isProgram,
  programOf,
  type GraphSurface,
  type ProgramKind,
  type SurfaceProgram,
} from './surfaceProgram.ts'

/**
 * A SURFACE'S PROGRAM, ITS OUTPUTS EVALUATED APART: the form in which the passes that decide where a
 * surface is and what it covers read its graph, the cutout (`maskProgram.ts`) and the offset that
 * moves its vertices (`wpoProgram.ts`). The values the surface writes beside its record are laid out
 * by the whole program, so a pass reads them as the resolve does: `rasterValues` keeps the program's
 * slots, hash and suffix and declares its values alone, for the loader (`tableValues.ts`); each
 * output is its own block (`rasterOutput`), a texture read finding its footprint by the neighbours'
 * contexts the pass fills. A module lists the outputs it evaluates and no more, so one that moves
 * vertices but cuts nothing declares no colour read for a cutout's texture.
 */

/** The values of `compiled` alone, named by `suffix`: its structure and its loader's name. */
export const rasterValues = (compiled: CompiledGraph, suffix: string): CompiledGraph => ({
  ...compiled,
  suffix,
  values: valuesStruct(suffix),
  functions: {},
  outputs: [],
  wgsl: valuesBlock(compiled.hash, suffix, compiled.slots),
})

/** The function of output `name` of `compiled`, named by `suffix`, on the colour read `sample`
 *  where it reads a texture. */
export function rasterOutput(
  compiled: CompiledGraph,
  name: GraphOutput,
  suffix: string,
  sample?: WgslDecl,
): WgslDecl {
  const output = compiled.outputs.find((o) => o.name === name)
  if (!output) throw new Error(`the program does not wire ${name}`)
  if (output.uses.textures && !sample)
    throw new Error(`${name} reads a texture: no colour read given`)
  return outputBlock(compiled.hash, suffix, output, rasterValues(compiled, suffix).wgsl, sample)
}

/** The high bit of a program's key: a transparent pass's, whose ids count from one as the opaque
 *  resolve's do. */
export const BLEND_KEY = 0x80000000

/** A program restricted to one of the outputs the rasters evaluate. */
export interface RasterProgram {
  readonly kind: ProgramKind
  /** The program's id, the high bit set for a transparent pass's (`BLEND_KEY`): what a header of values
   *  names it by. */
  readonly key: number
  readonly compiled: CompiledGraph
  /** What the output alone uses: its texture sets, textures, clocks, position and normal. */
  readonly uses: Uses
  /** The one texture set the output reads: the lowest it names, the first where it names none. */
  readonly set: number
  /** Names the declarations of the output in a module that holds several. */
  readonly suffix: string
}

/** What a kind of raster output accepts: the passes whose programs it evaluates, how its
 *  declarations are named, and what it refuses, in this order — a reader that sees no world position,
 *  camera, normal, vertex colour or instance (`blind` names it and its verb: `the rasters, which have`), what
 *  `accept` throws on (naming why), an output that names more than one texture set, and one that
 *  names another set than the outputs `sameSetAs` lists, which a row carries one set for
 *  (`message` says it). The texture set it reads is the result. */
export interface RasterRules {
  readonly kinds: readonly ProgramKind[]
  readonly suffix: (program: SurfaceProgram) => string
  readonly blind?: string
  /** What a copy carries (`perInstanceRandom`, `perInstanceFadeAmount`) is read all the same: the
   *  reader gives it from the drawn cluster's record (`instanceMask`). */
  readonly instances?: boolean
  readonly accept?: (program: SurfaceProgram, uses: Uses, textures: boolean) => void
  readonly sameSetAs?: {
    readonly others: (program: SurfaceProgram) => readonly (RasterProgram | undefined)[]
    readonly message: string
  }
}

/** The texture set the output `output` of `program` reads, or the refusal `rules` give. */
function acceptedSet(
  output: GraphOutput,
  rules: RasterRules,
  program: SurfaceProgram,
  uses: Uses,
  textures: boolean,
) {
  const instance = uses.instance && !rules.instances
  if (rules.blind && (uses.position || uses.normal || uses.colour || instance))
    throw graphError(
      `the ${output} output is read by ${rules.blind} no world position, camera, normal, vertex colour or instance`,
    )
  rules.accept?.(program, uses, textures)
  const set = singleSetOf(uses.sets, `${output} output`)
  for (const other of rules.sameSetAs?.others(program) ?? [])
    if (other?.uses.sets && uses.sets && other.set !== set)
      throw graphError(rules.sameSetAs!.message)
  return set
}

/** The first of the two slots of each kind of program a registry keeps, one with the atlas a vertex
 *  stage reads and one without: a kind added has its own, the record's type says it. */
const KIND_SLOTS: Readonly<Record<ProgramKind, number>> = { resolve: 0, blend: 2 }

/** An output a raster cannot evaluate, kept with the program entries told of it: each that asks — a
 *  world's copy of the material among them — says it, once (`sayRefusal`). */
type Refused = { readonly error: unknown; readonly told: WeakSet<SurfaceProgram> }

/**
 * THE PROGRAMS OF ONE RASTER OUTPUT, built once for each program of a surface graph and each answer
 * of the device (`ofProgram`):
 * restricted to `output`, or none for a program that does not wire it or whose output a raster
 * cannot evaluate — refused, named once with the other refused graphs (`refuseGraph`), and said of
 * each program entry that asks, so to each world that draws the material (`Refused`). One registry
 * for the cutout (`maskProgram.ts`) and the offset (`wpoProgram.ts`). What it built is held by the
 * compiled program it reads, which every program entry of its text shares: a program the compile
 * cache let go and no material wears takes its raster programs with it.
 */
export function rasterRegistry(output: GraphOutput, rules: RasterRules) {
  /** By compiled program, by kind and by whether a vertex stage may read the atlas (`KIND_SLOTS`). */
  const built = new WeakMap<CompiledGraph, (RasterProgram | Refused | null | undefined)[]>()
  const make = (program: SurfaceProgram, textures: boolean): RasterProgram | Refused | null => {
    const found = program.compiled.outputs.find((o) => o.name === output)
    if (!found) return null
    try {
      const set = acceptedSet(output, rules, program, found.uses, textures)
      const key = (program.id | (program.kind === 'blend' ? BLEND_KEY : 0)) >>> 0
      return {
        kind: program.kind,
        key,
        compiled: program.compiled,
        uses: found.uses,
        set,
        suffix: rules.suffix(program),
      }
    } catch (error) {
      refuseGraph(error, program.graph, output)
      return { error, told: new WeakSet([program]) }
    }
  }
  const ofProgram = (program: SurfaceProgram, textures = true): RasterProgram | undefined => {
    if (!rules.kinds.includes(program.kind)) return undefined
    let slots = built.get(program.compiled)
    if (!slots) built.set(program.compiled, (slots = []))
    const at = KIND_SLOTS[program.kind] + (textures ? 1 : 0)
    let made = slots[at]
    if (made === undefined) slots[at] = made = make(program, textures)
    else if (made && 'told' in made && !made.told.has(program)) {
      made.told.add(program)
      sayRefusal(program.graph, made.error, output)
    }
    return made && !('told' in made) ? made : undefined
  }
  return {
    /** The output's program of `program`; `textures` says whether a vertex stage may read the colour
     *  atlas (`grantsVertexTextures`). */
    ofProgram,
    /** The output's program a surface's graph draws, none for a surface without one; `closures` is the runtime's
     *  closures per pixel its graph is compiled for (`limitOf`). */
    ofSurface(surface: GraphSurface, textures = true, closures?: number) {
      const program = surface.graph && programOf(surface, undefined, closures)
      return isProgram(program) ? ofProgram(program, textures) : undefined
    },
  }
}
