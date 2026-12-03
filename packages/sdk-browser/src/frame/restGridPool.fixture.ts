// THE REST GRID'S DEVICE: the kit's fake device, its shadow page pool answering through a double of
// the pool's status kernel (`pagedShadowPoolFeedback`, `../modules/shadows/pagedShadow/poolPagesWgsl.ts`). The
// kit runs none of the pool's kernels: left alone, the status it reads back is a zeroed buffer,
// which says no page free at bias 0 at every frame — a full pool — and the resolution bias climbs
// at each readback until its float step stalls, each move a cause of every view's shadow settle:
// images no GPU would draw. The pages the views ask are a model, since the kit marks none
// (`PoolAsks`): the grid's scenes, views 32 pixels wide, ask a few pages of a pool of thousands —
// none counted (`FEW_PAGES`); the small pool's row asks a share a view (`TWO_HALVES`). The double
// writes what the kernel writes — the message id, the pages left (negative past the pool), the
// frame's bias — and the engine reads it back and moves its bias as on a GPU (`landPoolFeedback`).
import { BACKEND } from '../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { plant } from '../../../../tests/kit/fakeDevice/fakeBuffers.ts'
import { SHADOW_LIMITS, packedOf } from './backend/testScenes.fixture.ts'
import { PAGED_SHADOW_FEEDBACK_POOL } from '../lighting/shadows/pagedShadow/constants.ts'
import type { WebgpuPagesRuntime } from './backend/runtime.ts'
import type { GridRow } from './restGridRows.fixture.ts'
import type { GridScene } from './restGridScenes.fixture.ts'

/** A world on the device as the double reads it: its runtime, and its page views. */
export interface PoolWorld {
  rt: WebgpuPagesRuntime
  sides: readonly { drawn: boolean }[]
}

/** The pages `world`'s views ask of a pool of `poolPages` at the resolution bias `bias`. */
export type PoolAsks = (world: PoolWorld, bias: number, poolPages: number) => number

/** The grid's scenes: a few pages of views 32 pixels wide, nothing of a pool of thousands. */
const FEW_PAGES: PoolAsks = () => 0

/** The share of the pool one view asks at its finest level: one view alone fits under the pool's
 *  default load (`shadowDynamicResolutionMaxPagePoolLoadFactor`, 0.85), two do not, and two a level
 *  coarser fit well under it. */
const VIEW_SHARE = 0.6

/** The levels the resolution bias `bias` moves a view's pixels coarser by: one at each half past a
 *  whole level, as pixels whose footprint sits midway between two levels. */
const levelOf = (bias: number) => Math.floor(bias + 0.5)

/** Views on two halves of a scene, no page shared: `VIEW_SHARE` of the pool each view drawn, a
 *  quarter of that a level coarser. */
export const TWO_HALVES: PoolAsks = (world, bias, poolPages) => {
  const views = 1 + world.sides.filter((side) => side.drawn).length
  return Math.round(views * VIEW_SHARE * poolPages * 4 ** -levelOf(bias))
}

/**
 * A fake device for `scene` whose pool status the double answers by `asks` for every world told of
 * it (`watch`, before the world prepares): each status dispatch plants every world's message in its
 * own buffer, so the world drawing copies its own whichever it is. `biases`: the first world's bias
 * at each dispatch.
 */
export function gridDevice(scene: GridScene, asks: PoolAsks = FEW_PAGES) {
  const worlds: PoolWorld[] = [],
    biases: number[] = []
  const answer = () => {
    for (const world of worlds) {
      const pagedShadow = world.rt.lights.pagedShadow
      if (!pagedShadow) continue
      const { poolPages, pressureBias } = pagedShadow.state.cache
      if (world === worlds[0]) biases.push(pressureBias)
      const message = new Uint32Array(3)
      message[0] = PAGED_SHADOW_FEEDBACK_POOL
      message[1] = (poolPages - asks(world, pressureBias, poolPages)) >>> 0
      new Float32Array(message.buffer, 8, 1)[0] = pressureBias
      plant(pagedShadow.res.feedback, 0, message)
    }
  }
  const gpu = fakeDevice({
    ...{ ...BACKEND, packed: packedOf(scene), limits: SHADOW_LIMITS },
    kernel: (entryPoint) => (entryPoint === 'pagedShadowPoolFeedback' ? answer : undefined),
  })
  return { gpu, biases, watch: (world: PoolWorld) => void worlds.push(world) }
}

/** A device of the grid (`gridDevice`). */
export type GridDevice = ReturnType<typeof gridDevice>

/**
 * The logs the kit keeps of every call for a test to read, emptied: every write with its data,
 * every pass, draw, dispatch and command with its arguments, every resource, layout, group and
 * pipeline made. The grid reads none of them, and a session of thousands of ticks kept them all,
 * a heap that grew with the harness's ticks, not with the engine. The list of what was destroyed
 * stays: the kit refuses to map a buffer it lists.
 */
export function forgetLogs(gpu: GridDevice['gpu']) {
  const logs: unknown[][] = [
    ...[gpu.draws, gpu.passes, gpu.computePasses, gpu.passDescriptors, gpu.commands],
    ...[gpu.dispatches, gpu.copies, gpu.clears, gpu.textureCopies, gpu.textureBufferCopies],
    ...[gpu.resolves, gpu.buffers, gpu.textures, gpu.querySets, gpu.bindGroupLayouts],
    ...[gpu.pipelineLayouts, gpu.bindGroups, gpu.renderPipelines, gpu.computePipelines],
    ...[gpu.writes, gpu.textureWrites, gpu.imageCopies, gpu.submits],
  ]
  for (const log of logs) log.length = 0
}

/** The runs of moves of `biases` each in one direction: a rise then a hold is one, a rise, a fall
 *  and a rise again three; equal neighbours move nothing. */
function biasRuns(biases: readonly number[]) {
  let runs = 0,
    last = 0
  for (let k = 1; k < biases.length; k++) {
    const sign = Math.sign(biases[k] - biases[k - 1])
    if (sign !== 0 && sign !== last) {
      runs++
      last = sign
    }
  }
  return runs
}

/** `biases` as their values in turn, each once while it holds, rounded: the first 16. */
function trace(biases: readonly number[]) {
  const held = biases.filter((bias, k) => k === 0 || bias !== biases[k - 1])
  const shown = held.slice(0, 16).map((bias) => bias.toFixed(3))
  return `[${shown.join(' ')}${held.length > 16 ? ` … ${held.length - 16} more` : ''}]`
}

/** `made` — the views' row of a change that pushes the pool past its load — red too where the
 *  frames from the change on (`biases` from `from`) drew the resolution bias in more than one run
 *  of moves, to and fro; and where it never moved: the row tested nothing. */
export function judgePool(made: GridRow, biases: readonly number[], from: number): GridRow {
  const after = biases.slice(from),
    runs = biasRuns(after)
  const nothing = runs === 0 ? ' — it never moved: the row tested nothing' : ''
  return {
    ...made,
    expected: `${made.expected}; the resolution bias steps once and never back (one run of moves)`,
    observed: `${made.observed}; the bias in ${runs} run(s) of moves ${trace(after)}${nothing}`,
    red: made.red || runs !== 1,
  }
}
