import type { GraphOutput } from '../../../../sdk-core/src/world/material/graph/outputs.ts'
import { MAX_TILE_SLOTS } from '../virtual/ids.ts'
import type { CompiledGraph } from './compile.ts'
import { isInternalOutput } from './programText.ts'
import { operationsOf } from './wgslCount.ts'

/** What one stage of the passes evaluates of a graph. */
export interface GraphStageCost {
  /** The operations of the functions the graph compiled to for the stage, as written
   *  (`wgslCount.ts`): every branch, each operator, conversion and call one — a read of a
   *  texture, a noise, each one call, whose body the engine writes once for every graph. */
  readonly instructions: number
  /** The reads of a texture its functions make (the colour atlas's, at the computed level or at
   *  one given, and a sparse volume's): a read whose coordinate holds another read reads it again
   *  at the pixels beside, for its footprint. */
  readonly textureReads: number
  /** The outputs it evaluates: those the graph wires and the pass reads. */
  readonly outputs: readonly GraphOutput[]
}

/** A count against the most the engine allows. */
export interface GraphBudget {
  /** How many the graph takes. */
  readonly used: number
  /** The most there may be. */
  readonly max: number
}

/** What a graph compiled costs, as the reference's material stats show it
 *  (`MaterialStatsCommon.cpp`: the instructions of each stage, its texture lookups, the samplers
 *  against the sixteen of a stage). */
export interface GraphCost {
  /** What the stages that place the vertices evaluate: the world position offset, at each vertex,
   *  and the displacement, at each point the tessellation makes. */
  readonly vertex: GraphStageCost
  /** What the stages that shade the pixels evaluate: every other output, and the functions a
   *  closure tree adds. */
  readonly pixel: GraphStageCost
  /** The samplers its reads bind, against the sixteen a WebGPU stage is granted at least
   *  (`maxSamplersPerShaderStage`): every texture is read through the colour atlas's one sampler,
   *  however many it reads. */
  readonly samplers: GraphBudget
  /** The textures it reads, each once, against the slots of the colour atlas (`MAX_TILE_SLOTS`),
   *  which holds every texture the world reads. */
  readonly textures: GraphBudget
}

/** The samplers a WebGPU stage is granted at least (`maxSamplersPerShaderStage`). */
const STAGE_SAMPLERS = 16

/** The outputs the stages that place the vertices evaluate. */
const VERTEX_OUTPUTS: ReadonlySet<string> = new Set(['worldPositionOffset', 'displacement'])

/** The functions that read a texture: the colour atlas's read (`colorSample`) and its read at a
 *  level given (`mgSampleLevel`), and a sparse volume's (`svtSample`). */
const READS: ReadonlySet<string> = new Set(['colorSample', 'mgSampleLevel', 'svtSample'])

/** The cost of `compiled`, read from the functions it compiled to. */
export function graphCost(compiled: CompiledGraph): GraphCost {
  const stage = (vertex: boolean): GraphStageCost => {
    let instructions = 0,
      textureReads = 0
    const outputs: GraphOutput[] = []
    for (const o of compiled.outputs) {
      if (VERTEX_OUTPUTS.has(o.name) !== vertex) continue
      const counted = operationsOf(o.bodyOf?.(compiled.suffix) ?? o.body)
      instructions += counted.operations
      textureReads += counted.calls.filter((name) => READS.has(name)).length
      if (!isInternalOutput(o.name) && o.slab === undefined) outputs.push(o.name)
    }
    return { instructions, textureReads, outputs }
  }
  const textures = compiled.slots.textures.filter((slot) => slot.source === undefined).length
  return {
    vertex: stage(true),
    pixel: stage(false),
    samplers: { used: compiled.uses.textures ? 1 : 0, max: STAGE_SAMPLERS },
    textures: { used: textures, max: MAX_TILE_SLOTS },
  }
}
