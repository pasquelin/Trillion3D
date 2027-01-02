// The allocation measure first, alone in its process: it sets the optimiser's flags before any
// code here is compiled.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { subsurfaceReady as readyOf, type ShapePipelines } from './pipelines.ts'
import { NO_GATE } from '../../lighting/deferred/compileLedger.ts'
import type { SubsurfaceShape } from './shape.ts'

// Each image that may scatter asks whether the programs of its shape are compiled, asking each one
// (`subsurfaceReady`): the ask makes nothing — where it made a list of them at every image.

/** A program compiled or not as `ready` says, counting the asks. */
let asks = 0
interface Stage {
  readonly ready: boolean
  ask(): Stage
}
function stageOf(ready: boolean) {
  const stage: Stage = {
    ready,
    ask() {
      asks++
      return stage
    },
  }
  return stage
}
const NAMES = 'mark lists clear setupMain setupPass argsTiles recombineTile copyTile mip sampled'
const pipelinesOf = (ready: boolean, late: string) =>
  Object.fromEntries(
    `${NAMES} variance argsScatter horizontal vertical`
      .split(' ')
      .map((name) => [name, stageOf(ready || name !== late)]),
  ) as unknown as ShapePipelines
const sampled = { forceSeparable: false } as SubsurfaceShape
const separable = { forceSeparable: true } as SubsurfaceShape

const device = {} as GPUDevice
const subsurfaceReady = (shape: SubsurfaceShape, p: ShapePipelines) =>
  readyOf(shape, p, device, NO_GATE, true)

test('the readiness of the programs of a shape is asked of each, allocating nothing', () => {
  const compiled = pipelinesOf(true, '')
  assert.equal(subsurfaceReady(sampled, compiled), true)
  assert.equal(asks, 14, 'every program of the sampled shape asked')
  assert.equal(subsurfaceReady(separable, compiled), true)
  assert.equal(asks, 24, 'the separable shape asks none of the sampled scattering')
  assert.equal(subsurfaceReady(sampled, pipelinesOf(false, 'variance')), false, 'one late')
  assert.equal(subsurfaceReady(separable, pipelinesOf(false, 'variance')), true, 'not its own')
  assert.equal(subsurfaceReady(separable, pipelinesOf(false, 'vertical')), false, 'its own late')
  let late = 0
  const bytes = grown(() => {
    if (!subsurfaceReady(sampled, compiled)) late++
  }, [readyOf])
  assert.equal(late, 0)
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
})
