// THE REST GRID'S SMALL POOL: a device whose shadow page pool answers through a double of its status
// kernel (`vsmPoolFeedback`, `../lighting/shadows/vsm/physicalPagesWgsl.ts`) — the kit runs none of
// the pool's kernels, so the status it would read back says every page taken. The pages the views ask
// are a model, since the kit marks none: each view drawn asks `VIEW_SHARE` of the pool at its finest
// level and a quarter of that a level coarser, the resolution bias moving its pixels a level at each
// half past a whole one (`levelOf`), as pixels whose footprint sits midway between two levels; the
// views look at two halves of the scene, so their asks add, no page shared. The double writes what
// the kernel writes — the message id, the pages left (negative past the pool), the frame's bias — and
// the engine reads it back and moves its resolution bias as it does on a GPU (`landPoolFeedback`).
import { BACKEND } from '../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { plant } from '../../../../tests/kit/fakeDevice/fakeBuffers.ts'
import { SHADOW_LIMITS, packedOf } from './backend/testScenes.fixture.ts'
import { VSM_FEEDBACK_POOL } from '../lighting/shadows/vsm/constants.ts'
import type { Grid } from './restGrid.fixture.ts'
import type { GridRow } from './restGridRows.fixture.ts'
import type { GridScene } from './restGridScenes.fixture.ts'

/** The share of the pool one view asks at its finest level: one view alone fits under the pool's
 *  default load (`shadowDynamicResolutionMaxPagePoolLoadFactor`, 0.85), two do not, and two a level
 *  coarser fit well under it. */
const VIEW_SHARE = 0.6

/** The levels the resolution bias `bias` moves a view's pixels coarser by. */
const levelOf = (bias: number) => Math.floor(bias + 0.5)

/** A fake device for `scene` whose pool's status the double answers for the grid it is told of
 *  (`watch`), and the bias of every frame it answered, in order: NaN for a frame drawn before. */
export function smallPoolDevice(scene: GridScene) {
  const biases: number[] = []
  let grid: Grid | undefined
  const answer = () => {
    const vsm = grid?.rt.lights.vsm
    if (!grid || !vsm) return void biases.push(NaN)
    const { poolPages, pressureBias } = vsm.state.cache
    biases.push(pressureBias)
    const views = 1 + grid.sides.filter((side) => side.drawn).length
    const asked = Math.round(views * VIEW_SHARE * poolPages * 4 ** -levelOf(pressureBias))
    const message = new Uint32Array(3)
    message[0] = VSM_FEEDBACK_POOL
    message[1] = (poolPages - asked) >>> 0
    new Float32Array(message.buffer, 8, 1)[0] = pressureBias
    plant(vsm.res.feedback, 0, message)
  }
  const device = fakeDevice({
    ...{ ...BACKEND, packed: packedOf(scene), limits: SHADOW_LIMITS },
    kernel: (entryPoint) => (entryPoint === 'vsmPoolFeedback' ? answer : undefined),
  })
  return { device, biases, watch: (opened: Grid) => void (grid = opened) }
}

/** The runs of moves of `biases` each in one direction: a rise then a hold is one, a rise, a fall
 *  and a rise again three; equal neighbours move nothing. */
export function biasRuns(biases: readonly number[]) {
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
 *  of moves, to and fro; and where it never moved, or a frame was answered before the grid was
 *  watched: the row tested nothing. */
export function judgePool(made: GridRow, biases: readonly number[], from: number): GridRow {
  const early = biases.some(Number.isNaN),
    after = biases.slice(from),
    runs = early ? 0 : biasRuns(after)
  const said = early
    ? 'the pool was answered before the grid was watched'
    : `${runs} run(s) of moves ${trace(after)}`
  const nothing = runs === 0 ? ' — it never moved: the row tested nothing' : ''
  return {
    ...made,
    expected: `${made.expected}; the resolution bias steps once and never back (one run of moves)`,
    observed: `${made.observed}; the bias in ${said}${nothing}`,
    red: made.red || runs !== 1,
  }
}
