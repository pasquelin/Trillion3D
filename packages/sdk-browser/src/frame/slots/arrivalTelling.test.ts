// The one telling of a code a runtime's frames ask (`arrivalTelling`), the pass slots' and the material
// graph compiler's: once the code arrived, and at the end of each refused round's pause before — a
// view at rest whose code was refused draws again then, so its next frame's entry asks the next round,
// where it stayed at rest without its code for good. A runtime that never asked the compiler is told
// of neither. The families are the test's own (`servedFamily`), every load of their first round
// refused; the pause's timer and the engine's clock are the test's to move.
import test from 'node:test'
import assert from 'node:assert/strict'
import { HTTP_ATTEMPTS } from '../../geometry/cluster/checked.ts'
import { RETRY_AFTER_CAP_MS } from '../../geometry/cluster/retryCap.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { askGraphCompiler, compilerAbsent } from '../../materials/graph/graphCompiler.ts'
import { inFrame } from '../../materials/graph/graphFrame.fixture.ts'
import { servedFamily } from './passSlot.fixture.ts'
import { heard } from './passSlotRun.fixture.ts'
import { stillClock } from './censusHold.fixture.ts'
import { arrivalTelling } from './arrivalTelling.ts'

/** A runtime that keeps the causes it was drawn again for. */
function heardRuntime() {
  const causes: number[] = []
  return { causes, rt: heard(causes) as unknown as WebgpuPagesRuntime }
}

test('a pass slot’s code refused: the views waiting for it are drawn again at its pause’s end, then once it arrived', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const served = servedFamily('ambientOcclusion', async () => ({ passSlot: {} }), HTTP_ATTEMPTS)
  served.open()
  const before = stillClock(1000)
  try {
    const { causes, rt } = heardRuntime()
    const tell = arrivalTelling()
    tell(rt, served.demand)
    tell(rt, served.demand)
    served.demand.get()
    await served.demand.settled()
    assert.equal(served.refusals(), 1, 'its round refused')
    assert.deepEqual(causes, [], 'nothing told at the refusal')
    const after = stillClock(1000 + RETRY_AFTER_CAP_MS)
    try {
      t.mock.timers.tick(RETRY_AFTER_CAP_MS)
      assert.deepEqual(causes, [CAUSE.programLanded], 'drawn again at the pause’s end, once')
      await served.demand.load()
    } finally {
      after()
    }
    assert.deepEqual(causes, [CAUSE.programLanded, CAUSE.programLanded], 'and once it arrived')
  } finally {
    before()
    served.restore()
  }
})

test('the compiler refused: a runtime that asked it is drawn again at its pause’s end, one that did not is not', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const served = servedFamily(
    'materialGraph',
    () => import('../../materials/graph/graphCode.ts'),
    HTTP_ATTEMPTS,
  )
  served.open()
  const device = {} as GPUDevice
  const before = stillClock(1000)
  try {
    const asking = heardRuntime(),
      idle = heardRuntime()
    inFrame(idle.rt, () => askGraphCompiler(idle.rt, device, false))
    inFrame(asking.rt, () => {
      askGraphCompiler(asking.rt, device, false)
      assert.equal(compilerAbsent(), true, 'a pass of the asking runtime asks it')
    })
    await served.demand.settled()
    assert.equal(served.refusals(), 1, 'its round refused')
    const after = stillClock(1000 + RETRY_AFTER_CAP_MS)
    try {
      t.mock.timers.tick(RETRY_AFTER_CAP_MS)
    } finally {
      after()
    }
    assert.deepEqual(asking.causes, [CAUSE.programLanded], 'drawn again: its next entry asks it')
    assert.deepEqual(idle.causes, [], 'the runtime that never asked it is not')
  } finally {
    before()
    served.restore()
  }
})
