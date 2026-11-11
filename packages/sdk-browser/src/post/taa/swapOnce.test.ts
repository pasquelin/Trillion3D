// A pass whose analysis grid changes step swaps once the programs of the new step are compiled
// (`drawnWork`): it is told how they stand once an image — the image's measure before translucency
// and its pass draw the same — and never again once the device refused them for good.
import test from 'node:test'
import assert from 'node:assert/strict'
import { drawnWork } from './imageWork.ts'
import { FULL_ANALYSIS } from './levels.ts'
import { gatedDevice } from '../../lighting/deferred/gatedDevice.fixture.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { TemporalAntialiasing } from './temporalAntialiasing.ts'

test('a pass swapping its grid’s step is told how the swap stands once an image, and never again once refused for good', () => {
  let verdict = 'compiling',
    told = 0
  // A history that does not resurrect yet.
  const shape = { sequence: { storage: 1 } }
  const temporal = {
    shape,
    shading: { step: 2 },
    inputs: {},
    frame: { swapPending: false },
    swapTo: () => (told++, verdict),
  } as unknown as TemporalAntialiasing
  const rt = {
    gpu: { device: gatedDevice().device },
    run: { frame: 1 },
    context: {},
  } as unknown as WebgpuPagesRuntime
  // The thin geometry detection asked: the grid of the step 1, the targets holding the step 2.
  const asked = { ...FULL_ANALYSIS, thin: true }
  for (let draw = 0; draw < 2; draw++) assert.notEqual(drawnWork(rt, temporal, asked), asked)
  assert.equal(told, 1, 'once an image, though its measure and its pass both draw')
  assert.equal(temporal.frame.swapPending, true, 'the swap to come')
  rt.run.frame++
  drawnWork(rt, temporal, asked)
  assert.equal(told, 2, 'again at the next image')
  verdict = 'refused'
  for (; rt.run.frame < 6; rt.run.frame++) drawnWork(rt, temporal, asked)
  assert.equal(told, 3, 'never again once refused for good')
  assert.equal(temporal.frame.swapPending, false, 'no swap to come')
  // The history resurrects from now on: other programs, so the refusal is not theirs.
  shape.sequence.storage = 2
  drawnWork(rt, temporal, asked)
  assert.equal(told, 4, 'told again once the resurrection changes')
})
