// The image's steps encoded in one compute pass (`webgpuParticles.ts`): every stepped pool's first
// step, then every second step of the pools that take more — a warm-up, a seek —, round after
// round, each round every pool's window, then every pool's births, then every pool's bound, a
// pipeline set again only where it changes.
import { dispatchRows } from '../../gpu/dispatch/grid.ts'
import type { StepPipelines } from './particleStep.ts'
import type { PoolState } from './poolModules.ts'
import { DEPTH_GROUP } from './collisionWgsl.ts'

/** The pools an image steps, kept from image to image: each one's state, pipelines, first step slot
 *  and steps taken, and each slot's birth workgroups and dynamic offset; `slots` the slots used. */
export type SteppedPools = {
  readonly states: PoolState[]
  readonly sets: StepPipelines[]
  readonly firsts: number[]
  readonly counts: number[]
  readonly births: number[]
  readonly offsets: number[][]
  slots: number
}

export const steppedPools = (): SteppedPools => ({
  states: [],
  sets: [],
  firsts: [],
  counts: [],
  births: [],
  offsets: [],
  slots: 0,
})

/** Empties `stepped` for a new image. */
export function clearStepped(stepped: SteppedPools) {
  stepped.states.length = stepped.sets.length = stepped.firsts.length = stepped.counts.length = 0
  stepped.slots = 0
}

/** Every round of `stepped`'s steps in `computing` — the pools' windows under their sets' `main`,
 *  their births under `emit`, their bounds under `bound`, each group at its step's slot, a colliding
 *  set's scene depth beside it (`PoolState.sceneDepth`). Returns the dispatches encoded. */
export function encodeSteps(
  computing: GPUComputePassEncoder,
  bound: GPUComputePipeline,
  stepped: SteppedPools,
) {
  const { states, sets, firsts, counts, births, offsets } = stepped
  let dispatches = 0,
    set: GPUComputePipeline | undefined,
    rounds = 0
  const use = (pipeline: GPUComputePipeline) => {
    if (pipeline !== set) computing.setPipeline((set = pipeline))
  }
  for (const count of counts) rounds = Math.max(rounds, count)
  for (let round = 0; round < rounds; round++) {
    for (let at = 0; at < states.length; at++) {
      if (counts[at] <= round) continue
      use(sets[at].main)
      if (sets[at].collides) computing.setBindGroup(DEPTH_GROUP, states[at].sceneDepth!)
      computing.setBindGroup(0, states[at].group!, offsets[firsts[at] + round])
      computing.dispatchWorkgroupsIndirect(states[at].args, 0)
      dispatches++
    }
    for (let at = 0; at < states.length; at++) {
      const slot = firsts[at] + round
      if (counts[at] <= round || !births[slot]) continue
      use(sets[at].emit)
      if (sets[at].collides) computing.setBindGroup(DEPTH_GROUP, states[at].sceneDepth!)
      computing.setBindGroup(0, states[at].group!, offsets[slot])
      dispatchRows(computing, births[slot])
      dispatches++
    }
    use(bound)
    for (let at = 0; at < states.length; at++) {
      if (counts[at] <= round) continue
      computing.setBindGroup(0, states[at].bounds!, offsets[firsts[at] + round])
      computing.dispatchWorkgroups(1)
      dispatches++
    }
  }
  return dispatches
}
